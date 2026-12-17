import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { PrintRequest } from '../../core/models/print-request.model';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { PrinterService } from '../../core/services/printer.service';
import { PrintRequestService } from '../../core/services/print-request.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { apiUrl } from '../../core/config/api.config';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
})
export class Dashboard implements OnInit, OnDestroy {
  sidebarOpen = true;
  totalUploads = 0;
  pendingRequests = 0;
  completedToday = 0;
  todaysPrints = 0;
  storageUsed = 0;
  recentRequests: PrintRequest[] = [];
  filteredRecentRequests: PrintRequest[] = [];
  searchText = '';
  centerName = 'Print Center';
  printerConnected = false;
  printerLabel = 'No Printer Connected';
  private serverSummary: any = null;
  private subscription = new Subscription();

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
    private readonly http: HttpClient,
    private readonly realtime: RealtimeService,
    private readonly sanitizer: DomSanitizer,
    private readonly cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    const center = this.auth.currentCenter;
    if (!center) return;
    this.centerName = center.centerName;
    this.subscription.add(this.requests.forCenter(center.id).subscribe((requests) => this.loadDashboardData(requests)));
    this.subscription.add(this.realtime.events$.subscribe((event) => {
      if (event.name === 'dashboardUpdated' && event.payload?.summary) {
        this.serverSummary = event.payload.summary;
        this.loadDashboardData(this.requests.listForCenter(center.id));
      }
      if (event.name === 'storageUpdated' && Number.isFinite(event.payload?.storageBytes)) {
        this.storageUsed = Number(event.payload.storageBytes) / (1024 * 1024);
      }
    }));
    this.subscription.add(this.printer.states$.subscribe(() => {
      const state = this.printer.getState(center.id);
      this.printerConnected = state.connected;
      this.printerLabel = state.connected ? state.status : 'No Printer Connected';
    }));
    this.loadServerDashboard();
  }

  ngOnDestroy(): void { this.revokeViewerBlob(); this.subscription.unsubscribe(); }

  toggleSidebar(): void { this.sidebarOpen = !this.sidebarOpen; }

  loadDashboardData(requests: PrintRequest[] = []): void {
    const active = requests.filter((item) => item.status !== 'deleted');
    const today = new Date().toDateString();
    this.totalUploads = Number(this.serverSummary?.totalUploads ?? active.length);
    this.pendingRequests = Number(this.serverSummary?.pendingRequests ?? active.filter((item) => item.status === 'pending').length);
    this.completedToday = Number(this.serverSummary?.completedToday ?? active.filter((item) => item.status === 'completed' && item.completedAt && new Date(item.completedAt).toDateString() === today).length);
    this.todaysPrints = this.completedToday;
    this.storageUsed = Number(this.serverSummary?.storageBytes ?? active.reduce((total, item) => total + item.fileSize, 0)) / (1024 * 1024);
    this.recentRequests = active.slice().sort((a, b) => Date.parse(b.uploadedAt) - Date.parse(a.uploadedAt)).slice(0, 5);
    this.filterRecentRequests();
  }

  filterRecentRequests(): void {
    const search = this.searchText.trim().toLowerCase();
    this.filteredRecentRequests = !search ? this.recentRequests : this.recentRequests.filter((request) =>
      request.id.toLowerCase().includes(search)
      || request.customerName.toLowerCase().includes(search)
      || request.fileName.toLowerCase().includes(search)
      || request.customerPhone?.includes(search),
    );
  }

  showNotifications(): void { this.notifications.info('Queue and printer updates appear as toast notifications.'); }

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
      next: (file) => {
        const ext = String(this.viewerFileName).split('.').pop()?.toLowerCase() || '';
        const types: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
        const pdfBlob = types[ext]
          ? new Blob([file], { type: types[ext] })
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
        this.notifications.error('The document is no longer available.');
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

  // Sends the job straight to the print center's detected OS printer via
  // the backend (real printer connection) — no browser print dialog and
  // no "Save as PDF" option.
  private printDocument(request: PrintRequest): void {
    const centerId = this.auth.activeCenterId;
    if (!centerId) return;
    void this.printer.startPrint(centerId, request);
  }

  async printRequest(request: PrintRequest): Promise<void> {
    if (request.status === 'new') {
      this.requests.updatePrintRequestStatus(request.id, 'pending').subscribe({
        next: () => this.printDocument({ ...request, status: 'pending' }),
        error: (error) => this.notifications.error(error?.error?.message || 'Could not accept this upload.'),
      });
      return;
    }
    if (request.status === 'pending') this.printDocument(request);
  }

  private loadServerDashboard(): void {
    this.http.get<any>(apiUrl('dashboard')).subscribe({
      next: (response) => {
        if (!response?.success) return;
        this.serverSummary = response.summary || null;
        this.loadDashboardData(this.requests.listForCenter(this.auth.activeCenterId));
      },
      error: () => undefined,
    });
  }

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}