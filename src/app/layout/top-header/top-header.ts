import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-top-header',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './top-header.html',
  styleUrl: './top-header.css',
})
export class TopHeader implements OnInit, OnDestroy {
  @Input() title = 'Dashboard';
  @Input() subtitle = 'Manage your Scan2Print workspace';
  @Input() searchRoute = 'upload-requests';
  @Output() menuToggle = new EventEmitter<void>();

  centerName = 'Print Center';
  searchText = '';
  private readonly subscription = new Subscription();

  constructor(private readonly auth: AuthService, private readonly router: Router, private readonly notifications: NotificationService) {}

  ngOnInit(): void { this.subscription.add(this.auth.activeCenter$.subscribe((center) => this.centerName = center?.centerName ?? 'Print Center')); }
  ngOnDestroy(): void { this.subscription.unsubscribe(); }
  search(): void { this.router.navigate([`/${this.searchRoute}`], { queryParams: { search: this.searchText.trim() || null } }); }
  showNotifications(): void { this.notifications.info('Updates are shown as in-app notifications in this frontend prototype.'); }
}
