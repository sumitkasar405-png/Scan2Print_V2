import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { PrintRequest } from '../../core/models/print-request.model';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { PrinterService } from '../../core/services/printer.service';
import { PrintRequestService } from '../../core/services/print-request.service';

@Component({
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
  private subscription = new Subscription();

  constructor(
    private readonly router: Router,
    private readonly auth: AuthService,
    private readonly requests: PrintRequestService,
    private readonly printer: PrinterService,
    private readonly notifications: NotificationService,
  ) {}

  ngOnInit(): void {
    const center = this.auth.currentCenter;
    if (!center) return;
    this.centerName = center.centerName;
    this.subscription.add(this.requests.forCenter(center.id).subscribe((requests) => this.loadDashboardData(requests)));
    this.subscription.add(this.printer.states$.subscribe(() => {
      const state = this.printer.getState(center.id);
      this.printerConnected = state.connected;
      this.printerLabel = state.connected ? state.status : 'No Printer Connected';
    }));
  }

  ngOnDestroy(): void { this.subscription.unsubscribe(); }

  toggleSidebar(): void { this.sidebarOpen = !this.sidebarOpen; }

  loadDashboardData(requests: PrintRequest[] = []): void {
    const active = requests.filter((item) => item.status !== 'deleted');
    const today = new Date().toDateString();
    this.totalUploads = active.length;
    this.pendingRequests = active.filter((item) => item.status === 'pending').length;
    this.completedToday = active.filter((item) => item.status === 'completed' && item.completedAt && new Date(item.completedAt).toDateString() === today).length;
    this.todaysPrints = this.completedToday;
    this.storageUsed = active.filter((item) => !!item.fileData).reduce((total, item) => total + item.fileSize, 0) / (1024 * 1024);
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

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
