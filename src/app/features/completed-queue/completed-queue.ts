import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { PrintRequest } from '../../core/models/print-request.model';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { PrintRequestService } from '../../core/services/print-request.service';
import { SettingsService } from '../../core/services/settings.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-completed-queue',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './completed-queue.html',
  styleUrl: './completed-queue.css',
})
export class CompletedQueue implements OnInit, OnDestroy {
  sidebarOpen = true;
  completedRequests: PrintRequest[] = [];
  filteredRequests: PrintRequest[] = [];
  pageItems: PrintRequest[] = [];
  searchText = '';
  documentType = 'all';
  printedBy = 'all';
  sortBy = 'latest';
  selectedDate = '';
  currentPage = 1;
  readonly pageSize = 8;
  totalCompleted = 0;
  totalDocuments = 0;
  totalPagesPrinted = 0;
  averagePrintTime = '00m 00s';
  autoDeleted = 0;
  centerName = 'Print Center';
  readonly documentTypes = ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx'];
  printedByOptions: string[] = [];
  now = Date.now();
  private subscription = new Subscription();
  private timer?: ReturnType<typeof setInterval>;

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
    private readonly notifications: NotificationService,
    private readonly settings: SettingsService,
    private readonly sanitizer: DomSanitizer,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    const center = this.auth.currentCenter;
    if (!center) return;
    this.centerName = center.centerName;
    this.subscription.add(this.requests.forCenter(center.id).subscribe((requests) => this.loadCompletedRequests(requests)));
    this.timer = setInterval(() => {
      this.now = Date.now();
      this.requests.cleanupExpired();
    }, 1_000);
  }

  ngOnDestroy(): void { this.revokeViewerBlob(); this.subscription.unsubscribe(); if (this.timer) clearInterval(this.timer); }

  toggleSidebar(): void { this.sidebarOpen = !this.sidebarOpen; }

  loadCompletedRequests(requests: PrintRequest[] = []): void {
    this.completedRequests = requests.filter((request) => request.status === 'completed');
    this.autoDeleted = requests.filter((request) => request.status === 'deleted').length;
    this.printedByOptions = [...new Set(this.completedRequests.map((request) => request.printedBy || 'Print Center'))];
    this.calculateStats();
    this.applyFilters();
  }

  calculateStats(): void {
    this.totalCompleted = this.completedRequests.length;
    this.totalDocuments = this.totalCompleted;
    this.totalPagesPrinted = this.completedRequests.reduce((total, request) => total + request.pages * request.copies, 0);
    const times = this.completedRequests.map((request) => request.printTimeSeconds ?? 0).filter((seconds) => seconds > 0);
    const average = times.length ? Math.round(times.reduce((total, seconds) => total + seconds, 0) / times.length) : 0;
    this.averagePrintTime = `${Math.floor(average / 60).toString().padStart(2, '0')}m ${Math.floor(average % 60).toString().padStart(2, '0')}s`;
  }

  applyFilters(resetPage = true): void {
    const search = this.searchText.trim().toLowerCase();
    this.filteredRequests = this.completedRequests.filter((request) => {
      const matchesSearch = !search || request.id.toLowerCase().includes(search) || request.customerName.toLowerCase().includes(search)
        || request.fileName.toLowerCase().includes(search) || request.customerPhone?.includes(search);
      const matchesType = this.documentType === 'all' || request.fileType === this.documentType;
      const matchesPrinter = this.printedBy === 'all' || (request.printedBy || 'Print Center') === this.printedBy;
      const matchesDate = !this.selectedDate || request.completedAt?.slice(0, 10) === this.selectedDate;
      return matchesSearch && matchesType && matchesPrinter && matchesDate;
    });
    this.filteredRequests.sort((a, b) => this.sortBy === 'latest'
      ? Date.parse(b.completedAt ?? b.uploadedAt) - Date.parse(a.completedAt ?? a.uploadedAt)
      : Date.parse(a.completedAt ?? a.uploadedAt) - Date.parse(b.completedAt ?? b.uploadedAt));
    if (resetPage) this.currentPage = 1;
    this.updatePage();
  }

  updatePage(): void {
    const start = (this.currentPage - 1) * this.pageSize;
    this.pageItems = this.filteredRequests.slice(start, start + this.pageSize);
  }
  nextPage(): void { if (this.currentPage * this.pageSize < this.filteredRequests.length) { this.currentPage += 1; this.updatePage(); } }
  previousPage(): void { if (this.currentPage > 1) { this.currentPage -= 1; this.updatePage(); } }
  refresh(): void { this.requests.cleanupExpired(); this.notifications.info('Completed queue refreshed.'); }
  showNotifications(): void { this.notifications.info('Completed jobs and auto-delete events appear as toast notifications.'); }

  countdown(request: PrintRequest): string {
    if (!request.deleteAt) return '--:--';
    const seconds = Math.max(0, Math.ceil((Date.parse(request.deleteAt) - this.now) / 1000));
    return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
  }

  // ================= VIEW DOCUMENT (Secure In-App Modal) =================
  // Opens the document inside an in-app viewer instead of a real browser
  // tab, so the native PDF toolbar (Save / Download / Print) is hidden.
  viewRequest(request: PrintRequest): void {
    if (!request.id) { this.notifications.error('Invalid print request'); return; }

    this.viewerOpen = true;
    this.viewerLoading = true;
    this.viewerFileName = request.fileName || 'Document';
    this.viewerUrl = null;
    this.cdr.detectChanges();

    this.revokeViewerBlob();

    this.requests.getDocument(request.id).subscribe({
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
        this.notifications.info('The auto-delete policy has removed this file.');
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

  downloadFile(request: PrintRequest): void {
    if (!this.canDownload()) { this.notifications.info('Downloads are disabled by this center\'s browser privacy preference.'); return; }
    this.requests.getDocument(request.id).subscribe({
      next: (fileBlob) => {
        const url = URL.createObjectURL(fileBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = request.fileName;
        link.click();
        URL.revokeObjectURL(url);
      },
      error: () => this.notifications.info('The file is no longer available to download.'),
    });
  }

  canDownload(): boolean {
    const centerId = this.auth.activeCenterId;
    return !!centerId && !this.settings.getForCenter(centerId).preventFileDownload;
  }

  showRequestInfo(request: PrintRequest): void {
    this.notifications.info(`${request.id}: file removal is scheduled in ${this.countdown(request)}.`);
  }

  exportCompleted(): void {
    const content = ['Request ID,Document,Customer,Completed At,Auto Delete At', ...this.filteredRequests.map((request) =>
      [request.id, request.fileName, request.customerName, request.completedAt ?? '', request.deleteAt ?? ''].map((value) => `"${value}"`).join(','),
    )].join('\n');
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([content], { type: 'text/csv' })); link.download = 'scan2print-completed.csv'; link.click(); URL.revokeObjectURL(link.href);
  }

  logout(): void { this.auth.logout(); this.router.navigate(['/login']); }
}
