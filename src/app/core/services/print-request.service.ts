import {
  Injectable
} from '@angular/core';

import {
  HttpClient
} from '@angular/common/http';

import {
  BehaviorSubject,
  forkJoin,
  Observable,
  Subscription,
  catchError,
  map,
  of,
  switchMap,
  timer
} from 'rxjs';

import { apiUrl } from '../config/api.config';
import { API_BASE_URL } from '../config/api.config';
import { AuthService } from './auth.service';

import {
  PrintRequest,
  PrintRequestStatus,
  Priority
} from '../models/print-request.model';


// ================= API RESPONSES =================

export interface PrintRequestsResponse {

  success: boolean;

  message: string;

  requests: any[];

}


export interface PrintRequestResponse {

  success: boolean;

  message: string;

  request: any;

}

interface OwnerSocket {
  on(event: string, listener: (payload: any) => void): OwnerSocket;
  disconnect(): void;
}

interface OwnerSocketFactory {
  (url: string, options: Record<string, unknown>): OwnerSocket;
}

declare global {
  interface Window {
    io?: OwnerSocketFactory;
  }
}


@Injectable({
  providedIn: 'root'
})
export class PrintRequestService {


  // ================= API URL =================

  private readonly apiUrl = apiUrl('print-requests');


  // ================= REQUEST STATE =================

  private readonly requestsSubject =

    new BehaviorSubject<PrintRequest[]>([]);


  readonly requests$ =

    this.requestsSubject.asObservable();

  private liveUpdates?: Subscription;

  private realtimeSocket?: OwnerSocket;
  // Incremented only for authoritative Socket.IO mutations. HTTP snapshots
  // started before a mutation are ignored when they return.
  private latestRealtimeChange = 0;


  // ================= CONSTRUCTOR =================

  constructor(

    private http: HttpClient,
    private auth: AuthService

  ) {

    console.log(
      'LIVE PRINT REQUEST SERVICE RUNNING'
    );


    this.auth.activeCenter$
      .subscribe((center) => {
        if (!center) {
          this.stopLiveUpdates();
          this.requestsSubject.next([]);
          return;
        }

        this.startLiveUpdates();
      });

  }


  // ==================================================
  // NORMALIZE BACKEND REQUEST
  // ==================================================

  private normalizeRequest(

    request: any,

    index: number = 0

  ): PrintRequest {


    // ================= SAFE REQUEST ID =================

    const requestId: string =

      String(

        request?._id ||

        request?.id ||

        request?.requestId ||

        ''

      );


    // ================= SAFE CREATED DATE =================

    const createdAt: string =

      this.normalizeDate(

        request?.createdAt ||

        request?.uploadedAt ||

        new Date().toISOString()

      ) || new Date().toISOString();


    // ================= SAFE STATUS =================

    const status:

      PrintRequestStatus =

      this.normalizeStatus(

        request?.status

      );


    // ================= SAFE PRIORITY =================

    const priority:

      Priority =

      this.normalizePriority(

        request?.priority

      );


    // ================= NORMALIZED REQUEST =================

    return {


      // ================= DATABASE =================

      _id:
        requestId,

      id:
        requestId,


      // ================= REQUEST INFORMATION =================

      requestId:

        String(

          request?.requestId ||

          requestId

        ),

      sequenceNumber:

        Number(

          request?.sequenceNumber

        ) ||

        index + 1,


      // ================= PRINT CENTER =================

      centerId:

        String(

          request?.centerId?._id ||

          request?.centerId?.id ||

          request?.centerId ||

          ''

        ),

      printCenterName:

        String(

          request?.printCenterName ||

          request?.centerName ||

          request?.centerId?.printCenterName ||

          request?.centerId?.centerName ||

          ''

        ),


      // ================= CUSTOMER =================

      customerName:

        String(

          request?.customerName ||

          'Customer'

        ),

      customerMobile:

        String(

          request?.customerMobile ||

          request?.customerPhone ||

          ''

        ),

      customerPhone:

        String(

          request?.customerPhone ||

          request?.customerMobile ||

          ''

        ),


      // ================= DOCUMENT =================

      originalFileName:

        String(

          request?.originalFileName ||

          request?.fileName ||

          'Document'

        ),

      fileName:

        String(

          request?.fileName ||

          request?.originalFileName ||

          'Document'

        ),

      storedFileName:

        request?.storedFileName

          ? String(
              request.storedFileName
            )

          : undefined,

      filePath:

        request?.filePath

          ? String(
              request.filePath
            )

          : undefined,

      fileUrl:

        request?.fileUrl

          ? String(
              request.fileUrl
            )

          : undefined,

      fileData:

        request?.fileData

          ? String(
              request.fileData
            )

          : null,

      fileType:

        String(

          request?.fileType ||

          request?.mimeType ||

          this.getFileTypeFromName(

            request?.originalFileName ||

            request?.fileName ||

            ''

          )

        ),

      mimeType:

        String(

          request?.mimeType ||

          request?.fileType ||

          'application/octet-stream'

        ),

      fileSize:

        Number(

          request?.fileSize

        ) || 0,


      // ================= PRINT OPTIONS =================

      copies:

        Number(

          request?.copies

        ) || 1,

      colorMode:

        String(

          request?.colorMode ||

          'black-white'

        ),

      paperSize:

        String(

          request?.paperSize ||

          'A4'

        ),

      printSide:

        String(

          request?.printSide ||

          'single'

        ),

      instructions:

        String(

          request?.instructions ||

          ''

        ),

      pages:

        Number(

          request?.pages

        ) || 1,

      priority:
        priority,


      // ================= STATUS =================

      status:
        status,


      // ================= PRINT INFORMATION =================

      printedBy:

        String(

          request?.printedBy ||

          'Print Center'

        ),

      printTimeSeconds:

        Number(

          request?.printTimeSeconds

        ) || 0,


      // ================= DATES =================

      uploadedAt:

        this.normalizeDate(

          request?.uploadedAt ||

          createdAt

        ) ||

        createdAt,

      acceptedAt:

        this.normalizeDate(

          request?.acceptedAt

        ),

      createdAt:
        createdAt,

      updatedAt:

        this.normalizeDate(

          request?.updatedAt ||

          createdAt

        ) ||

        createdAt,

      completedAt:

        this.normalizeDate(

          request?.completedAt

        ),

      deleteAt:

        this.normalizeDate(

          request?.deleteAt

        )

    };

  }


  // ==================================================
  // NORMALIZE DATE
  // ==================================================

  private normalizeDate(

    value: unknown

  ): string | null {


    if (!value) {

      return null;

    }


    if (
      value instanceof Date
    ) {

      return value.toISOString();

    }


    const date =

      new Date(

        String(value)

      );


    if (

      Number.isNaN(

        date.getTime()

      )

    ) {

      return null;

    }


    return date.toISOString();

  }


  // ==================================================
  // NORMALIZE STATUS
  // ==================================================

  private normalizeStatus(

    value: unknown

  ): PrintRequestStatus {


    switch (value) {

      case 'pending':

        return 'pending';


      case 'printing':

        return 'printing';


      case 'completed':

        return 'completed';


      case 'deleted':

        return 'deleted';


      case 'new':

      default:

        return 'new';

    }

  }


  // ==================================================
  // NORMALIZE PRIORITY
  // ==================================================

  private normalizePriority(

    value: unknown

  ): Priority {


    switch (value) {

      case 'high':

        return 'high';


      case 'urgent':

        return 'urgent';


      case 'normal':

      default:

        return 'normal';

    }

  }


  // ==================================================
  // GET FILE TYPE FROM NAME
  // ==================================================

  private getFileTypeFromName(

    fileName: unknown

  ): string {


    const safeFileName =

      String(

        fileName ||

        ''

      );


    const extension =

      safeFileName

        .split('.')

        .pop()

        ?.toLowerCase();


    return extension || 'document';

  }


  // ==================================================
  // SET REQUEST STATE
  // ==================================================

  private setRequests(

    requests: any[]

  ): void {


    const normalizedRequests:

      PrintRequest[] =

      requests.map(

        (

          request: any,

          index: number

        ) =>

          this.normalizeRequest(

            request,

            index

          )

      );


    this.requestsSubject.next(

      normalizedRequests

    );

  }


  // ==================================================
  // REFRESH LIVE REQUESTS
  // ==================================================

  refreshRequests(): void {

    const refreshStartedAfterRealtimeChange = this.latestRealtimeChange;


    const token =

      localStorage.getItem(

        'token'

      );


    if (!token) {

      console.warn(

        'PRINT REQUEST REFRESH SKIPPED: NO TOKEN'

      );


      this.requestsSubject.next(

        []

      );


      return;

    }


    this.getPrintRequests()

      .subscribe({


        next: (

          response:
            PrintRequestsResponse

        ) => {

          if (refreshStartedAfterRealtimeChange !== this.latestRealtimeChange) {
            return;
          }


          console.log(

            'LIVE PRINT REQUESTS:',

            response.requests

          );


          this.setRequests(

            response.requests || []

          );

        },


        error: (

          error: any

        ) => {


          console.error(

            'REFRESH PRINT REQUEST ERROR:',

            error

          );

        }

      });

  }


  // ==================================================
  // LIVE UPDATES
  // ==================================================

  private startLiveUpdates(): void {

    this.stopLiveUpdates();

    this.connectRealtimeSocket();

    // Socket.IO delivers upload changes immediately. This low-frequency poll
    // is deliberately only a recovery path for captive portals, corporate
    // proxies, or a phone/laptop network that blocks WebSockets.
    this.liveUpdates = timer(0, 30_000)
      .pipe(
        switchMap(() => {
          const refreshStartedAfterRealtimeChange = this.latestRealtimeChange;
          return this.getPrintRequests().pipe(
            map((response) => ({ response, refreshStartedAfterRealtimeChange })),
            catchError(() => of(null))
          );
        })
      )
      .subscribe((snapshot) => {
        if (snapshot?.response?.success && snapshot.refreshStartedAfterRealtimeChange === this.latestRealtimeChange) {
          this.setRequests(snapshot.response.requests || []);
        }
      });

  }


  private stopLiveUpdates(): void {

    this.liveUpdates?.unsubscribe();
    this.liveUpdates = undefined;
    this.realtimeSocket?.disconnect();
    this.realtimeSocket = undefined;

  }


  // ==================================================
  // SOCKET.IO REAL-TIME UPDATES
  // ==================================================

  private connectRealtimeSocket(): void {

    if (typeof window === 'undefined' || !window.io) {
      return;
    }

    const token = this.auth.getToken();

    if (!token) {
      return;
    }

    const api = new URL(API_BASE_URL, window.location.origin);

    this.realtimeSocket = window.io(api.origin, {
      path: '/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 10_000,
      timeout: 10_000,
    });

    // Fetch once the authenticated room is joined. This closes the small race
    // where a job lands after the initial HTTP snapshot but before Socket.IO
    // finishes connecting.
    this.realtimeSocket.on('connect', () => this.refreshRequests());
    this.realtimeSocket.on('socket:ready', () => this.refreshRequests());
    this.realtimeSocket.on('upload:new', (upload) => this.upsertLiveRequest(upload));
    this.realtimeSocket.on('upload:updated', (upload) => this.upsertLiveRequest(upload));
    this.realtimeSocket.on('upload:completed', (upload) => this.upsertLiveRequest(upload));
    this.realtimeSocket.on('queue:updated', (event) => this.upsertLiveRequest(event?.upload));
    this.realtimeSocket.on('upload:deleted', (event) => this.removeLiveRequest(event?.uploadId));
  }


  private upsertLiveRequest(upload: any): void {

    if (!upload) {
      return;
    }

    const normalized = this.normalizeRequest(upload);
    const activeCenterId = this.auth.activeCenterId;

    if (!activeCenterId || normalized.centerId !== activeCenterId) {
      return;
    }

    this.latestRealtimeChange += 1;

    const current = this.requestsSubject.value;
    const index = current.findIndex((request) => request.id === normalized.id);
    const next = [...current];

    if (index >= 0) {
      next[index] = normalized;
    } else {
      next.unshift(normalized);
    }

    this.requestsSubject.next(next);
  }


  private removeLiveRequest(uploadId: unknown): void {

    const id = String(uploadId || '');

    if (!id) {
      return;
    }

    this.latestRealtimeChange += 1;

    this.requestsSubject.next(
      this.requestsSubject.value.filter((request) => request.id !== id)
    );
  }


  // ==================================================
  // GET ALL LIVE PRINT REQUESTS
  // ==================================================

  getPrintRequests():

    Observable<PrintRequestsResponse> {


    return this.http

      .get<PrintRequestsResponse>(

        this.apiUrl

      );

  }


  // ==================================================
  // GET SINGLE PRINT REQUEST
  // ==================================================

  getPrintRequestById(

    requestId: string

  ): Observable<PrintRequestResponse> {


    return this.http

      .get<PrintRequestResponse>(

        `${this.apiUrl}/${requestId}`

      );

  }


  // ==================================================
  // GET NORMALIZED SINGLE PRINT REQUEST
  // ==================================================

  getNormalizedPrintRequestById(

    requestId: string

  ): Observable<PrintRequest> {


    return this.getPrintRequestById(

      requestId

    ).pipe(

      map(

        (
          response:
            PrintRequestResponse
        ) =>

          this.normalizeRequest(

            response.request

          )

      )

    );

  }


  // ==================================================
  // UPDATE PRINT REQUEST STATUS
  // ==================================================

  updatePrintRequestStatus(

    requestId: string,

    status:
      | 'new'
      | 'pending'
      | 'printing'
      | 'completed'

  ): Observable<PrintRequestResponse> {


    return this.http

      .patch<PrintRequestResponse>(

        `${this.apiUrl}/${requestId}/status`,

        {
          status
        }

      );

  }


  // ==================================================
  // GET DOCUMENT URL
  // ==================================================

  getDocumentUrl(

    requestId: string

  ): string {


    return (

      `${this.apiUrl}/${requestId}/document`

    );

  }


  // ==================================================
  // GET SECURE DOCUMENT
  // ==================================================

  getDocument(
    requestId: string
  ): Observable<Blob> {

    return this.http.get(
      this.getDocumentUrl(requestId),
      { responseType: 'blob' }
    );

  }


  // ==================================================
  // DELETE PRINT REQUEST
  // ==================================================

  deletePrintRequest(
    requestId: string
  ): Observable<{ success: boolean; message: string }> {

    return this.http.delete<{ success: boolean; message: string }>(
      `${this.apiUrl}/${requestId}`
    );

  }


  deletePrintRequests(
    requestIds: string[]
  ): Observable<unknown> {

    return forkJoin(
      requestIds.map((requestId) => this.deletePrintRequest(requestId))
    );

  }


  // ==================================================
  // FOR CENTER
  // ==================================================

  forCenter(

    centerId: string

  ): Observable<PrintRequest[]> {


    return this.requests$

      .pipe(

        map(

          (
            requests:
              PrintRequest[]
          ) =>

            requests.filter(

              (
                request:
                  PrintRequest
              ) =>

                request.centerId ===

                centerId

            )

        )

      );

  }


  // ==================================================
  // LIST FOR CENTER
  // ==================================================

  listForCenter(

    centerId: string

  ): PrintRequest[] {


    return this.requestsSubject

      .value

      .filter(

        (
          request:
            PrintRequest
        ) =>

          request.centerId ===

          centerId

      );

  }


  // ==================================================
  // LEGACY CREATE
  // ==================================================

  async create(

    centerId: string,

    data: any

  ): Promise<PrintRequest | null> {


    console.warn(

      'Legacy create() called:',

      centerId,

      data

    );


    return null;

  }


  // ==================================================
  // ACCEPT REQUEST
  // ==================================================

  accept(

    requestId: string

  ): PrintRequest | null {


    const request =

      this.findLocalRequest(

        requestId

      );


    if (!request) {

      return null;

    }


    const updatedRequest:

      PrintRequest = {

        ...request,

        status:
          'pending',

        acceptedAt:
          new Date().toISOString()

      };


    this.replaceLocalRequest(

      updatedRequest

    );


    this.updateStatusInBackground(

      requestId,

      'pending'

    );


    return updatedRequest;

  }


  // ==================================================
  // MARK PRINTING
  // ==================================================

  markPrinting(

    requestId: string

  ): PrintRequest | null {


    const request =

      this.findLocalRequest(

        requestId

      );


    if (!request) {

      return null;

    }


    const updatedRequest:

      PrintRequest = {

        ...request,

        status:
          'printing'

      };


    this.replaceLocalRequest(

      updatedRequest

    );


    this.updateStatusInBackground(

      requestId,

      'printing'

    );


    return updatedRequest;

  }


  // ==================================================
  // RETURN TO PENDING
  // ==================================================

  returnToPending(

    requestId: string

  ): void {


    const request =

      this.findLocalRequest(

        requestId

      );


    if (request) {


      this.replaceLocalRequest({

        ...request,

        status:
          'pending'

      });

    }


    this.updateStatusInBackground(

      requestId,

      'pending'

    );

  }


  // ==================================================
  // COMPLETE REQUEST
  // ==================================================

  complete(

    requestId: string

  ): void {


    const request =

      this.findLocalRequest(

        requestId

      );


    if (request) {


      this.replaceLocalRequest({

        ...request,

        status:
          'completed',

        completedAt:
          new Date().toISOString()

      });

    }


    this.updateStatusInBackground(

      requestId,

      'completed'

    );

  }


  // ==================================================
  // UPDATE STATUS IN BACKGROUND
  // ==================================================

  private updateStatusInBackground(

    requestId: string,

    status:
      | 'new'
      | 'pending'
      | 'printing'
      | 'completed'

  ): void {


    this.updatePrintRequestStatus(

      requestId,

      status

    )

      .subscribe({


        next: (

          response:
            PrintRequestResponse

        ) => {


          console.log(

            'REQUEST STATUS UPDATED:',

            requestId,

            status

          );


          const updatedRequest =

            this.normalizeRequest(

              response.request

            );


          this.replaceLocalRequest(

            updatedRequest

          );

        },


        error: (

          error: any

        ) => {


          console.error(

            'STATUS UPDATE ERROR:',

            error

          );


          this.refreshRequests();

        }

      });

  }


  // ==================================================
  // REPLACE LOCAL REQUEST
  // ==================================================

  private replaceLocalRequest(

    updatedRequest: PrintRequest

  ): void {


    const updatedRequestId =

      this.getRequestId(

        updatedRequest

      );


    const requests =

      this.requestsSubject

        .value

        .map(

          (
            request:
              PrintRequest
          ) =>

            this.getRequestId(

              request

            ) === updatedRequestId

              ? updatedRequest

              : request

        );


    this.requestsSubject.next(

      requests

    );

  }


  // ==================================================
  // GET SAFE REQUEST ID
  // ==================================================

  private getRequestId(

    request: PrintRequest

  ): string {


    const value =

      request._id ||

      request.id ||

      request.requestId ||

      '';


    return String(

      value

    );

  }


  // ==================================================
  // FIND LOCAL REQUEST
  // ==================================================

  private findLocalRequest(

    requestId: string

  ): PrintRequest | null {


    return (

      this.requestsSubject

        .value

        .find(

          (
            request:
              PrintRequest
          ) =>

            this.getRequestId(

              request

            ) === requestId

        ) ||

      null

    );

  }


  // ==================================================
  // CLEANUP EXPIRED
  // ==================================================

  cleanupExpired(

    refresh: boolean = true

  ): number {


    const now =

      Date.now();


    const currentRequests =

      this.requestsSubject.value;


    const activeRequests =

      currentRequests.filter(

        (
          request:
            PrintRequest
        ) => {


          if (

            !request.deleteAt

          ) {

            return true;

          }


          const deleteTime =

            new Date(

              request.deleteAt

            ).getTime();


          return (

            deleteTime > now

          );

        }

      );


    const removed =

      currentRequests.length -

      activeRequests.length;


    if (

      removed > 0

    ) {


      this.requestsSubject.next(

        activeRequests

      );

    }


    if (refresh) {

      this.refreshRequests();

    }


    return removed;

  }


  // ==================================================
  // REMOVE PENDING FOR CENTER
  // ==================================================

  removePendingForCenter(

    centerId: string

  ): void {


    const requests =

      this.requestsSubject

        .value

        .filter(

          (
            request:
              PrintRequest
          ) =>

            !(

              request.centerId ===
              centerId &&

              (

                request.status ===
                'pending' ||

                request.status ===
                'printing'

              )

            )

        );


    this.requestsSubject.next(

      requests

    );

  }


  // ==================================================
  // REMOVE COMPLETED FOR CENTER
  // ==================================================

  removeCompletedForCenter(

    centerId: string

  ): void {


    const requests =

      this.requestsSubject

        .value

        .filter(

          (
            request:
              PrintRequest
          ) =>

            !(

              request.centerId ===
              centerId &&

              request.status ===
                'completed'

            )

        );


    this.requestsSubject.next(

      requests

    );

  }

}
