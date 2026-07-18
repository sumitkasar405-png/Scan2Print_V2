import { CommonModule } from '@angular/common';

import {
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


interface CurrentUser {

  id: string;

  fullName: string;

  username: string;

  email: string;

  mobile: string;

  printCenterName: string;

  address: string;

}


@Component({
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

    this.loadCurrentUser();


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


  // ================= LOAD CURRENT USER =================

  private loadCurrentUser(): void {

    const userData =
      localStorage.getItem(
        'currentUser'
      );


    if (!userData) {

      this.centerName =
        'Print Center';

      this.centerId = '';

      this.activeCenterId =
        null;

      return;

    }


    try {

      const user:
        CurrentUser =
        JSON.parse(userData);


      this.centerName =

        user.printCenterName ||

        'Print Center';


      this.centerId =

        user.id ||

        '';


      this.activeCenterId =

        user.id ||

        null;


      this.updateBadges();

    } catch (error) {

      console.error(
        'Invalid current user data:',
        error
      );


      this.centerName =
        'Print Center';

      this.centerId = '';

      this.activeCenterId =
        null;

    }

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