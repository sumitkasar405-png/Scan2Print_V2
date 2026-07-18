import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { PrintRequest } from '../models/print-request.model';
import { PrinterState } from '../models/printer.model';
import { NotificationService } from './notification.service';
import { PrintRequestService } from './print-request.service';
import { StorageService } from './storage.service';

const PRINTERS_KEY = 'scan2print.printers';

@Injectable({ providedIn: 'root' })
export class PrinterService implements OnDestroy {
  private readonly statesSubject: BehaviorSubject<Record<string, PrinterState>>;
  readonly states$;
  private jobTimer?: ReturnType<typeof setInterval>;
  private activeCenterId?: string;

  constructor(
    private readonly storage: StorageService,
    private readonly requests: PrintRequestService,
    private readonly notifications: NotificationService,
  ) {
    this.statesSubject = new BehaviorSubject<Record<string, PrinterState>>(
      this.storage.get<Record<string, PrinterState>>(PRINTERS_KEY, {}),
    );
    this.states$ = this.statesSubject.asObservable();
  }

  ngOnDestroy(): void {
    if (this.jobTimer) clearInterval(this.jobTimer);
  }

  getState(centerId: string): PrinterState {
    return this.statesSubject.value[centerId] ?? this.defaultState();
  }

  connectDemoPrinter(centerId: string): void {
    this.save(centerId, {
      ...this.defaultState(),
      connected: true,
      name: 'Scan2Print Demo Printer',
      status: 'Ready',
      connection: 'Browser demo',
      driverStatus: 'Simulated',
    });
    this.notifications.success('Demo printer connected.');
  }

  refresh(centerId: string): void {
    const state = this.getState(centerId);
    this.save(centerId, { ...state, status: state.connected && !state.currentRequestId ? 'Ready' : state.status });
    this.notifications.info('Printer status refreshed.');
  }

  async startPrint(centerId: string, request: PrintRequest): Promise<void> {
    let state = this.getState(centerId);
    if (state.currentRequestId) {
      this.notifications.error('A simulated print job is already in progress. Pause, resume, or cancel it before starting another one.');
      return;
    }
    if (!state.connected) {
      this.connectDemoPrinter(centerId);
      state = this.getState(centerId);
    }
    const changed = this.requests.markPrinting(request.id);
    if (!changed) {
      this.notifications.error('This request is no longer pending.');
      return;
    }
    this.activeCenterId = centerId;
    this.save(centerId, { ...state, status: 'Printing', currentRequestId: request.id, progress: 0, paused: false });
    this.notifications.info('Printing started. Your browser print dialog may open.');
    // TODO: Replace with a local print agent or backend printer bridge.
    window.setTimeout(() => window.print(), 0);
    this.runProgress(centerId, request.id);
  }

  pause(centerId: string): void {
    const state = this.getState(centerId);
    if (!state.currentRequestId || state.paused) return;
    if (this.jobTimer) clearInterval(this.jobTimer);
    this.save(centerId, { ...state, status: 'Paused', paused: true });
    this.notifications.info('Simulated print job paused.');
  }

  resume(centerId: string): void {
    const state = this.getState(centerId);
    if (!state.currentRequestId || !state.paused) return;
    this.save(centerId, { ...state, status: 'Printing', paused: false });
    this.runProgress(centerId, state.currentRequestId);
    this.notifications.info('Simulated print job resumed.');
  }

  cancel(centerId: string): void {
    const state = this.getState(centerId);
    if (!state.currentRequestId) return;
    if (this.jobTimer) clearInterval(this.jobTimer);
    this.requests.returnToPending(state.currentRequestId);
    this.save(centerId, { ...state, status: 'Ready', currentRequestId: undefined, progress: 0, paused: false });
    this.notifications.info('Print job cancelled and returned to the queue.');
  }

  testPrint(centerId: string): void {
    if (!this.getState(centerId).connected) this.connectDemoPrinter(centerId);
    this.notifications.info('Test print prepared. Use the browser print dialog to continue.');
    window.setTimeout(() => window.print(), 0);
  }

  private runProgress(centerId: string, requestId: string): void {
    if (this.jobTimer) clearInterval(this.jobTimer);
    this.jobTimer = setInterval(() => {
      const state = this.getState(centerId);
      if (state.currentRequestId !== requestId || state.paused) return;
      const progress = Math.min(100, state.progress + 20);
      if (progress < 100) {
        this.save(centerId, { ...state, progress });
        return;
      }
      clearInterval(this.jobTimer);
      this.requests.complete(requestId);
      this.save(centerId, { ...state, status: 'Ready', currentRequestId: undefined, progress: 0, paused: false });
      this.notifications.success('Printing completed. The auto-delete countdown has started.');
    }, 450);
  }

  private save(centerId: string, state: PrinterState): void {
    const states = { ...this.statesSubject.value, [centerId]: state };
    this.storage.set(PRINTERS_KEY, states);
    this.statesSubject.next(states);
  }

  private defaultState(): PrinterState {
    return {
      connected: false,
      name: 'No printer connected',
      status: 'Offline',
      connection: 'Not connected',
      ipAddress: '',
      paperSize: 'A4',
      paperRemaining: 100,
      tonerLevel: 100,
      driverStatus: 'Not connected',
      progress: 0,
      paused: false,
    };
  }
}
