import { ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit
} from '@angular/core';

import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterOutlet
} from '@angular/router';

import {
  Subscription,
  filter
} from 'rxjs';

import { Sidebar } from '../sidebar/sidebar';
import { TopHeader } from '../top-header/top-header';


interface HeaderData {
  title: string;
  subtitle: string;
  searchRoute?: string;
}


@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-dashboard-layout',

  standalone: true,

  imports: [
    RouterOutlet,
    Sidebar,
    TopHeader
  ],

  templateUrl: './dashboard-layout.html',

  styleUrl: './dashboard-layout.css',
})
export class DashboardLayout
  implements OnInit, OnDestroy {

  navigationOpen = false;


  header: HeaderData = {
    title: 'Dashboard',
    subtitle: 'Your print center at a glance'
  };


  private readonly subscription =
    new Subscription();


  constructor(
    private readonly router: Router,
    private readonly route: ActivatedRoute
  ) {}


  // ================= ON INIT =================

  ngOnInit(): void {

    this.updateHeader();


    this.subscription.add(

      this.router.events

        .pipe(

          filter(
            (event): event is NavigationEnd =>
              event instanceof NavigationEnd
          )

        )

        .subscribe(() => {

          this.updateHeader();

        })

    );

  }


  // ================= ON DESTROY =================

  ngOnDestroy(): void {

    this.subscription.unsubscribe();

  }


  // ================= TOGGLE NAVIGATION =================

  toggleNavigation(): void {

    this.navigationOpen =
      !this.navigationOpen;

  }


  // ================= CLOSE NAVIGATION =================

  closeNavigation(): void {

    this.navigationOpen = false;

  }


  // ================= UPDATE HEADER =================

  private updateHeader(): void {

    let current =
      this.route;


    while (current.firstChild) {

      current =
        current.firstChild;

    }


    const routeData =
      current.snapshot.data;


    this.header = {

      title:
        routeData['title'] ??
        'Dashboard',

      subtitle:
        routeData['subtitle'] ??
        'Your print center at a glance',

      searchRoute:
        routeData['searchRoute']

    };

  }

}