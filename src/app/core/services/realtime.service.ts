import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { AuthService } from './auth.service';

interface RealtimeSocket {
  on(event: string, listener: (payload?: any) => void): RealtimeSocket;
  emit(event: string, ...args: any[]): RealtimeSocket;
  disconnect(): void;
}

interface RealtimeSocketFactory {
  (url: string, options: Record<string, unknown>): RealtimeSocket;
}

declare global {
  interface Window { io?: RealtimeSocketFactory; }
}

export interface RealtimeEvent {
  name: string;
  payload: any;
}

/** A single authenticated Socket.IO connection shared by all owner screens. */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private socket?: RealtimeSocket;
  private activeCenterId = '';
  private readonly eventsSubject = new Subject<RealtimeEvent>();
  private readonly connectedSubject = new BehaviorSubject(false);

  readonly events$ = this.eventsSubject.asObservable();
  readonly connected$ = this.connectedSubject.asObservable();

  constructor(private readonly auth: AuthService) {
    this.auth.activeCenter$.subscribe((center) => {
      this.activeCenterId = center?.id || '';
      if (center && this.auth.getToken()) this.connect();
      else this.disconnect();
    });
  }

  private connect(): void {
    if (this.socket || typeof window === 'undefined' || !window.io) return;
    const token = this.auth.getToken();
    if (!token) return;
    const api = new URL(API_BASE_URL, window.location.origin);
    this.socket = window.io(api.origin, {
      path: '/socket.io', auth: { token }, transports: ['websocket', 'polling'],
      reconnection: true, reconnectionAttempts: Infinity, reconnectionDelay: 1_000,
      reconnectionDelayMax: 10_000, timeout: 10_000,
    });

    this.socket.on('connect', () => {
      this.connectedSubject.next(true);
      if (this.activeCenterId) this.socket?.emit('subscribe-center', this.activeCenterId);
      this.eventsSubject.next({ name: 'connected', payload: { centerId: this.activeCenterId } });
    });
    this.socket.on('disconnect', () => this.connectedSubject.next(false));
    this.socket.on('connect_error', (error) => this.eventsSubject.next({ name: 'connectError', payload: error }));
    [
      'socket:ready', 'upload:new', 'upload:updated', 'upload:completed', 'upload:deleted', 'queue:updated',
      'uploadCreated', 'uploadUpdated', 'printStarted', 'printCompleted', 'queueUpdated', 'dashboardUpdated',
      'statusChanged', 'printer:status', 'printer:job', 'printerStatus', 'fileDeleted', 'storageUpdated',
      'dashboard:updated', 'reports:updated', 'settings:updated',
    ].forEach((name) => this.socket?.on(name, (payload) => this.eventsSubject.next({ name, payload })));
  }

  private disconnect(): void {
    this.socket?.disconnect();
    this.socket = undefined;
    this.connectedSubject.next(false);
  }
}
