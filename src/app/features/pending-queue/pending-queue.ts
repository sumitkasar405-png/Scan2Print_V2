import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { PrintRequest } from '../../core/models/print-request.model';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { PrinterService } from '../../core/services/printer.service';
import { PrintRequestService } from '../../core/services/print-request.service';
import { SettingsService } from '../../core/services/settings.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-pending-queue',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './pending-queue.html',
  styleUrl: './pending-queue.css',
})
export class PendingQueue implements OnInit, OnDestroy {
  sidebarOpen = true;
  allPendingRequests: PrintRequest[] = [];
  filteredRequests: PrintRequest[] = [];
  pageItems: PrintRequest[] = [];
  searchText = '';
  selectedPriority = 'all';
  selectedType = 'all';
  selectedSort = 'oldest';
  selectedDate = '';
  currentPage = 1;
  readonly pageSize = 8;
  totalPending = 0;
  highPriority = 0;
  regularPriority = 0;
  averageWaitingTime = 0;
  oldestWaitingTime = 0;
  userName = 'Print Center';
  activeMenuId: string | null = null;
  private subscription = new Subscription();
  private waitingTimer?: ReturnType<typeof setInterval>;

  // Batch expansion state
  expandedBatchIds: Set<string> = new Set();

  // ================= PDF VIEWER STATE (Secure In-App Modal) =================
  viewerOpen = false;
  viewerLoading = false;
  viewerFileName = '';
  viewerUrl: SafeResourceUrl | null = null;
  viewerBlobUrl: string | null = null;

  constructor(
    private readonly router: Router,
    private readonly auth: AuthService,
    private readonly requests: PrintRequestService,
    private readonly printer: PrinterService,
    private readonly notifications: NotificationService,
    private readonly settings: SettingsService,
    private readonly sanitizer: DomSanitizer,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    const center = this.auth.currentCenter;
    if (!center) return;
    this.userName = center.centerName;
    this.subscription.add(this.requests.forCenter(center.id).subscribe((requests) => this.loadPendingRequests(requests)));
    this.waitingTimer = setInterval(() => this.calculateStatistics(), 30_000);
  }

  ngOnDestroy(): void { this.revokeViewerBlob(); this.subscription.unsubscribe(); if (this.waitingTimer) clearInterval(this.waitingTimer); }

  toggleSidebar(): void { this.sidebarOpen = !this.sidebarOpen; }

  loadPendingRequests(requests: PrintRequest[] = []): void {
    this.allPendingRequests = requests.filter((item) => item.status === 'pending');
    this.calculateStatistics();
    this.applyFilters();
  }

  calculateStatistics(): void {
    this.totalPending = this.allPendingRequests.length;
    this.highPriority = this.allPendingRequests.filter((item) => item.priority === 'high').length;
    this.regularPriority = this.allPendingRequests.filter((item) => item.priority !== 'high').length;
    const waits = this.allPendingRequests.map((item) => this.getWaitingMinutes(item));
    this.averageWaitingTime = waits.length ? Math.round(waits.reduce((sum, time) => sum + time, 0) / waits.length) : 0;
    this.oldestWaitingTime = waits.length ? Math.max(...waits) : 0;
  }

  getWaitingMinutes(item: PrintRequest): number {
    const startingAt = item.acceptedAt ?? item.uploadedAt;
    return Math.max(0, Math.floor((Date.now() - Date.parse(startingAt)) / 60_000));
  }

  applyFilters(resetPage = true): void {
    const search = this.searchText.trim().toLowerCase();
    this.filteredRequests = this.allPendingRequests.filter((item) => {
      const matchesSearch = !search || item.id.toLowerCase().includes(search) || item.customerName.toLowerCase().includes(search)
        || item.fileName.toLowerCase().includes(search) || item.customerPhone?.includes(search);
      const matchesPriority = this.selectedPriority === 'all' || item.priority === this.selectedPriority;
      const matchesType = this.selectedType === 'all' || item.fileType === this.selectedType;
      const matchesDate = !this.selectedDate || item.uploadedAt.slice(0, 10) === this.selectedDate;
      return matchesSearch && matchesPriority && matchesType && matchesDate;
    });
    this.filteredRequests.sort((a, b) => {
      if (this.selectedSort === 'sequence') return a.sequenceNumber - b.sequenceNumber;
      return this.selectedSort === 'oldest' ? Date.parse(a.acceptedAt ?? a.uploadedAt) - Date.parse(b.acceptedAt ?? b.uploadedAt)
        : Date.parse(b.acceptedAt ?? b.uploadedAt) - Date.parse(a.acceptedAt ?? a.uploadedAt);
    });
    if (resetPage) this.currentPage = 1;
    this.updatePage();
  }

  updatePage(): void { this.pageItems = this.filteredRequests.slice((this.currentPage - 1) * this.pageSize, this.currentPage * this.pageSize); }
  nextPage(): void { if (this.currentPage * this.pageSize < this.filteredRequests.length) { this.currentPage += 1; this.updatePage(); } }
  previousPage(): void { if (this.currentPage > 1) { this.currentPage -= 1; this.updatePage(); } }
  refresh(): void { this.requests.cleanupExpired(); this.notifications.info('Pending queue refreshed.'); }
  showNotifications(): void { this.notifications.info('Print progress and queue changes appear as toast notifications.'); }

  // ================= VIEW DOCUMENT (Secure In-App Modal) =================
  // Opens the document inside an in-app viewer instead of a real browser
  // tab, so the native PDF toolbar (Save / Download / Print) is hidden.
  viewRequest(request: PrintRequest, fileIndex?: number): void {
    if (!request.id) { this.notifications.error('Invalid print request'); return; }

    this.viewerOpen = true;
    this.viewerLoading = true;
    this.viewerFileName = this.getFileName(request, fileIndex);
    this.viewerUrl = null;
    this.cdr.detectChanges();

    this.revokeViewerBlob();

    this.requests.getDocument(request.id, fileIndex).subscribe({
      next: (fileBlob) => {
        const ext = String(this.viewerFileName).split('.').pop()?.toLowerCase() || '';
        const types: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
        const pdfBlob = types[ext]
          ? new Blob([fileBlob], { type: types[ext] })
          : new Blob(['Preview is not available for this file type.'], { type: 'text/plain' });
        const blobUrl = URL.createObjectURL(pdfBlob);
        this.viewerBlobUrl = blobUrl;

        // #toolbar=0 hides Save / Print / Download in Chrome & Edge
        this.viewerUrl = this.sanitizer.bypassSecurityTrustResourceUrl(
          blobUrl + '#toolbar=0&navpanes=0&scrollbar=1',
        );
        this.viewerLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.viewerLoading = false;
        this.viewerOpen = false;
        this.notifications.error('The document is no longer available for preview.');
        this.cdr.detectChanges();
      },
    });
  }

  closeViewer(): void {
    this.viewerOpen = false;
    this.viewerUrl = null;
    this.viewerFileName = '';
    this.viewerLoading = false;
    this.revokeViewerBlob();
  }

  private revokeViewerBlob(): void {
    if (this.viewerBlobUrl) {
      URL.revokeObjectURL(this.viewerBlobUrl);
      this.viewerBlobUrl = null;
    }
  }

  toggleMoreMenu(requestId: string): void {
    this.activeMenuId = this.activeMenuId === requestId ? null : requestId;
  }

  downloadFile(request: PrintRequest, fileIndex?: number): void {
    this.activeMenuId = null;
    if (!this.canDownload()) {
      this.notifications.info('Downloads are disabled by this center\'s browser privacy preference.');
      return;
    }
    this.requests.getDocument(request.id, fileIndex).subscribe({
      next: (fileBlob) => {
        const url = URL.createObjectURL(fileBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = this.getFileName(request, fileIndex);
        link.click();
        URL.revokeObjectURL(url);
      },
      error: () => this.notifications.error('The document is no longer available to download.'),
    });
  }

  canDownload(): boolean {
    const centerId = this.auth.activeCenterId;
    return !!centerId && !this.settings.getForCenter(centerId).preventFileDownload;
  }

  async printRequest(request: PrintRequest, fileIndex?: number): Promise<void> {
    const centerId = this.auth.activeCenterId;
    if (!centerId) return;
    // Sends the job straight to the detected OS printer via the backend
    // (real printer connection) — no browser print dialog and no
    // "Save as PDF" option.
    await this.printer.startPrint(centerId, request);
  }

  exportQueue(): void {
    const csv = ['Token,Sub,Sequence,Request ID,Customer,Document,Priority', ...this.filteredRequests.map((request) =>
      [request.tokenNumber, request.tokenSubIndex ?? '', request.sequenceNumber, request.id, request.customerName, request.fileName, request.priority].map((value) => `"${value}"`).join(','),
    )].join('\n');
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); link.download = 'scan2print-pending-queue.csv'; link.click(); URL.revokeObjectURL(link.href);
  }

  // ================= HELPER METHODS FOR MULTI-FILE BATCHES =================

  isBatch(request: PrintRequest): boolean {
    return !!(request.isBatch || (request.files && request.files.length > 1));
  }

  getFileName(request: PrintRequest, fileIndex?: number): string {
    if (fileIndex !== undefined && request.files && request.files[fileIndex]) {
      return request.files[fileIndex].originalFileName;
    }
    return request.fileName || request.originalFileName || 'Document';
  }

  getFileCount(request: PrintRequest): number {
    return request.fileCount ?? (request.files?.length ?? 1);
  }

  getTotalBatchSize(request: PrintRequest): string {
    if (!this.isBatch(request)) {
      return this.formatFileSize(request.fileSize);
    }
    const totalSize = (request.files || []).reduce((sum, file) => sum + (file.fileSize || 0), 0);
    return this.formatFileSize(totalSize);
  }

  getFileIcon(file: any): string {
    const ext = file.extension?.toLowerCase() || file.originalFileName?.split('.').pop()?.toLowerCase() || '';
    if (['pdf'].includes(ext)) return '📄';
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) return '🖼️';
    if (['doc', 'docx'].includes(ext)) return '📝';
    if (['xls', 'xlsx', 'csv'].includes(ext)) return '📊';
    if (['ppt', 'pptx'].includes(ext)) return '📽️';
    if (['txt', 'md', 'rtf'].includes(ext)) return '📃';
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return '📦';
    return '📄';
  }

  logout(): void { this.auth.logout(); this.router.navigate(['/login']); }

  // ================= FORMAT FILE SIZE =================

  formatFileSize(size: number): string {
    if (!size)              { return '0 KB'; }
    if (size < 1024)        { return `${size} B`; }
    if (size < 1024 * 1024) { return `${(size / 1024).toFixed(1)} KB`; }
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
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

  getRequestId(request: PrintRequest): string {
    return String(request._id || request.id || request.requestId || '');
  }
}