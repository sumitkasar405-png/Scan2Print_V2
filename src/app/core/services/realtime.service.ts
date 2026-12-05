import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject, from, switchMap, catchError, of } from 'rxjs';
import { API_BASE_URL, WS_BACKEND_URL } from '../config/api.config';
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
  private socketScriptLoaded = false;
  private socketScriptLoading = false;

  readonly events$ = this.eventsSubject.asObservable();
  readonly connected$ = this.connectedSubject.asObservable();

  constructor(private readonly auth: AuthService) {
    this.auth.activeCenter$.subscribe((center) => {
      this.activeCenterId = center?.id || '';
      if (center && this.auth.getToken()) this.connect();
      else this.disconnect();
    });
  }

  /** Dynamically load Socket.IO client script only when needed */
  private loadSocketScript(): Promise<void> {
    if (this.socketScriptLoaded || typeof window === 'undefined' || window.io) {
      this.socketScriptLoaded = true;
      return Promise.resolve();
    }
    if (this.socketScriptLoading) {
      // Wait for existing load to complete
      return new Promise((resolve) => {
        const checkInterval = setInterval(() => {
          if (this.socketScriptLoaded || window.io) {
            clearInterval(checkInterval);
            this.socketScriptLoaded = true;
            resolve();
          }
        }, 50);
      });
    }
    this.socketScriptLoading = true;
    return new Promise((resolve) => {
      // Load Socket.IO client from the WebSocket backend URL
      const wsUrl = WS_BACKEND_URL.startsWith('http') 
        ? WS_BACKEND_URL 
        : `${window.location.origin}${WS_BACKEND_URL}`;
      const script = document.createElement('script');
      script.src = `${wsUrl.replace(/\/$/, '')}/socket.io/socket.io.js`;
      script.async = true;
      script.onload = () => {
        this.socketScriptLoaded = true;
        this.socketScriptLoading = false;
        resolve();
      };
      script.onerror = () => {
        this.socketScriptLoading = false;
        console.warn('Failed to load Socket.IO script, real-time features unavailable');
        resolve();
      };
      document.head.appendChild(script);
    });
  }

  private async connect(): Promise<void> {
    if (this.socket || typeof window === 'undefined') return;
    const token = this.auth.getToken();
    if (!token) return;
    
    // Load Socket.IO script on demand
    await this.loadSocketScript();
    if (!window.io) return;

    // Use dedicated WebSocket backend URL (Render backend directly)
    // Vercel rewrites don't reliably proxy WebSocket connections
    const wsUrl = WS_BACKEND_URL.startsWith('http') 
      ? WS_BACKEND_URL 
      : `${window.location.origin}${WS_BACKEND_URL}`;
    
    this.socket = window.io(wsUrl, {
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
