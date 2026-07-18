import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { PrintRequest } from '../../core/models/print-request.model';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { PrinterService } from '../../core/services/printer.service';
import { PrintRequestService } from '../../core/services/print-request.service';
import { SettingsService } from '../../core/services/settings.service';

@Component({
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

  constructor(
    private readonly router: Router,
    private readonly auth: AuthService,
    private readonly requests: PrintRequestService,
    private readonly printer: PrinterService,
    private readonly notifications: NotificationService,
    private readonly settings: SettingsService,
  ) {}

  ngOnInit(): void {
    const center = this.auth.currentCenter;
    if (!center) return;
    this.userName = center.centerName;
    this.subscription.add(this.requests.forCenter(center.id).subscribe((requests) => this.loadPendingRequests(requests)));
    this.waitingTimer = setInterval(() => this.calculateStatistics(), 30_000);
  }

  ngOnDestroy(): void { this.subscription.unsubscribe(); if (this.waitingTimer) clearInterval(this.waitingTimer); }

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

  viewRequest(request: PrintRequest): void {
    const preview = window.open('', '_blank');
    if (!preview) {
      this.notifications.error('Your browser blocked the document preview. Allow pop-ups and try again.');
      return;
    }
    this.requests.getDocument(request.id).subscribe({
      next: (fileBlob) => {
        const url = URL.createObjectURL(fileBlob);
        preview.location.href = url;
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: () => {
        preview.close();
        this.notifications.error('The document is no longer available for preview.');
      },
    });
  }

  toggleMoreMenu(requestId: string): void {
    this.activeMenuId = this.activeMenuId === requestId ? null : requestId;
  }

  downloadFile(request: PrintRequest): void {
    this.activeMenuId = null;
    if (!this.canDownload()) {
      this.notifications.info('Downloads are disabled by this center\'s browser privacy preference.');
      return;
    }
    this.requests.getDocument(request.id).subscribe({
      next: (fileBlob) => {
        const url = URL.createObjectURL(fileBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = request.fileName;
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

  async printRequest(request: PrintRequest): Promise<void> {
    const centerId = this.auth.activeCenterId;
    if (!centerId) return;
    await this.printer.startPrint(centerId, request);
  }

  exportQueue(): void {
    const csv = ['Sequence,Request ID,Customer,Document,Priority', ...this.filteredRequests.map((request) =>
      [request.sequenceNumber, request.id, request.customerName, request.fileName, request.priority].map((value) => `"${value}"`).join(','),
    )].join('\n');
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); link.download = 'scan2print-pending-queue.csv'; link.click(); URL.revokeObjectURL(link.href);
  }

  logout(): void { this.auth.logout(); this.router.navigate(['/login']); }
}
