import { CommonModule } from '@angular/common';

import { ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

import { Router } from '@angular/router';

import { Subscription } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';

import { NotificationService } from '../../core/services/notification.service';

import { PrintRequestService } from '../../core/services/print-request.service';

import { QrCodeService } from '../../core/services/qr-code.service';

import { SettingsService } from '../../core/services/settings.service';
import { apiUrl } from '../../core/config/api.config';


// ==================================================
// QR CODE COMPONENT
// ==================================================

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-qr-code',

  standalone: true,

  imports: [
    CommonModule,
    FormsModule
  ],

  templateUrl: './qr-code.html',

  styleUrl: './qr-code.css'
})
export class QrCode implements OnInit, OnDestroy {


  // ==================================================
  // SIDEBAR
  // ==================================================

  sidebarOpen: boolean = true;


  // ==================================================
  // PRINT CENTER
  // ==================================================

  centerId: string = '';

  shopName: string = 'Print Center';


  // ==================================================
  // QR CODE
  // ==================================================

  qrCodeLink: string = '';

  qrCodeImage: string = '';

  qrId: string = '';

  qrActive: boolean = true;

  qrRegenerating: boolean = false;

  mobileLinkWarning: boolean = false;


  // ==================================================
  // SETTINGS
  // ==================================================

  allowMultipleUploads: boolean = true;

  autoDeleteTime: string = '5 Minutes';


  // ==================================================
  // QR USAGE
  // ==================================================

  totalScans: number = 0;

  totalUploads: number = 0;

  totalCompleted: number = 0;

  conversionRate: number = 0;


  // ==================================================
  // SEARCH
  // ==================================================

  searchText: string = '';


  // ==================================================
  // SUBSCRIPTION
  // ==================================================

  private readonly subscription: Subscription =
    new Subscription();

  private serverScanCount = 0;

  // ==================================================
  // CONSTRUCTOR
  // ==================================================

  constructor(
    private readonly router: Router,

    private readonly auth: AuthService,

    private readonly qr: QrCodeService,

    private readonly requests: PrintRequestService,

    private readonly settings: SettingsService,

    private readonly notifications: NotificationService,

    private readonly http: HttpClient
  ) {}


  // ==================================================
  // ON INIT
  // ==================================================

  ngOnInit(): void {

    const center = this.auth.currentCenter;


    if (!center) {

      console.error(
        'QR CODE ERROR: CURRENT CENTER NOT FOUND'
      );

      this.notifications.error(
        'Print center information is unavailable.'
      );

      return;

    }


    // ==================================================
    // SAFE CENTER ID
    // ==================================================

    const centerId: string = String(
      center.id || ''
    );


    if (!centerId) {

      console.error(
        'QR CODE ERROR: CENTER ID IS EMPTY',
        center
      );

      this.notifications.error(
        'Print center ID is unavailable.'
      );

      return;

    }


    this.centerId = centerId;


    // ==================================================
    // CENTER NAME
    // ==================================================

    this.shopName = String(
      center.centerName ||
      'Scan2Print Center'
    );


    // ==================================================
    // QR STATUS
    // ==================================================

    this.qrActive =
      center.active ?? true;


    // ==================================================
    // SETTINGS
    // ==================================================

    const centerSettings =
      this.settings.getForCenter(
        this.centerId
      );


    this.autoDeleteTime =
      centerSettings.autoDeleteTime;


    this.allowMultipleUploads =
      centerSettings.allowMultipleUploads;


    // ==================================================
    // GENERATE QR
    // ==================================================

    this.loadCurrentQr();


    // ==================================================
    // LIVE REQUEST STATS
    // ==================================================

    this.subscription.add(

      this.requests
        .forCenter(
          this.centerId
        )
        .subscribe(
          (requests) => {

            this.loadUsageStats(
              requests
            );

          }
        )

    );

  }


  // ==================================================
  // ON DESTROY
  // ==================================================

  ngOnDestroy(): void {

    this.subscription.unsubscribe();

  }


  // ==================================================
  // TOGGLE SIDEBAR
  // ==================================================

  toggleSidebar(): void {

    this.sidebarOpen =
      !this.sidebarOpen;

  }


  // ==================================================
  // LOAD LIVE QR RECORD
  // ==================================================

  private loadCurrentQr(): void {

    this.http.get<any>(apiUrl('qr')).subscribe({
      next: (response) => {
        const qr = response?.qr;
        if (!response?.success || !qr) {
          this.createMissingPermanentQr();
          return;
        }

        this.applyQr(qr);
      },
      error: () => this.createMissingPermanentQr(),
    });

  }


  /**
   * QR uploads are capability-protected.  A browser-generated fallback would
   * omit the signed credential and leave the customer with a code that cannot
   * upload, so always obtain the durable record from the API instead.
   */
  private createMissingPermanentQr(): void {

    this.http.post<any>(apiUrl('qr/regenerate'), {}).subscribe({
      next: (response) => {
        if (response?.success && response?.qr) {
          this.applyQr(response.qr);
          return;
        }

        this.notifications.error(
          'Your permanent QR code is not available yet. Please try again.'
        );
      },
      error: (error) => {
        this.notifications.error(
          error?.error?.message ||
          'Unable to load your permanent QR code. Please try again.'
        );
      },
    });

  }


  private applyQr(qr: any): void {
    this.qrId = String(qr?.id || '');
    this.qrCodeLink = String(qr?.url || this.qrCodeLink);
    this.qrCodeImage = String(qr?.image || '');
    this.qrActive = qr?.active !== false;
    this.serverScanCount = Number(qr?.scanCount || 0);
    this.totalScans = this.serverScanCount;
    this.mobileLinkWarning = this.isLocalhostLink(this.qrCodeLink);
  }


  private isLocalhostLink(value: string): boolean {
    try {
      const host = new URL(value).hostname;
      return host === 'localhost' || host === '127.0.0.1' || host === '::1';
    } catch {
      return false;
    }
  }


  regenerateForMobile(): void {
    if (this.qrRegenerating) return;
    this.qrRegenerating = true;
    this.http.post<any>(apiUrl('qr/regenerate'), {}).subscribe({
      next: (response) => {
        this.qrRegenerating = false;
        if (!response?.success || !response?.qr) {
          this.mobileLinkWarning = true;
          return;
        }
        this.applyQr(response.qr);
        if (this.mobileLinkWarning) {
          this.notifications.error('This permanent QR points to localhost and cannot be changed. Configure a public HTTPS URL before registering a new print center.');
          return;
        }
        this.notifications.success('Permanent QR code confirmed. The printed link has not changed.');
      },
      error: (error) => {
        this.qrRegenerating = false;
        this.mobileLinkWarning = this.isLocalhostLink(this.qrCodeLink);
        this.notifications.error(error?.error?.message || 'Unable to regenerate the QR code.');
      }
    });
  }


  // ==================================================
  // LOAD USAGE STATS
  // ==================================================

  loadUsageStats(
    requests: { status: string }[]
  ): void {

    this.totalUploads =

      requests.filter(
        (request) =>
          request.status !== 'deleted'
      ).length;


    this.totalCompleted =

      requests.filter(
        (request) =>
          request.status === 'completed'
      ).length;


    this.totalScans = Math.max(
      this.serverScanCount,
      this.qr.scansFor(this.centerId)
    );


    this.conversionRate =

      this.totalScans > 0

        ? Math.round(
            (
              this.totalUploads /
              this.totalScans
            ) * 100
          )

        : 0;

  }


  // ==================================================
  // TOGGLE QR STATUS
  // ==================================================

  toggleQrStatus(): void {

    if (this.qrId) {
      this.http.patch<any>(apiUrl(`qr/${this.qrId}`), { active: !this.qrActive }).subscribe({
        next: (response) => {
          this.qrActive = response?.qr?.active !== false;
          this.notifications.success(`QR uploads ${this.qrActive ? 'activated' : 'paused'}.`);
        },
        error: (error) => this.notifications.error(error?.error?.message || 'Unable to update QR upload status.'),
      });
      return;
    }

    const updated =

      this.auth.updateCenter(
        this.centerId,
        {
          active: !this.qrActive
        }
      );


    if (!updated) {

      this.notifications.error(
        'Unable to update QR upload status.'
      );

      return;

    }


    this.qrActive =
      updated.active ?? true;


    this.notifications.success(

      `QR uploads ${
        this.qrActive
          ? 'activated'
          : 'paused'
      }.`

    );

  }


  // ==================================================
  // TOGGLE MULTIPLE UPLOADS
  // ==================================================

  toggleMultipleUploads(): void {

    this.allowMultipleUploads =
      !this.allowMultipleUploads;


    const current =

      this.settings.getForCenter(
        this.centerId
      );


    this.settings.save(
      this.centerId,
      {
        ...current,

        allowMultipleUploads:
          this.allowMultipleUploads
      }
    );


    this.notifications.success(

      `Multiple customer uploads ${
        this.allowMultipleUploads
          ? 'enabled'
          : 'disabled'
      }.`

    );

  }


  // ==================================================
  // SAVE AUTO DELETE
  // ==================================================

  saveAutoDelete(): void {

    const current =

      this.settings.getForCenter(
        this.centerId
      );


    this.settings.save(
      this.centerId,
      {
        ...current,

        autoDeleteTime:
          this.autoDeleteTime
      }
    );


    this.notifications.success(
      'Auto-delete preference saved.'
    );

  }


  // ==================================================
  // COPY CUSTOMER LINK
  // ==================================================

  async copyLink(): Promise<void> {

    if (!this.qrCodeLink) {

      this.notifications.error(
        'Customer upload link is unavailable.'
      );

      return;

    }


    try {

      if (
        navigator.clipboard?.writeText
      ) {

        await navigator.clipboard.writeText(
          this.qrCodeLink
        );

      } else {

        const input =

          document.createElement(
            'textarea'
          );


        input.value =
          this.qrCodeLink;


        document.body.appendChild(
          input
        );


        input.select();


        document.execCommand(
          'copy'
        );


        input.remove();

      }


      this.notifications.success(
        'QR link copied to clipboard.'
      );

    } catch (error: unknown) {

      console.error(
        'COPY QR LINK ERROR:',
        error
      );


      this.notifications.error(
        'Could not copy the QR link.'
      );

    }

  }


  // ==================================================
  // DOWNLOAD QR CODE
  // ==================================================

  downloadQRCode(): void {

    if (!this.qrCodeImage) {

      this.notifications.error(
        'QR code is not ready yet.'
      );

      return;

    }


    const link =

      document.createElement(
        'a'
      );


    link.href =
      this.qrCodeImage;


    link.download =

      `Scan2Print-${this.centerId}-QR.png`;


    link.click();

  }


  // ==================================================
  // SHARE QR CODE
  // ==================================================

  async shareQRCode(): Promise<void> {

    if (!this.qrCodeLink) {

      this.notifications.error(
        'Customer upload link is unavailable.'
      );

      return;

    }


    if (navigator.share) {

      try {

        await navigator.share({

          title:
            'Scan2Print upload link',

          text:
            `Upload documents to ${this.shopName}`,

          url:
            this.qrCodeLink

        });


        return;

      } catch {

        return;

      }

    }


    await this.copyLink();


    this.notifications.info(

      'Sharing is not available here, so the link was copied instead.'

    );

  }


  // ==================================================
  // SEARCH UPLOADS
  // ==================================================

  searchUploads(): void {

    this.router.navigate(
      ['/upload-requests'],
      {
        queryParams: {

          search:

            this.searchText.trim() ||
            null

        }
      }
    );

  }


  // ==================================================
  // SHOW NOTIFICATIONS
  // ==================================================

  showNotifications(): void {

    this.notifications.info(

      'Notifications appear as requests move through the queue.'

    );

  }


  // ==================================================
  // LOGOUT
  // ==================================================

  logout(): void {

    this.auth.logout();


    this.router.navigate(
      ['/login']
    );

  }

}
