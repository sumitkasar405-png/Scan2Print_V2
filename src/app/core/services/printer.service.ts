import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { PrintRequest } from '../models/print-request.model';
import { PrinterState } from '../models/printer.model';
import { apiUrl } from '../config/api.config';
import { AuthService } from './auth.service';
import { NotificationService } from './notification.service';
import { RealtimeService } from './realtime.service';

interface BackendPrinter {
  _id: string;
  id?: string;
  name: string;
  systemName?: string;
  driver?: string;
  connection?: string;
  ipAddress?: string;
  paper?: string;
  paperRemaining?: number | null;
  tonerLevel?: number | null;
  status: string;
  error?: string;
  queueDepth?: number;
  isDefault?: boolean;
  enabled?: boolean;
}

interface BackendJob {
  _id: string;
  uploadId: string;
  printerId: string;
  status: string;
  progress?: number;
}

export interface AgentCredentials {
  centerId: string;
  mqttUsername: string;
  mqttPassword: string;
  mqttUrl: string;
  apiBaseUrl: string;
}

@Injectable({ providedIn: 'root' })
export class PrinterService {
  private readonly statesSubject = new BehaviorSubject<Record<string, PrinterState>>({});
  private readonly printersSubject = new BehaviorSubject<Record<string, BackendPrinter[]>>({});
  private readonly jobs = new Map<string, BackendJob>();

  readonly states$ = this.statesSubject.asObservable();
  readonly printers$ = this.printersSubject.asObservable();

  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    private readonly notifications: NotificationService,
    realtime: RealtimeService,
  ) {
    this.auth.activeCenter$.subscribe((center) => {
      if (!center) return;
      this.loadPrinters(center.id, true);
    });
    realtime.events$.subscribe((event) => this.handleRealtimeEvent(event.name, event.payload));
  }

  getState(centerId: string): PrinterState {
    return this.statesSubject.value[centerId] || this.offlineState();
  }

  getPrinters(centerId: string): BackendPrinter[] {
    return this.printersSubject.value[centerId] || [];
  }

  async detectPrinters(centerId: string): Promise<void> {
    try {
      const response = await firstValueFrom(this.http.post<{ printers: BackendPrinter[]; message?: string }>(apiUrl('printers/detect'), {}));
      this.setPrinters(centerId, response.printers || []);
      this.notifications.success(response.message || 'Installed printers detected.');
    } catch (error: any) {
      this.notifications.error(error?.error?.message || 'Could not detect installed printers.');
    }
  }

  // Kept as a compatibility alias for existing component bindings. It now
  // detects real OS printers and never creates browser-only demo data.
  connectDemoPrinter(centerId: string): void { void this.detectPrinters(centerId); }

  refresh(centerId: string): void {
    this.http.post<{ printers: BackendPrinter[] }>(apiUrl('printers/heartbeat'), {}).subscribe({
      next: (response) => this.setPrinters(centerId, response.printers || []),
      error: (error) => this.notifications.error(error?.error?.message || 'Printer status could not be refreshed.'),
    });
  }

  async setDefaultPrinter(centerId: string, printerId: string): Promise<void> {
    try {
      const response = await firstValueFrom(this.http.patch<{ printer: BackendPrinter }>(apiUrl(`printers/${encodeURIComponent(printerId)}`), { isDefault: true }));
      this.upsertPrinter(centerId, response.printer);
    } catch (error: any) {
      this.notifications.error(error?.error?.message || 'Could not select the default printer.');
    }
  }

  // Self-service: generates this shop's own Print Agent credentials with a
  // single click — no admin, no SSH, nothing outside the browser. The
  // password is shown once by the backend and never retrievable again.
  async generateAgentCredentials(): Promise<AgentCredentials | null> {
    try {
      const response = await firstValueFrom(
        this.http.post<{ credentials: AgentCredentials }>(apiUrl('printers/agent-credentials'), {}),
      );
      return response.credentials;
    } catch (error: any) {
      this.notifications.error(error?.error?.message || 'Could not generate Print Agent credentials.');
      return null;
    }
  }

  async startPrint(centerId: string, request: PrintRequest): Promise<void> {
    const printer = this.selectPrinter(centerId);
    if (!printer) {
      this.notifications.error('No installed printer is available. Detect a Windows printer first.');
      return;
    }
    try {
      const response = await firstValueFrom(this.http.post<{ job: BackendJob; message?: string }>(
        apiUrl(`queues/pending/${encodeURIComponent(request.id)}/print`), { printerId: printer._id },
      ));
      if (response.job) this.updateJob(centerId, response.job);
      this.notifications.info(response.message || `Sent ${request.fileName} to ${printer.name}.`);
    } catch (error: any) {
      this.notifications.error(error?.error?.message || 'The printer could not accept this document.');
    }
  }

  pause(centerId: string): void {
    const printer = this.selectPrinter(centerId);
    if (!printer) return;
    this.http.post(apiUrl(`printers/${encodeURIComponent(printer._id)}/pause`), {}).subscribe({
      error: (error) => this.notifications.error(error?.error?.message || 'Could not pause the printer.'),
    });
  }

  resume(centerId: string): void {
    const printer = this.selectPrinter(centerId);
    if (!printer) return;
    this.http.post(apiUrl(`printers/${encodeURIComponent(printer._id)}/resume`), {}).subscribe({
      error: (error) => this.notifications.error(error?.error?.message || 'Could not resume the printer.'),
    });
  }

  cancel(centerId: string): void {
    const activeJob = [...this.jobs.values()].find((job) => job.printerId === this.selectPrinter(centerId)?._id && ['queued', 'printing', 'paused'].includes(job.status));
    if (!activeJob) {
      this.notifications.error('There is no active printer job to cancel.');
      return;
    }
    this.http.post(apiUrl(`printers/jobs/${encodeURIComponent(activeJob._id)}/cancel`), {}).subscribe({
      error: (error) => this.notifications.error(error?.error?.message || 'Could not cancel the printer job.'),
    });
  }

  testPrint(centerId: string): void {
    const printer = this.selectPrinter(centerId);
    if (!printer) {
      this.notifications.error('No installed printer is available. Detect a Windows printer first.');
      return;
    }
    this.http.post<{ message?: string }>(apiUrl(`printers/${encodeURIComponent(printer._id)}/test-print`), {}).subscribe({
      next: (response) => this.notifications.info(response.message || 'Test page submitted to the printer.'),
      error: (error) => this.notifications.error(error?.error?.message || 'Test print could not be submitted.'),
    });
  }

  private loadPrinters(centerId: string, detectWhenEmpty: boolean): void {
    this.http.get<{ printers: BackendPrinter[] }>(apiUrl('printers')).subscribe({
      next: (response) => {
        const printers = response.printers || [];
        this.setPrinters(centerId, printers);
        if (detectWhenEmpty && !printers.length) void this.detectPrinters(centerId);
      },
      error: () => this.setPrinters(centerId, []),
    });
  }

  private handleRealtimeEvent(name: string, payload: any): void {
    const centerId = this.auth.activeCenterId;
    if (!centerId) return;
    if (['printer:status', 'printerStatus'].includes(name)) this.upsertPrinter(centerId, payload);
    if (name === 'printer:job' && payload) this.updateJob(centerId, payload);
    if (name === 'connected' || name === 'socket:ready') this.loadPrinters(centerId, false);
  }

  private setPrinters(centerId: string, printers: BackendPrinter[]): void {
    const normalized = printers.filter(Boolean);
    this.printersSubject.next({ ...this.printersSubject.value, [centerId]: normalized });
    this.publishState(centerId);
  }

  private upsertPrinter(centerId: string, incoming: BackendPrinter): void {
    if (!incoming?._id) return;
    const current = this.getPrinters(centerId);
    const index = current.findIndex((printer) => printer._id === incoming._id);
    const next = [...current];
    if (index >= 0) next[index] = { ...next[index], ...incoming };
    else next.push(incoming);
    this.setPrinters(centerId, next);
  }

  private updateJob(centerId: string, job: BackendJob): void {
    if (!job?._id) return;
    this.jobs.set(job._id, { ...this.jobs.get(job._id), ...job });
    this.publishState(centerId);
  }

  private publishState(centerId: string): void {
    const printer = this.selectPrinter(centerId);
    const activeJob = printer ? [...this.jobs.values()].find((job) => job.printerId === printer._id && ['queued', 'printing', 'paused'].includes(job.status)) : undefined;
    const state = printer ? this.stateFromPrinter(printer, activeJob) : this.offlineState();
    this.statesSubject.next({ ...this.statesSubject.value, [centerId]: state });
  }

  private selectPrinter(centerId: string): BackendPrinter | undefined {
    const printers = this.getPrinters(centerId).filter((printer) => printer.enabled !== false);
    return printers.find((printer) => printer.isDefault) || printers[0];
  }

  private stateFromPrinter(printer: BackendPrinter, job?: BackendJob): PrinterState {
    const statusMap: Record<string, PrinterState['status']> = {
      ready: 'Ready', printing: printer.queueDepth && printer.queueDepth > 1 ? 'Busy' : 'Printing', paused: 'Paused',
      offline: 'Offline', error: 'Error', unknown: 'Online',
    };
    const status = statusMap[String(printer.status).toLowerCase()] || 'Online';
    return {
      connected: printer.enabled !== false && !['Offline', 'Error'].includes(status), name: printer.name, status,
      connection: printer.connection || 'System printer', ipAddress: printer.ipAddress || '', paperSize: printer.paper || 'A4',
      paperRemaining: printer.paperRemaining ?? 0, tonerLevel: printer.tonerLevel ?? 0,
      driverStatus: printer.error || printer.driver || 'Connected', currentRequestId: job?.uploadId,
      progress: job?.progress || (job?.status === 'printing' ? 1 : 0), paused: job?.status === 'paused' || status === 'Paused',
    };
  }

  private offlineState(): PrinterState {
    return { connected: false, name: 'No printer detected', status: 'Offline', connection: 'Not connected', ipAddress: '', paperSize: 'A4', paperRemaining: 0, tonerLevel: 0, driverStatus: 'Not connected', progress: 0, paused: false };
  }
}
