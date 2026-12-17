import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastContainer } from './core/components/toast-container/toast-container';
import { PrintRequestService } from './core/services/print-request.service';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterOutlet, ToastContainer],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  protected readonly title = signal('Scan2Print');

  constructor(private readonly requests: PrintRequestService) {
    this.requests.cleanupExpired(false);
  }
}