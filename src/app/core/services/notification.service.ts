import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type NotificationType = 'success' | 'error' | 'info';

export interface AppNotification {
  id: number;
  message: string;
  type: NotificationType;
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly subject = new BehaviorSubject<AppNotification[]>([]);
  readonly notifications$ = this.subject.asObservable();
  private nextId = 1;

  success(message: string): void { this.push(message, 'success'); }
  error(message: string): void { this.push(message, 'error'); }
  info(message: string): void { this.push(message, 'info'); }

  dismiss(id: number): void {
    this.subject.next(this.subject.value.filter((notification) => notification.id !== id));
  }

  private push(message: string, type: NotificationType): void {
    const notification: AppNotification = { id: this.nextId++, message, type };
    this.subject.next([...this.subject.value, notification]);
    window.setTimeout(() => this.dismiss(notification.id), 4200);
  }
}
