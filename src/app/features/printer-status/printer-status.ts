import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { PrintRequest } from '../../core/models/print-request.model';
import { PrinterState } from '../../core/models/printer.model';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { PrinterService } from '../../core/services/printer.service';
import { PrintRequestService } from '../../core/services/print-request.service';

@Component({
  selector: 'app-printer-status', standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './printer-status.html', styleUrl: './printer-status.css',
})
export class PrinterStatus implements OnInit, OnDestroy {
  sidebarOpen = true;
  printer: PrinterState | null = null;
  currentJob: PrintRequest | null = null;
  pendingJobs: PrintRequest[] = [];
  pagesPrintedToday = 0;
  estimatedTimeLeft = 0;
  centerName = 'Print Center';
  searchText = '';
  private centerId = '';
  private requests: PrintRequest[] = [];
  private subscription = new Subscription();

  constructor(
    private readonly router: Router,
    private readonly auth: AuthService,
    private readonly printerService: PrinterService,
    private readonly requestService: PrintRequestService,
    private readonly notifications: NotificationService,
  ) {}

  ngOnInit(): void {
    const center = this.auth.currentCenter;
    if (!center) return;
    this.centerId = center.id;
    this.centerName = center.centerName;
    this.subscription.add(this.requestService.forCenter(center.id).subscribe((requests) => { this.requests = requests; this.rebuild(); }));
    this.subscription.add(this.printerService.states$.subscribe(() => this.rebuild()));
  }

  ngOnDestroy(): void { this.subscription.unsubscribe(); }
  toggleSidebar(): void { this.sidebarOpen = !this.sidebarOpen; }

  rebuild(): void {
    if (!this.centerId) return;
    const state = this.printerService.getState(this.centerId);
    this.printer = state.connected ? state : null;
    this.currentJob = state.currentRequestId ? this.requests.find((request) => request.id === state.currentRequestId) ?? null : null;
    this.pendingJobs = this.requests.filter((request) => request.status === 'pending');
    const today = new Date().toDateString();
    this.pagesPrintedToday = this.requests.filter((request) => (request.status === 'completed' || request.status === 'deleted') && request.completedAt && new Date(request.completedAt).toDateString() === today)
      .reduce((total, request) => total + request.pages * request.copies, 0);
    this.estimatedTimeLeft = this.currentJob ? Math.ceil(((100 - state.progress) / 100) * this.currentJob.pages * this.currentJob.copies * 2) : 0;
  }

  refreshStatus(): void { this.printerService.refresh(this.centerId); }
  addPrinter(): void { this.printerService.connectDemoPrinter(this.centerId); }
  async printJob(job: PrintRequest): Promise<void> { await this.printerService.startPrint(this.centerId, job); }
  pauseJob(): void { this.printerService.pause(this.centerId); }
  resumeJob(): void { this.printerService.resume(this.centerId); }
  cancelJob(): void { if (window.confirm('Cancel this simulated print job and return it to the queue?')) this.printerService.cancel(this.centerId); }
  testPrint(): void { this.printerService.testPrint(this.centerId); }
  clearQueue(): void {
    if (!window.confirm('Remove every pending request from the print queue?')) return;
    const requestIds = this.pendingJobs.map((job) => job.id);
    if (!requestIds.length) return;
    this.requestService.deletePrintRequests(requestIds).subscribe({
      next: () => {
        this.requestService.refreshRequests();
        this.notifications.success('Pending queue cleared.');
      },
      error: (error) => this.notifications.error(error?.error?.message || 'Could not clear the pending queue.'),
    });
  }
  searchUploads(): void { this.router.navigate(['/upload-requests'], { queryParams: { search: this.searchText.trim() || null } }); }
  showNotifications(): void { this.notifications.info('Printer events are shown here while this browser session is open.'); }
  logout(): void { this.auth.logout(); this.router.navigate(['/login']); }
}
