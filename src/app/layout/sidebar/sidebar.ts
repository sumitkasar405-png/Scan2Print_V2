import { CommonModule } from '@angular/common';

import { ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output
} from '@angular/core';

import {
  Router,
  RouterLink,
  RouterLinkActive
} from '@angular/router';

import { Subscription } from 'rxjs';

import {
  AuthService
} from '../../core/services/auth.service';

import {
  PrintRequestService
} from '../../core/services/print-request.service';

import {
  NotificationService
} from '../../core/services/notification.service';


@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-sidebar',

  standalone: true,

  imports: [
    CommonModule,
    RouterLink,
    RouterLinkActive
  ],

  templateUrl: './sidebar.html',

  styleUrl: './sidebar.css',
})
export class Sidebar
  implements OnInit, OnDestroy {

  @Input()
  open = false;


  @Output()
  closeNavigation =
    new EventEmitter<void>();


  centerName = 'Print Center';

  centerId = '';

  newUploads = 0;

  pendingRequests = 0;


  private readonly subscription =
    new Subscription();


  private activeCenterId:
    string | null = null;


  constructor(

    private readonly auth:
      AuthService,

    private readonly requests:
      PrintRequestService,

    private readonly router:
      Router,

    private readonly notifications:
      NotificationService

  ) {}


  // ================= ON INIT =================

  ngOnInit(): void {

    this.subscription.add(

      this.auth.activeCenter$

        .subscribe((center) => {

          this.centerName =
            center?.centerName ||
            'Print Center';

          this.centerId =
            center?.id ||
            '';

          this.activeCenterId =
            center?.id ||
            null;

          this.updateBadges();

        })

    );


    this.subscription.add(

      this.requests.requests$

        .subscribe(() => {

          this.updateBadges();

        })

    );

  }


  // ================= ON DESTROY =================

  ngOnDestroy(): void {

    this.subscription.unsubscribe();

  }


  // ================= CLOSE SIDEBAR =================

  close(): void {

    this.closeNavigation.emit();

  }


  // ================= LOGOUT =================

  logout(): void {

    this.auth.logout();


    this.close();


    this.notifications.success(
      'Logged out successfully'
    );


    this.router.navigate([
      '/login'
    ]);

  }


  // ================= UPDATE BADGES =================

  private updateBadges(): void {

    if (!this.activeCenterId) {

      this.newUploads = 0;

      this.pendingRequests = 0;

      return;

    }


    const centerRequests =

      this.requests.listForCenter(

        this.activeCenterId

      );


    this.newUploads =

      centerRequests.filter(

        (request) =>

          request.status === 'new'

      ).length;


    this.pendingRequests =

      centerRequests.filter(

        (request) =>

          request.status === 'pending'

      ).length;

  }

}