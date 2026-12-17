import {
  CommonModule
} from '@angular/common';

import { ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit
} from '@angular/core';

import {
  DomSanitizer,
  SafeResourceUrl
} from '@angular/platform-browser';

import {
  Subscription
} from 'rxjs';

import {
  AuthService
} from '../../core/services/auth.service';

import {
  PrintRequestService
} from '../../core/services/print-request.service';

import {
  PrintRequest,
  PrintRequestFile
} from '../../core/models/print-request.model';
import { PrinterService } from '../../core/services/printer.service';
import { RealtimeService } from '../../core/services/realtime.service';


// ================= COMPONENT =================

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,

  selector:
    'app-upload-requests',

  standalone:
    true,

  imports: [
    CommonModule
  ],

  templateUrl:
    './upload-requests.html',

  styleUrl:
    './upload-requests.css'

})
export class UploadRequests
  implements OnInit, OnDestroy {


  // ================= PAGE DATA =================

  userName: string = '';

  requests: PrintRequest[] = [];

  filteredRequests: PrintRequest[] = [];


  // ================= PAGE STATE =================

  loading: boolean = true;

  refreshing: boolean = false;

  processingRequestId:
    string | null = null;


  // ================= SEARCH =================

  searchTerm: string = '';


  // ================= MESSAGES =================

  successMessage: string = '';

  errorMessage: string = '';


  // ================= CENTER =================

  centerId: string = '';


  // ================= BATCH EXPANSION STATE =================

  expandedBatchIds: Set<string> = new Set();


  // ================= PDF VIEWER STATE =================

  viewerOpen: boolean = false;

  viewerLoading: boolean = false;

  viewerFileName: string = '';

  viewerUrl: SafeResourceUrl | null = null;

  viewerBlobUrl: string | null = null;


  // ================= SUBSCRIPTIONS =================

  private readonly subscription =
    new Subscription();


  // ================= CONSTRUCTOR =================

  constructor(

    private auth:
      AuthService,

    private printRequestService:
      PrintRequestService,

    private printer:
      PrinterService,

    private realtime:
      RealtimeService,

    private sanitizer:
      DomSanitizer,

    private cdr:
      ChangeDetectorRef

  ) {}


  // ================= ON INIT =================

  ngOnInit(): void {

    const center =
      this.auth.currentCenter;

    if (!center) {

      this.loading = false;

      this.errorMessage =
        'No print center session found. Please log in again.';

      return;

    }

    this.centerId = String(
      (center as any)._id ||
      (center as any).id ||
      ''
    );

    this.subscription.add(
      this.printRequestService.requests$.subscribe(
        requests => {
          this.requests = requests;
          this.applySearch();
          this.loading = false;
        }
      )
    );

    this.subscription.add(
      this.realtime.events$.subscribe((event) => {
        if (
          event.name === 'upload:new' ||
          event.name === 'uploadCreated' ||
          event.name === 'upload:updated' ||
          event.name === 'uploadUpdated'
        ) {
          this.printRequestService.refreshRequests();
        }
      })
    );

    this.printRequestService.refreshRequests();

  }


  // ================= REFRESH =================

  refreshRequests(): void {

    this.refreshing = true;

    this.printRequestService.refreshRequests();

    setTimeout(() => {
      this.refreshing = false;
    }, 1000);

  }


  // ================= SEARCH =================

  onSearch(event: Event): void {

    this.searchTerm =
      (event.target as HTMLInputElement).value;

    this.applySearch();

  }


  private applySearch(): void {

    const term =
      this.searchTerm.toLowerCase().trim();

    if (!term) {
      this.filteredRequests = [...this.requests];
      return;
    }

    this.filteredRequests = this.requests.filter(r =>
      this.getFileName(r).toLowerCase().includes(term) ||
      (r.customerName || '').toLowerCase().includes(term) ||
      this.getRequestId(r).toLowerCase().includes(term) ||
      // Also search in batch files
      (r.files?.some(f => f.originalFileName.toLowerCase().includes(term)) ?? false)
    );

  }


  // ================= BATCH EXPANSION =================

  toggleBatchExpansion(request: PrintRequest): void {
    const requestId = this.getRequestId(request);
    if (this.expandedBatchIds.has(requestId)) {
      this.expandedBatchIds.delete(requestId);
    } else {
      this.expandedBatchIds.add(requestId);
    }
  }

  isBatchExpanded(request: PrintRequest): boolean {
    return this.expandedBatchIds.has(this.getRequestId(request));
  }

  isBatch(request: PrintRequest): boolean {
    return !!request.isBatch || !!(request.files && request.files.length > 1);
  }


  // ================= VIEW DOCUMENT (Secure In-App Modal) =================

  viewDocument(request: PrintRequest, fileIndex: number = 0): void {

    const requestId = this.getRequestId(request);

    if (!requestId) {
      this.errorMessage = 'Invalid print request';
      return;
    }

    // Open modal immediately in loading state
    this.viewerOpen    = true;
    this.viewerLoading = true;
    this.viewerFileName = this.getFileName(request, fileIndex);
    this.viewerUrl     = null;
    this.cdr.detectChanges();

    // Revoke any previous blob URL to free memory
    this.revokeViewerBlob();

    // Pass fileIndex for multi-file batches
    this.printRequestService.getDocument(requestId, fileIndex).subscribe({

      next: (file) => {

        // Force PDF MIME type — server may return application/octet-stream
        const ext = String(this.viewerFileName).split('.').pop()?.toLowerCase() || '';
        const types: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
        const pdfBlob = types[ext]
          ? new Blob([file], { type: types[ext] })
          : new Blob(['Preview is not available for this file type.'], { type: 'text/plain' });
        const blobUrl = URL.createObjectURL(pdfBlob);
        this.viewerBlobUrl = blobUrl;

        // #toolbar=0 hides Save / Print / Download in Chrome & Edge
        this.viewerUrl     = this.sanitizer.bypassSecurityTrustResourceUrl(
          blobUrl + '#toolbar=0&navpanes=0&scrollbar=1'
        );
        this.viewerLoading = false;

        // Force Angular to re-render with the new URL
        this.cdr.detectChanges();

      },

      error: (err) => {

        console.error('[ViewDocument] error:', err);
        this.viewerLoading = false;
        this.viewerOpen    = false;
        this.errorMessage  =
          err?.error?.message ||
          `Failed to load document (HTTP ${err?.status ?? 'unknown'})`;
        this.cdr.detectChanges();

      },

    });

  }


  // ================= CLOSE VIEWER =================

  closeViewer(): void {

    this.viewerOpen     = false;
    this.viewerUrl      = null;
    this.viewerFileName = '';
    this.viewerLoading  = false;
    this.revokeViewerBlob();

  }


  // Revoke blob URL from memory when viewer closes
  private revokeViewerBlob(): void {

    if (this.viewerBlobUrl) {
      URL.revokeObjectURL(this.viewerBlobUrl);
      this.viewerBlobUrl = null;
    }

  }


  // ================= ACCEPT REQUEST =================

  acceptRequest(
    request: PrintRequest
  ): void {

    const requestId = this.getRequestId(request);

    if (!requestId) {
      this.errorMessage = 'Invalid print request';
      return;
    }

    this.processingRequestId = requestId;
    this.successMessage = '';
    this.errorMessage   = '';

    this.printRequestService
      .updatePrintRequestStatus(requestId, 'pending')
      .subscribe({

        next: () => {
          this.processingRequestId = null;
          this.successMessage = 'Print request accepted successfully';
          this.printRequestService.refreshRequests();
        },

        error: (error: any) => {
          console.error('Accept request error:', error);
          this.processingRequestId = null;
          this.errorMessage =
            error?.error?.message ||
            'Unable to accept print request';
        }

      });

  }


  // ================= REJECT REQUEST =================

  rejectRequest(request: PrintRequest): void {

    const requestId = this.getRequestId(request);
    const reason = window.prompt('Reason for rejecting this upload (optional):') || '';

    if (!requestId) return;

    this.processingRequestId = requestId;

    this.printRequestService
      .updatePrintRequestStatus(requestId, 'rejected', reason)
      .subscribe({
        next: () => {
          this.processingRequestId = null;
          this.successMessage = 'Print request rejected.';
          this.printRequestService.refreshRequests();
        },
        error: (error) => {
          this.processingRequestId = null;
          this.errorMessage =
            error?.error?.message || 'Unable to reject print request.';
        },
      });

  }


  // ================= DELETE REQUEST =================

  deleteRequest(request: PrintRequest): void {

    const requestId = this.getRequestId(request);

    if (!requestId || !window.confirm('Permanently delete this uploaded document?')) return;

    this.processingRequestId = requestId;

    this.printRequestService.deletePrintRequest(requestId).subscribe({
      next: () => {
        this.processingRequestId = null;
        this.successMessage = 'Print request deleted.';
        // Don't rely solely on the realtime socket event to remove this
        // item — refresh (and optimistically drop it locally) so the UI
        // updates immediately even if the socket is briefly disconnected.
        this.requests = this.requests.filter(r => this.getRequestId(r) !== requestId);
        this.applySearch();
        this.printRequestService.refreshRequests();
      },
      error: (error) => {
        this.processingRequestId = null;
        this.errorMessage =
          error?.error?.message || 'Unable to delete print request.';
      },
    });

  }


  // ================= PRINT REQUEST =================

  private printDocument(request: PrintRequest): void {

    const centerId = this.auth.activeCenterId;
    if (!centerId) return;
    void this.printer.startPrint(centerId, request);

  }


  async printRequest(request: PrintRequest, fileIndex?: number): Promise<void> {

    const requestId = this.getRequestId(request);
    if (!requestId) return;

    this.processingRequestId = requestId;

    const start = () => {
      this.printDocument({ ...request, status: 'pending' });
      this.processingRequestId = null;
    };

    if (request.status === 'new') {
      this.printRequestService
        .updatePrintRequestStatus(requestId, 'pending')
        .subscribe({
          next:  () => start(),
          error: (error) => {
            this.processingRequestId = null;
            this.errorMessage =
              error?.error?.message || 'Unable to accept this print request.';
          },
        });
      return;
    }

    start();

  }


  // ================= IS PROCESSING =================

  isProcessing(request: PrintRequest): boolean {

    return this.processingRequestId === this.getRequestId(request);

  }


  // ================= GET REQUEST ID =================

  private getRequestId(request: PrintRequest): string {

    return String(
      request._id     ||
      request.id      ||
      request.requestId ||
      ''
    );

  }


  // ================= GET FILE NAME =================

  getFileName(request: PrintRequest, fileIndex?: number): string {
    // For batch uploads, use the specific file's name
    if (fileIndex !== undefined && request.files && request.files[fileIndex]) {
      return request.files[fileIndex].originalFileName;
    }
    return (
      request.originalFileName ||
      request.fileName ||
      'Document'
    );
  }


  // ================= GET FILE SIZE =================

  getFileSize(request: PrintRequest, fileIndex?: number): string {
    if (fileIndex !== undefined && request.files && request.files[fileIndex]) {
      return this.formatFileSize(request.files[fileIndex].fileSize);
    }
    return this.formatFileSize(request.fileSize);

  }


  // ================= GET TOTAL BATCH SIZE =================

  getTotalBatchSize(request: PrintRequest): string {
    if (!request.files || request.files.length === 0) {
      return this.formatFileSize(request.fileSize);
    }
    const totalSize = request.files.reduce((sum, file) => sum + (file.fileSize || 0), 0);
    return this.formatFileSize(totalSize);
  }


  // ================= FORMAT FILE SIZE =================

  formatFileSize(size: number): string {

    if (!size)              { return '0 KB'; }
    if (size < 1024)        { return `${size} B`; }
    if (size < 1024 * 1024) { return `${(size / 1024).toFixed(1)} KB`; }
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;

  }


  // ================= GET COLOR MODE =================

  getColorMode(request: PrintRequest, fileIndex?: number): string {
    if (fileIndex !== undefined && request.files && request.files[fileIndex]) {
      return request.files[fileIndex].colorMode === 'color' ? 'Color' : 'Black & White';
    }
    return request.colorMode === 'color' ? 'Color' : 'Black & White';

  }


  // ================= GET PRINT SIDE =================

  getPrintSide(request: PrintRequest, fileIndex?: number): string {
    if (fileIndex !== undefined && request.files && request.files[fileIndex]) {
      return request.files[fileIndex].printSide === 'double' ? 'Double Side' : 'Single Side';
    }
    return request.printSide === 'double' ? 'Double Side' : 'Single Side';

  }


  // ================= GET REQUEST TIME =================

  getRequestTime(request: PrintRequest): string {

    return this.formatDate(request.createdAt);

  }


  // ================= FORMAT DATE =================

  formatDate(value: string): string {

    if (!value) { return '-'; }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) { return '-'; }
    return date.toLocaleString();

  }


  // ================= TRACK REQUEST =================

  trackRequest = (index: number, request: PrintRequest): string => {
    return this.getRequestId(request) || String(index);
  };


  // ================= TRACK BY INDEX (for file lists) =================

  trackByIndex = (index: number): number => index;


  // ================= GET FILE ICON =================

  getFileIcon(file: PrintRequestFile): string {
    const ext = file.extension?.toLowerCase() || '';
    if (['pdf'].includes(ext)) return '📄';
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) return '🖼️';
    if (['doc', 'docx'].includes(ext)) return '📝';
    if (['xls', 'xlsx', 'csv'].includes(ext)) return '📊';
    if (['ppt', 'pptx'].includes(ext)) return '📽️';
    if (['txt', 'md', 'rtf'].includes(ext)) return '📃';
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return '📦';
    return '📄';
  }


  // ================= CLEAR SUCCESS =================

  clearSuccessMessage(): void { this.successMessage = ''; }


  // ================= CLEAR ERROR =================

  clearErrorMessage(): void { this.errorMessage = ''; }


  // ================= DESTROY =================

  ngOnDestroy(): void {

    this.revokeViewerBlob();
    this.subscription.unsubscribe();

  }

}