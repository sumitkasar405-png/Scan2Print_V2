import { AsyncPipe, NgFor, NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { NotificationService } from '../../services/notification.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-toast-container',
  standalone: true,
  imports: [AsyncPipe, NgFor, NgClass],
  template: `
    <div class="toast-stack" aria-live="polite">
      <button *ngFor="let toast of notifications.notifications$ | async" type="button" class="toast" [ngClass]="toast.type" (click)="notifications.dismiss(toast.id)">
        <i class="fa-solid" [ngClass]="toast.type === 'success' ? 'fa-circle-check' : toast.type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-info'"></i>
        <span>{{ toast.message }}</span>
      </button>
    </div>
  `,
  styles: [`
    .toast-stack { position: fixed; z-index: 2000; top: 1rem; right: 1rem; display: grid; gap: .65rem; width: min(360px, calc(100vw - 2rem)); }
    .toast { border: 0; border-left: 4px solid #3b82f6; border-radius: .65rem; background: #fff; box-shadow: 0 10px 30px rgba(15, 23, 42, .18); color: #1e293b; display: flex; align-items: center; gap: .65rem; padding: .85rem 1rem; text-align: left; cursor: pointer; }
    .toast.success { border-color: #10b981; } .toast.success i { color: #10b981; } .toast.error { border-color: #ef4444; } .toast.error i { color: #ef4444; } .toast.info i { color: #3b82f6; }
  `],
})
export class ToastContainer {
  constructor(readonly notifications: NotificationService) {}
}
