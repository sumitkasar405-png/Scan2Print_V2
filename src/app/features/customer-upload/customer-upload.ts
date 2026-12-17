import { CommonModule } from '@angular/common';
import { HttpClient, HttpEvent, HttpEventType, HttpHeaders, HttpRequest, HttpResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Subject, takeUntil, timeout, catchError, of, delay, switchMap, Observable, combineLatest, finalize, race, timer, throwError } from 'rxjs';
import { apiUrl, WS_BACKEND_URL } from '../../core/config/api.config';

interface PublicPrintCenter {
  printCenterName: string;
  address: string;
  centerCode: string;
  logo: string;
}

interface PublicCenterResponse {
  success: boolean;
  message?: string;
  center?: PublicPrintCenter;
}

interface UploadResponse {
  success: boolean;
  message: string;
  printRequests?: Array<{ requestId: string; tokenNumber?: number }>;
}

@Component({
  selector: 'app-customer-upload',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './customer-upload.html',
  styleUrl: './customer-upload.css'
})
export class CustomerUpload implements OnInit, OnDestroy {
  private readonly apiUrl = apiUrl('');
  private readonly maxFileSize = 25 * 1024 * 1024;
  private readonly maxBatchSize = 100 * 1024 * 1024;
  private readonly maxFiles = 10;
  private readonly uploadInactivityTimeout = 180_000;
  private readonly allowedExtensions = new Set(['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png']);
  // Reduced timeout for better UX - 30s per attempt with retries handles Render cold starts
  private readonly centerLoadTimeout = 30_000; // 30 second timeout per attempt
  // Retry configuration for center loading (handles cold starts)
  private readonly centerLoadMaxAttempts = 3;
  private readonly centerLoadRetryDelay = 3_000; // 3 seconds base delay, exponential backoff

  // Smooth progress animation
  private smoothProgressTimer?: ReturnType<typeof setInterval>;
  private targetProgress = 0;
  displayProgress = 0;

  // Destroy subject for cleanup
  private readonly destroy$ = new Subject<void>();

  @ViewChild('fileInput') private fileInput?: ElementRef<HTMLInputElement>;

  center: PublicPrintCenter | null = null;
  centerCode = '';
  qrToken = '';
  loadingCenter = true;
  centerError = '';
  // Track center loading state for retry UI
  centerLoadingAttempt = 0;
  centerLoadingMaxAttempts = 2;
  centerLoadingRetrying = false;
  selectedFile: File | null = null;
  selectedFiles: File[] = [];
  copies = 1;
  colorMode = 'black-white';
  paperSize = 'A4';
  printSide = 'single';
  instructions = '';
  uploading = false;
  uploadProgress = 0;
  processingOnServer = false;
  currentFileName = '';
  retryMessage = '';
  networkOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  successMessage = '';
  errorMessage = '';
  uploadDone = false;
  tokenNumber: number | null = null;

  private readonly route = inject(ActivatedRoute);
  private readonly http = inject(HttpClient);
  private readonly zone = inject(NgZone);
  
  // Simple in-memory cache for center data (key: centerCode:qrToken)
  private readonly centerCache = new Map<string, PublicPrintCenter>();

  ngOnInit(): void {
    // Handle initial load once
    this.handleRouteParams();

    // Handle route parameter changes (e.g., scanning different QR codes without full reload)
    // Use combineLatest to avoid duplicate calls when both params change together
    combineLatest([
      this.route.paramMap.pipe(takeUntil(this.destroy$)),
      this.route.queryParamMap.pipe(takeUntil(this.destroy$)),
    ]).subscribe(([params, queryParams]) => {
      const centerCode = params.get('centerCode');
      const qrToken = queryParams.get('qr')?.trim() || '';
      
      // Only reload if centerCode or qrToken actually changed
      if (centerCode !== this.centerCode || qrToken !== this.qrToken) {
        this.centerCode = centerCode || '';
        this.qrToken = qrToken;
        this.centerLoadingAttempt = 0;
        this.loadPrintCenter();
      }
    });
  }

  private handleRouteParams(): void {
    const centerCode = this.route.snapshot.paramMap.get('centerCode');
    if (!centerCode) {
      this.loadingCenter = false;
      this.centerError = 'Print center code is missing.';
      return;
    }
    this.centerCode = centerCode;
    this.qrToken = this.route.snapshot.queryParamMap.get('qr')?.trim() || '';
    this.centerLoadingAttempt = 0;
    this.loadPrintCenter();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.stopSmoothProgress();
  }

  @HostListener('window:offline')
  onOffline(): void {
    this.networkOffline = true;
    if (this.uploading) this.retryMessage = 'Internet connection lost. Waiting to retry…';
  }

  @HostListener('window:online')
  onOnline(): void {
    this.networkOffline = false;
    if (this.uploading) this.retryMessage = 'Connection restored. Retrying safely…';
  }

  loadPrintCenter(): void {
    if (!this.qrToken) {
      this.loadingCenter = false;
      this.centerError = 'This link is incomplete. Please scan the QR code displayed by the print center.';
      return;
    }

    // Check cache first - if we have valid cached data, use it immediately
    const cacheKey = `${this.centerCode}:${this.qrToken}`;
    const cachedCenter = this.centerCache.get(cacheKey);
    if (cachedCenter) {
      this.center = cachedCenter;
      this.loadingCenter = false;
      this.centerLoadingRetrying = false;
      return;
    }

    this.loadingCenter = true;
    this.centerError = '';
    this.centerLoadingRetrying = false;
    // Add cache-busting timestamp to prevent stale cached responses
    const url = this.publicCenterUrl();

    const attemptLoad = (attempt: number): Observable<PublicCenterResponse | null> => {
      this.centerLoadingAttempt = attempt;
      this.centerLoadingRetrying = attempt > 1;
      this.centerError = '';

      // Use race between HTTP request and timer for reliable timeout
      // This works even when the connection stalls (no response ever arrives)
      const httpRequest$ = this.http.get<PublicCenterResponse>(url).pipe(
        takeUntil(this.destroy$)
      );
      
      const timeout$ = timer(this.centerLoadTimeout).pipe(
        switchMap(() => throwError(() => {
          const error = new Error('timeout');
          error.name = 'TimeoutError';
          return error;
        }))
      );

      return race(httpRequest$, timeout$).pipe(
        catchError((error) => {
          // Determine if we should retry
          const isTimeout = error.name === 'TimeoutError';
          const isNetworkError = error.status === 0;
          const isServerError = error.status >= 500;
          const isRetryable = isTimeout || isNetworkError || isServerError;
          const canRetry = isRetryable && attempt < this.centerLoadMaxAttempts;

          if (canRetry) {
            // Return an observable that will retry after a delay
            return of(null).pipe(
              delay(this.centerLoadRetryDelay * attempt), // Exponential backoff
              // Switch to a new attempt
              switchMap(() => attemptLoad(attempt + 1))
            );
          }

          // Format error message
          let message = error.error?.message || 'Invalid or unavailable QR code.';
          if (error.name === 'TimeoutError') {
            message = 'The print center is taking too long to respond. This can happen when the server is waking up. Please try again.';
          } else if (error.status === 0) {
            message = 'Internet connection lost. Please check your connection and try again.';
          } else if (error.status === 403) {
            message = error.error?.message || 'QR code is invalid or expired. Please scan a valid QR code.';
          } else if (error.status === 404) {
            message = 'Print center not found. Please verify the QR code.';
          } else if (error.status >= 500) {
            message = 'The print center server is temporarily unavailable. Please try again in a moment.';
          }
          throw new Error(message);
        })
      );
    };

    attemptLoad(1).subscribe({
      next: (response: PublicCenterResponse | null) => {
        if (!response) {
          // Retry in progress, loading state maintained
          return;
        }
        if (!response.success || !response.center) {
          this.loadingCenter = false;
          this.centerError = response?.message || 'Print center not found.';
          return;
        }
        const centerData: PublicPrintCenter = {
          printCenterName: String(response.center.printCenterName || 'Scan2Print Center'),
          address: String(response.center.address || ''),
          centerCode: String(response.center.centerCode || this.centerCode),
          logo: String(response.center.logo || ''),
        };
        // Cache the successful response
        this.centerCache.set(cacheKey, centerData);
        this.center = centerData;
        this.loadingCenter = false;
        this.centerLoadingRetrying = false;
      },
      error: (error: any) => {
        this.loadingCenter = false;
        this.centerLoadingRetrying = false;
        this.centerError = error?.message || 'Invalid or unavailable QR code.';
      }
    });
  }

  /**
   * Use the dev proxy locally, but bypass the Vercel -> Render rewrite in
   * production. A sleeping Render service can leave a Vercel rewrite pending
   * indefinitely, which keeps the page on the loading state. The backend
   * already allows the deployed frontend origin via CORS.
   */
  private publicCenterUrl(): string {
    const path = `public/centers/${encodeURIComponent(this.centerCode)}?qr=${encodeURIComponent(this.qrToken)}&_=${Date.now()}`;
    return WS_BACKEND_URL === '/api'
      ? apiUrl(path)
      : `${WS_BACKEND_URL.replace(/\/$/, '')}/api/${path}`;
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const files = Array.from(input?.files || []);
    if (!input || !files.length) return;
    const invalid = files.find((file) => !this.isSupportedFile(file));
    if (invalid) { this.rejectFiles(`Unsupported file type: ${invalid.name}. Please select PDF, DOC/DOCX, PPT/PPTX, XLS/XLSX, JPG, or PNG files.`); return; }
    if (files.some((file) => file.size === 0)) { this.rejectFiles('Empty files cannot be uploaded.'); return; }
    if (files.some((file) => file.size > this.maxFileSize)) { this.rejectFiles('Each file must be 25 MB or less.'); return; }
    if (files.length > this.maxFiles) { this.rejectFiles(`Please select no more than ${this.maxFiles} files at once.`); return; }
    if (files.reduce((total, file) => total + file.size, 0) > this.maxBatchSize) { this.rejectFiles('The selected files total more than 100 MB. Please upload a smaller batch.'); return; }
    this.selectedFiles = files;
    this.selectedFile = files[0];
    this.successMessage = '';
    this.errorMessage = '';
    this.retryMessage = '';
    this.uploadDone = false;
  }

  removeFile(): void {
    this.selectedFile = null;
    this.selectedFiles = [];
    this.successMessage = '';
    this.errorMessage = '';
    this.retryMessage = '';
    this.uploadDone = false;
    if (this.fileInput) this.fileInput.nativeElement.value = '';
  }

  // ── Smooth progress helpers ─────────────────────────────────────────────

  private startSmoothProgress(): void {
    this.displayProgress = 0;
    this.targetProgress = 0;
    this.stopSmoothProgress();
    this.smoothProgressTimer = setInterval(() => {
      this.zone.run(() => {
        if (this.displayProgress < this.targetProgress) {
          const step = Math.max(1, Math.ceil((this.targetProgress - this.displayProgress) / 5));
          this.displayProgress = Math.min(this.targetProgress, this.displayProgress + step);
        } else if (this.processingOnServer && this.displayProgress < 98) {
          this.displayProgress += 0.4;
          if (this.displayProgress > 98) this.displayProgress = 98;
        }
      });
    }, 50);
  }

  private stopSmoothProgress(): void {
    if (this.smoothProgressTimer !== undefined) {
      clearInterval(this.smoothProgressTimer);
      this.smoothProgressTimer = undefined;
    }
  }

  private setRealProgress(percent: number): void {
    this.targetProgress = percent;
    this.uploadProgress = percent;
    if (percent >= 100) {
      this.processingOnServer = true;
    }
  }

  // ── Upload ──────────────────────────────────────────────────────────────
  // ALL files are sent in ONE HTTP request so the backend assigns them
  // a single shared token number (e.g. Token 3) and distinguishes the
  // individual files as sub-indices (3.1, 3.2 …) instead of giving each
  // file a separate, confusing token.

  async sendDocument(): Promise<void> {
    const center = this.center;
    const files = this.selectedFiles.length ? [...this.selectedFiles] : this.selectedFile ? [this.selectedFile] : [];
    if (!center) { this.errorMessage = 'Print center information is unavailable.'; return; }
    if (!files.length) { this.errorMessage = 'Please select at least one document or image.'; return; }
    if (this.copies < 1 || this.copies > 100) { this.errorMessage = 'Copies must be between 1 and 100.'; return; }

    this.uploading = true;
    this.uploadProgress = 0;
    this.displayProgress = 0;
    this.processingOnServer = false;
    this.successMessage = '';
    this.errorMessage = '';
    this.retryMessage = '';
    this.uploadDone = false;
    this.currentFileName = files.length === 1 ? files[0].name : `${files.length} files`;

    this.startSmoothProgress();

    try {
      // Send ALL files together in one request → one shared token number
      const response = await this.sendBatchWithRetry(files, center, this.createIdempotencyKey());
      this.tokenNumber = response.printRequests?.[0]?.tokenNumber ?? null;

      // Brief moment to let displayProgress reach 100
      this.targetProgress = 100;
      await this.delay(400);
      this.stopSmoothProgress();
      this.displayProgress = 100;

      this.successMessage = files.length === 1
        ? 'File sent to the print center successfully.'
        : `${files.length} files sent to the print center successfully.`;
      this.uploadDone = true;
      this.resetUploadForm();
    } catch (error: any) {
      this.stopSmoothProgress();
      this.errorMessage = this.describeUploadError(error);
    } finally {
      this.uploading = false;
      this.processingOnServer = false;
      this.currentFileName = '';
      this.retryMessage = '';
    }
  }

  private async sendBatchWithRetry(files: File[], center: PublicPrintCenter, idempotencyKey: string): Promise<UploadResponse> {
    const maximumAttempts = 3;
    let lastError: unknown;
    for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
      try {
        this.retryMessage = attempt > 1 ? `Retrying (attempt ${attempt}/${maximumAttempts})…` : '';
        return await this.uploadBatch(files, center, idempotencyKey);
      } catch (error) {
        lastError = error;
        if (!this.isRetryable(error) || attempt === maximumAttempts) break;
        this.retryMessage = 'Connection interrupted. Retrying safely…';
        await this.delay(5_000 * attempt);
      }
    }
    throw lastError;
  }

  // Sends all selected files in a single multipart request.
  // The backend sees req.files['documents'] as an array, assigns one
  // tokenNumber to the whole batch, and returns one receipt per file.
  private uploadBatch(files: File[], center: PublicPrintCenter, idempotencyKey: string): Promise<UploadResponse> {
    const formData = new FormData();

    // Use 'documents' field (array) so the backend treats them as a batch
    for (const file of files) {
      formData.append('documents', file, file.name);
    }

    formData.append('centerCode', center.centerCode);
    formData.append('copies', String(this.copies));
    formData.append('colorMode', this.colorMode);
    formData.append('paperSize', this.paperSize);
    formData.append('printSide', this.printSide);
    formData.append('instructions', this.instructions.trim());
    formData.append('qrToken', this.qrToken);

    const request = new HttpRequest('POST', this.uploadUrl(), formData, {
      reportProgress: true,
      headers: new HttpHeaders({ 'Idempotency-Key': idempotencyKey }),
    });

    return new Promise<UploadResponse>((resolve, reject) => {
      this.http.request<UploadResponse>(request).pipe(
        takeUntil(this.destroy$)
      ).subscribe({
        next: (event: HttpEvent<UploadResponse>) => {
          if (event.type === HttpEventType.UploadProgress && event.total) {
            const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
            this.zone.run(() => this.setRealProgress(pct));
          }
          if (event instanceof HttpResponse) resolve(event.body || { success: true, message: 'Files uploaded.' });
        },
        error: reject,
      });
    });
  }

  /** Send uploads straight to Render in production, like publicCenterUrl(). */
  private uploadUrl(): string {
    return WS_BACKEND_URL === '/api'
      ? apiUrl('print-requests')
      : `${WS_BACKEND_URL.replace(/\/$/, '')}/api/print-requests`;
  }

  private isRetryable(error: any): boolean {
    const status = Number(error?.status || 0);
    return error?.name === 'TimeoutError' || error?.message === 'CONNECTION_TIMEOUT' || status === 0 || [408, 425, 429, 500, 502, 503, 504].includes(status);
  }

  private describeUploadError(error: any): string {
    if (error?.name === 'TimeoutError' || error?.message === 'CONNECTION_TIMEOUT') return 'Upload timed out. Your files were not duplicated; please try again when the connection is stable.';
    if (error?.status === 0) return 'Internet connection lost. Please reconnect and try again.';
    if (error?.status === 413) return 'File too large. Each file must be 25 MB or less.';
    if (error?.status === 415) return 'Unsupported file type.';
    if (error?.status === 404) return 'Print Center Not Found.';
    if (error?.status >= 500) return `Server error ${error.status}: ${error.error?.message || 'no details from server'}`;
    return error?.error?.message || 'Upload failed. Please try again.';
  }

  private createIdempotencyKey(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
      return `upload-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    }
    return `upload-${Date.now()}-${Math.random().toString(36).slice(2, 14)}-${Math.random().toString(36).slice(2, 14)}`;
  }

  private isSupportedFile(file: File): boolean {
    const extension = file.name.split('.').pop()?.toLowerCase() || '';
    return this.allowedExtensions.has(extension);
  }

  private rejectFiles(message: string): void {
    this.errorMessage = message;
    this.successMessage = '';
    this.selectedFile = null;
    this.selectedFiles = [];
    if (this.fileInput) this.fileInput.nativeElement.value = '';
  }

  private resetUploadForm(): void {
    this.selectedFile = null;
    this.selectedFiles = [];
    this.copies = 1;
    this.colorMode = 'black-white';
    this.paperSize = 'A4';
    this.printSide = 'single';
    this.instructions = '';
    if (this.fileInput) this.fileInput.nativeElement.value = '';
  }

  private delay(milliseconds: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  formatFileSize(size: number): string {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  sendAnother(): void {
    this.uploadDone = false;
    this.successMessage = '';
    this.errorMessage = '';
  }
}