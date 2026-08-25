import {
  Injectable
} from '@angular/core';

import {
  BehaviorSubject
} from 'rxjs';


// ================= PRINT CENTER =================

export interface PrintCenter {

  _id: string;

  id: string;

  fullName: string;

  ownerName: string;

  username: string;

  mobile: string;

  email: string;

  printCenterName: string;

  centerName: string;

  address: string;

  centerCode: string;

  uploadUrl: string;

  qrCode: string;

  qrCodeValue: string;

  active: boolean;

  // BUG 1 FIX: password field removed from interface.
  // Storing raw password string in localStorage is a security risk.
  // The backend never sends it; this field was unused dead weight.

  createdAt: string;

  updatedAt: string;

}


// ================= AUTH SERVICE =================

@Injectable({
  providedIn: 'root'
})
export class AuthService {


  // ================= ACTIVE CENTER STATE =================

  private readonly activeCenterSubject =

    new BehaviorSubject<PrintCenter | null>(

      this.loadCurrentCenter()

    );


  readonly activeCenter$ =

    this.activeCenterSubject
      .asObservable();


  // ================= CONSTRUCTOR =================

  constructor() {}


  // ================= CHECK AUTHENTICATION =================

  isAuthenticated(): boolean {

    const token =

      localStorage.getItem(
        'token'
      );


    return !!token;

  }


  // ================= GET TOKEN =================

  getToken(): string | null {

    return localStorage.getItem(

      'token'

    );

  }


  // ================= CURRENT CENTER =================

  get currentCenter():
    PrintCenter | null {

    return (

      this.activeCenterSubject
        .value

    );

  }


  // ================= ACTIVE CENTER ID =================

  get activeCenterId(): string {

    return (

      this.currentCenter?.id ||

      ''

    );

  }


  // ================= GET CURRENT USER =================

  getCurrentUser():
    PrintCenter | null {

    return this.currentCenter;

  }


  // ================= LOAD CURRENT CENTER =================

  private loadCurrentCenter():
    PrintCenter | null {

    const userData =

      localStorage.getItem(
        'currentUser'
      );


    if (!userData) {

      return null;

    }


    try {

      const user =

        JSON.parse(
          userData
        );


      return this.normalizeCenter(

        user

      );

    } catch (error) {

      console.error(

        'Invalid current user data:',

        error

      );


      return null;

    }

  }


  // ================= NORMALIZE CENTER =================

  private normalizeCenter(
    user: any
  ): PrintCenter {


    const centerId =

      String(

        user?._id ||

        user?.id ||

        ''

      );


    const centerName =

      String(

        user?.centerName ||

        user?.printCenterName ||

        'Scan2Print Center'

      );


    const uploadUrl =

      String(

        user?.uploadUrl ||

        (
          user?.centerCode

            ? `${window.location.origin}/s/${user.centerCode}`

            : ''

        )

      );


    return {

      _id:
        centerId,

      id:
        centerId,

      fullName:

        String(

          user?.fullName ||

          ''

        ),

      ownerName:

        String(

          user?.ownerName ||

          user?.fullName ||

          ''

        ),

      username:

        String(

          user?.username ||

          ''

        ),

      mobile:

        String(

          user?.mobile ||

          ''

        ),

      email:

        String(

          user?.email ||

          ''

        ),

      printCenterName:
        centerName,

      centerName:
        centerName,

      address:

        String(

          user?.address ||

          ''

        ),

      centerCode:

        String(

          user?.centerCode ||

          ''

        ),

      uploadUrl:
        uploadUrl,

      qrCode:

        String(

          user?.qrCode ||

          ''

        ),

      qrCodeValue:

        String(

          user?.qrCodeValue ||

          uploadUrl

        ),

      active:

        user?.active !== false,

      // BUG 1 FIX: password intentionally NOT stored here.
      // The backend does not send the hash, and storing any
      // password-related value on the client is a security mistake.

      createdAt:

        String(

          user?.createdAt ||

          new Date().toISOString()

        ),

      updatedAt:

        String(

          user?.updatedAt ||

          user?.createdAt ||

          new Date().toISOString()

        )

    };

  }


  // ================= FIND CENTER =================

  findCenter(
    centerId: string
  ): PrintCenter | null {

    const center =

      this.currentCenter;


    if (!center) {

      return null;

    }


    const matches =

      center.id === centerId ||

      center._id === centerId ||

      center.centerCode === centerId;


    return matches

      ? center

      : null;

  }


  // ================= GET UPLOAD URL =================

  getUploadUrl(
    centerId: string
  ): string {

    const center =

      this.findCenter(
        centerId
      );


    if (
      center?.uploadUrl
    ) {

      return center.uploadUrl;

    }


    return (

      `${window.location.origin}/s/${centerId}`

    );

  }


  // ================= UPDATE CENTER =================

  updateCenter(

    centerId: string,

    updates:
      Partial<PrintCenter>

  ): PrintCenter | null {

    const center =

      this.findCenter(
        centerId
      );


    if (!center) {

      return null;

    }


    const updatedCenter:

      PrintCenter = {

        ...center,

        ...updates,

        _id:
          center._id,

        id:
          center.id

      };


    localStorage.setItem(

      'currentUser',

      JSON.stringify(
        updatedCenter
      )

    );


    this.activeCenterSubject.next(

      updatedCenter

    );


    return updatedCenter;

  }


  // ================= SET CURRENT USER =================

  setCurrentUser(
    user: any
  ): void {

    const center =

      this.normalizeCenter(
        user
      );


    localStorage.setItem(

      'currentUser',

      JSON.stringify(
        center
      )

    );


    this.activeCenterSubject.next(

      center

    );

  }


  // ================= SET AUTH DATA =================

  setAuthData(

    token: string,

    user: any

  ): void {

    localStorage.setItem(

      'token',

      token

    );


    this.setCurrentUser(

      user

    );

  }


  // ================= LOGOUT =================

  logout(): void {

    localStorage.removeItem(

      'token'

    );


    localStorage.removeItem(

      'currentUser'

    );


    this.activeCenterSubject.next(

      null

    );

  }

}
