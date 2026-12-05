import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, map } from 'rxjs';
import { apiUrl } from '../config/api.config';
import { AuthService } from './auth.service';
import { RealtimeService } from './realtime.service';
import { PrintRequest, PrintRequestStatus, Priority } from '../models/print-request.model';

export interface PrintRequestsResponse {
  success: boolean;
  message: string;
  requests: any[];
  pagination?: { page: number; limit: number; total: number; pages: number };
}

export interface PrintRequestResponse {
  success: boolean;
  message: string;
  request: any;
}

@Injectable({ providedIn: 'root' })
export class PrintRequestService {
  private readonly apiUrl = apiUrl('print-requests');
  private readonly requestsSubject = new BehaviorSubject<PrintRequest[]>([]);
  private latestRealtimeChange = 0;

  readonly requests$ = this.requestsSubject.asObservable();

  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    realtime: RealtimeService,
  ) {
    this.auth.activeCenter$.subscribe((center) => {
      if (!center) {
        this.requestsSubject.next([]);
        return;
      }
      this.refreshRequests();
    });
    realtime.events$.subscribe((event) => this.handleRealtimeEvent(event.name, event.payload));
  }

  getPrintRequests(): Observable<PrintRequestsResponse> {
    return this.http.get<PrintRequestsResponse>(this.apiUrl);
  }

  getNormalizedPrintRequestById(requestId: string): Observable<PrintRequest> {
    return this.http.get<PrintRequestResponse>(`${this.apiUrl}/${encodeURIComponent(requestId)}`)
      .pipe(map((response) => this.normalizeRequest(response.request)));
  }

  updatePrintRequestStatus(requestId: string, status: PrintRequestStatus | 'rejected' | 'failed', reason = ''): Observable<PrintRequestResponse> {
    return this.http.patch<PrintRequestResponse>(`${this.apiUrl}/${encodeURIComponent(requestId)}/status`, {
      status, ...(reason ? { reason } : {}),
    });
  }

  getDocumentUrl(requestId: string, fileIndex?: number): string {
    const baseUrl = `${this.apiUrl}/${encodeURIComponent(requestId)}/document`;
    if (fileIndex !== undefined && fileIndex > 0) {
      return `${baseUrl}?fileIndex=${fileIndex}`;
    }
    return baseUrl;
  }

  getDocument(requestId: string, fileIndex?: number): Observable<Blob> {
    return this.http.get(this.getDocumentUrl(requestId, fileIndex), { responseType: 'blob' });
  }

  deletePrintRequest(requestId: string): Observable<{ success: boolean; message: string }> {
    return this.http.delete<{ success: boolean; message: string }>(`${this.apiUrl}/${encodeURIComponent(requestId)}`);
  }

  deletePrintRequests(requestIds: string[]): Observable<unknown> {
    return new Observable((subscriber) => {
      Promise.all(requestIds.map((id) => new Promise<void>((resolve, reject) => {
        this.deletePrintRequest(id).subscribe({ next: () => resolve(), error: reject });
      }))).then(() => { subscriber.next( undefined ); subscriber.complete(); }).catch((error) => subscriber.error(error));
    });
  }

  refreshRequests(): void {
    if (!this.auth.getToken()) return;
    const startedAt = this.latestRealtimeChange;
    this.getPrintRequests().subscribe({
      next: (response) => {
        if (response.success && startedAt === this.latestRealtimeChange) this.setRequests(response.requests || []);
      },
      error: () => undefined,
    });
  }

  forCenter(centerId: string): Observable<PrintRequest[]> {
    return this.requests$.pipe(map((requests) => requests.filter((request) => request.centerId === centerId)));
  }

  listForCenter(centerId: string): PrintRequest[] {
    return this.requestsSubject.value.filter((request) => request.centerId === centerId);
  }

  /** Server retention is authoritative; this only removes an already expired visual item until its socket event arrives. */
  cleanupExpired(refresh = true): number {
    const now = Date.now();
    const active = this.requestsSubject.value.filter((request) => !request.deleteAt || Date.parse(request.deleteAt) > now);
    const removed = this.requestsSubject.value.length - active.length;
    if (removed) this.requestsSubject.next(active);
    if (refresh) this.refreshRequests();
    return removed;
  }

  // Compatibility helpers used by older pages. They perform real API calls;
  // no request is fabricated in the browser.
  accept(requestId: string): PrintRequest | null {
    const request = this.findLocalRequest(requestId);
    this.updatePrintRequestStatus(requestId, 'pending').subscribe({ next: () => this.refreshRequests(), error: () => this.refreshRequests() });
    return request;
  }

  markPrinting(requestId: string): PrintRequest | null { return this.findLocalRequest(requestId); }
  returnToPending(requestId: string): void { this.updatePrintRequestStatus(requestId, 'pending').subscribe({ next: () => this.refreshRequests(), error: () => this.refreshRequests() }); }
  complete(requestId: string): void { this.updatePrintRequestStatus(requestId, 'completed').subscribe({ next: () => this.refreshRequests(), error: () => this.refreshRequests() }); }
  removePendingForCenter(centerId: string): void { this.requestsSubject.next(this.requestsSubject.value.filter((request) => !(request.centerId === centerId && ['pending', 'printing'].includes(request.status)))); }
  removeCompletedForCenter(centerId: string): void { this.requestsSubject.next(this.requestsSubject.value.filter((request) => !(request.centerId === centerId && request.status === 'completed'))); }

  private handleRealtimeEvent(name: string, payload: any): void {
    if (name === 'connected' || name === 'socket:ready') {
      this.refreshRequests();
      return;
    }
    if (['upload:new', 'upload:updated', 'upload:completed', 'uploadCreated', 'uploadUpdated', 'printStarted', 'printCompleted'].includes(name)) {
      this.upsertLiveRequest(payload?.upload || payload);
      return;
    }
    if (['queue:updated', 'queueUpdated', 'statusChanged'].includes(name)) {
      this.upsertLiveRequest(payload?.upload);
      return;
    }
    if (['upload:deleted', 'fileDeleted'].includes(name)) this.removeLiveRequest(payload?.uploadId);
  }

  private setRequests(requests: any[]): void {
    this.requestsSubject.next(requests.map((request, index) => this.normalizeRequest(request, index)));
  }

  private upsertLiveRequest(raw: any): void {
    if (!raw) return;
    const request = this.normalizeRequest(raw);
    if (request.centerId !== this.auth.activeCenterId) return;
    this.latestRealtimeChange += 1;
    const current = this.requestsSubject.value;
    const index = current.findIndex((item) => item.id === request.id);
    const next = [...current];
    if (index >= 0) next[index] = request;
    else next.unshift(request);
    this.requestsSubject.next(next);
  }

  private removeLiveRequest(id: unknown): void {
    const requestId = String(id || '');
    if (!requestId) return;
    this.latestRealtimeChange += 1;
    this.requestsSubject.next(this.requestsSubject.value.filter((request) => request.id !== requestId));
  }

  private findLocalRequest(requestId: string): PrintRequest | null {
    return this.requestsSubject.value.find((request) => request.id === requestId || request.requestId === requestId) || null;
  }

  private normalizeRequest(request: any, index = 0): PrintRequest {
    const id = String(request?._id || request?.id || request?.requestId || '');
    const createdAt = this.normalizeDate(request?.createdAt || request?.uploadedAt) || new Date().toISOString();
    const status = this.normalizeStatus(request?.status);
    const name = String(request?.originalFileName || request?.fileName || 'Document');
    return {
      _id: id, id, requestId: String(request?.requestId || id), sequenceNumber: Number(request?.sequenceNumber) || index + 1,
      tokenNumber: Number(request?.tokenNumber) || index + 1,
      tokenSubIndex: request?.tokenSubIndex != null ? Number(request.tokenSubIndex) : null,
      centerId: String(request?.centerId?._id || request?.centerId?.id || request?.centerId || ''),
      printCenterName: String(request?.printCenterName || request?.centerName || ''),
      customerName: String(request?.customerName || 'Customer'), customerMobile: String(request?.customerMobile || request?.customerPhone || ''),
      customerPhone: String(request?.customerPhone || request?.customerMobile || ''), originalFileName: name, fileName: name,
      storedFileName: undefined, filePath: undefined, fileUrl: request?.fileUrl ? String(request.fileUrl) : undefined, fileData: null,
      fileType: String(request?.fileType || request?.mimeType || this.extension(name)), mimeType: String(request?.mimeType || request?.fileType || 'application/octet-stream'),
      fileSize: Number(request?.fileSize) || 0, copies: Number(request?.copies) || 1, colorMode: String(request?.colorMode || 'black-white'),
      paperSize: String(request?.paperSize || 'A4'), printSide: String(request?.printSide || 'single'), instructions: String(request?.instructions || ''),
      pages: Number(request?.pages) || 0, priority: this.normalizePriority(request?.priority), status,
      printedBy: String(request?.printerName || request?.printedBy || ''), printTimeSeconds: Number(request?.printTimeSeconds) || 0,
      uploadedAt: this.normalizeDate(request?.uploadedAt || createdAt) || createdAt, acceptedAt: this.normalizeDate(request?.acceptedAt),
      createdAt, updatedAt: this.normalizeDate(request?.updatedAt || createdAt) || createdAt,
      completedAt: this.normalizeDate(request?.completedAt), deleteAt: this.normalizeDate(request?.deleteAt),
    };
  }

  private normalizeDate(value: unknown): string | null {
    if (!value) return null;
    const parsed = new Date(String(value));
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  private normalizeStatus(value: unknown): PrintRequestStatus {
    const status = String(value || 'new').toLowerCase();
    return ['new', 'pending', 'printing', 'completed', 'deleted', 'rejected', 'failed'].includes(status)
      ? status as PrintRequestStatus : 'new';
  }

  private normalizePriority(value: unknown): Priority {
    return ['normal', 'high', 'urgent'].includes(String(value)) ? value as Priority : 'normal';
  }

  private extension(name: string): string { return name.split('.').pop()?.toLowerCase() || 'document'; }
}
