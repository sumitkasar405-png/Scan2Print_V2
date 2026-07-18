import { Injectable } from '@angular/core';
import { PrintRequest } from '../models/print-request.model';
import { NotificationService } from './notification.service';
import { PrintRequestService } from './print-request.service';

@Injectable({ providedIn: 'root' })
export class QueueService {
  constructor(
    private readonly requests: PrintRequestService,
    private readonly notifications: NotificationService,
  ) {}

  accept(request: PrintRequest): boolean {
    const updated = this.requests.accept(request.id);
    if (!updated) {
      this.notifications.error('This request can no longer be accepted.');
      return false;
    }
    this.notifications.success(`${updated.id} moved to the pending queue.`);
    return true;
  }
}
