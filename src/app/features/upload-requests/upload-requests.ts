import {
  CommonModule
} from '@angular/common';

import {
  Component,
  OnDestroy,
  OnInit
} from '@angular/core';

import {
  Subscription
} from 'rxjs';

import {
  AuthService
} from '../../core/services/auth.service';

import {
  PrintRequestService
} from '../../core/services/print-request.service';

import {
  PrintRequest
} from '../../core/models/print-request.model';


// ================= COMPONENT =================

@Component({

  selector:
    'app-upload-requests',

  standalone:
    true,

  imports: [
    CommonModule
  ],

  templateUrl:
    './upload-requests.html',

  styleUrl:
    './upload-requests.css'

})
export class UploadRequests
  implements OnInit, OnDestroy {


  // ================= PAGE DATA =================

  userName: string = '';

  requests: PrintRequest[] = [];

  filteredRequests: PrintRequest[] = [];


  // ================= PAGE STATE =================

  loading: boolean = true;

  refreshing: boolean = false;

  processingRequestId:
    string | null = null;


  // ================= SEARCH =================

  searchTerm: string = '';


  // ================= MESSAGES =================

  successMessage: string = '';

  errorMessage: string = '';


  // ================= CENTER =================

  centerId: string = '';


  // ================= SUBSCRIPTIONS =================

  private readonly subscription =

    new Subscription();


  // ================= CONSTRUCTOR =================

  constructor(

    private auth:
      AuthService,

    private printRequestService:
      PrintRequestService

  ) {}


  // ================= ON INIT =================

  ngOnInit(): void {

    const center =

      this.auth.currentCenter;


    if (!center) {

      this.loading = false;

      this.errorMessage =
        'Print center information not found';

      return;

    }


    this.centerId =
      center.id;


    this.userName =
      center.centerName;


    this.subscribeToRequests();


    this.printRequestService
      .refreshRequests();

  }


  // ================= SUBSCRIBE TO REQUESTS =================

  private subscribeToRequests(): void {

    const requestSubscription =

      this.printRequestService
        .forCenter(
          this.centerId
        )
        .subscribe({

          next: (
            requests:
              PrintRequest[]
          ) => {

            this.requests =

              requests.filter(

                (
                  request:
                    PrintRequest
                ) =>

                  request.status ===
                  'new'

              );


            this.applySearch();


            this.loading = false;

            this.refreshing = false;

          },


          error: (
            error: unknown
          ) => {

            console.error(

              'Upload request subscription error:',

              error

            );


            this.loading = false;

            this.refreshing = false;

            this.errorMessage =

              'Unable to load upload requests';

          }

        });


    this.subscription.add(

      requestSubscription

    );

  }


  // ================= LOAD UPLOAD REQUESTS =================

  loadUploadRequests(): void {

    this.refreshRequests();

  }


  // ================= REFRESH REQUESTS =================

  refreshRequests(): void {

    this.refreshing = true;

    this.errorMessage = '';


    this.printRequestService
      .refreshRequests();


    window.setTimeout(
      () => {

        this.refreshing = false;

      },
      1000
    );

  }


  // ================= SEARCH =================

  onSearch(
    event: Event
  ): void {

    const input =

      event.target as HTMLInputElement;


    this.searchTerm =

      input.value;


    this.applySearch();

  }


  // ================= APPLY SEARCH =================

  private applySearch(): void {

    const term =

      this.searchTerm
        .trim()
        .toLowerCase();


    if (!term) {

      this.filteredRequests =

        [...this.requests];

      return;

    }


    this.filteredRequests =

      this.requests.filter(

        (
          request:
            PrintRequest
        ) => {


          const fileName =

            this.getFileName(
              request
            )
              .toLowerCase();


          const customerName =

            request.customerName
              .toLowerCase();


          const requestId =

            request.requestId
              .toLowerCase();


          return (

            fileName.includes(
              term
            ) ||

            customerName.includes(
              term
            ) ||

            requestId.includes(
              term
            )

          );

        }

      );

  }


  // ================= VIEW DOCUMENT =================

  viewDocument(
    request: PrintRequest
  ): void {

    const requestId =

      this.getRequestId(
        request
      );


    if (!requestId) {

      this.errorMessage =

        'Invalid print request';

      return;

    }


    const documentUrl =

      this.printRequestService
        .getDocumentUrl(
          requestId
        );


    window.open(

      documentUrl,

      '_blank'

    );

  }


  // ================= ACCEPT REQUEST =================

  acceptRequest(
    request: PrintRequest
  ): void {

    const requestId =

      this.getRequestId(
        request
      );


    if (!requestId) {

      this.errorMessage =

        'Invalid print request';

      return;

    }


    this.processingRequestId =

      requestId;


    this.successMessage = '';

    this.errorMessage = '';


    this.printRequestService
      .updatePrintRequestStatus(

        requestId,

        'pending'

      )
      .subscribe({

        next: () => {

          this.processingRequestId =

            null;


          this.successMessage =

            'Print request accepted successfully';


          this.printRequestService
            .refreshRequests();

        },


        error: (
          error: any
        ) => {

          console.error(

            'Accept request error:',

            error

          );


          this.processingRequestId =

            null;


          this.errorMessage =

            error?.error?.message ||

            'Unable to accept print request';

        }

      });

  }


  // ================= IS PROCESSING =================

  isProcessing(
    request: PrintRequest
  ): boolean {

    return (

      this.processingRequestId ===

      this.getRequestId(
        request
      )

    );

  }


  // ================= GET REQUEST ID =================

  private getRequestId(
    request: PrintRequest
  ): string {

    return String(

      request._id ||

      request.id ||

      request.requestId ||

      ''

    );

  }


  // ================= GET FILE NAME =================

  getFileName(
    request: PrintRequest
  ): string {

    return (

      request.originalFileName ||

      request.fileName ||

      'Document'

    );

  }


  // ================= GET FILE SIZE =================

  getFileSize(
    request: PrintRequest
  ): string {

    return this.formatFileSize(

      request.fileSize

    );

  }


  // ================= FORMAT FILE SIZE =================

  formatFileSize(
    size: number
  ): string {

    if (!size) {

      return '0 KB';

    }


    if (
      size < 1024
    ) {

      return `${size} B`;

    }


    if (
      size < 1024 * 1024
    ) {

      return (

        `${(
          size / 1024
        ).toFixed(1)} KB`

      );

    }


    return (

      `${(
        size /
        (
          1024 * 1024
        )
      ).toFixed(1)} MB`

    );

  }


  // ================= GET COLOR MODE =================

  getColorMode(
    request: PrintRequest
  ): string {

    if (
      request.colorMode ===
      'color'
    ) {

      return 'Color';

    }


    return 'Black & White';

  }


  // ================= GET PRINT SIDE =================

  getPrintSide(
    request: PrintRequest
  ): string {

    if (
      request.printSide ===
      'double'
    ) {

      return 'Double Side';

    }


    return 'Single Side';

  }


  // ================= GET REQUEST TIME =================

  getRequestTime(
    request: PrintRequest
  ): string {

    return this.formatDate(

      request.createdAt

    );

  }


  // ================= FORMAT DATE =================

  formatDate(
    value: string
  ): string {

    if (!value) {

      return '-';

    }


    const date =

      new Date(
        value
      );


    if (
      Number.isNaN(
        date.getTime()
      )
    ) {

      return '-';

    }


    return date.toLocaleString();

  }


  // ================= TRACK REQUEST =================

  trackRequest(

    index: number,

    request: PrintRequest

  ): string {

    return this.getRequestId(

      request

    ) || String(index);

  }


  // ================= CLEAR SUCCESS =================

  clearSuccessMessage(): void {

    this.successMessage = '';

  }


  // ================= CLEAR ERROR =================

  clearErrorMessage(): void {

    this.errorMessage = '';

  }


  // ================= DESTROY =================

  ngOnDestroy(): void {

    this.subscription.unsubscribe();

  }

}