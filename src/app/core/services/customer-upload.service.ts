import {
  Injectable
} from '@angular/core';

import {
  HttpClient
} from '@angular/common/http';

import {
  Observable
} from 'rxjs';
import { API_BASE_URL } from '../config/api.config';


// ================= SERVICE =================

@Injectable({

  providedIn:
    'root'

})


export class CustomerUploadService {


  // ================= API URL =================

  private readonly apiUrl = API_BASE_URL;


  // ================= CONSTRUCTOR =================

  constructor(

    private http:
      HttpClient

  ) {}


  // ================= GET PUBLIC PRINT CENTER =================

  getPrintCenter(
    centerCode: string
  ): Observable<any> {

    console.log(
      'GET PRINT CENTER:',
      centerCode
    );


    return this.http.get<any>(

      `${this.apiUrl}/centers/${centerCode}`

    );

  }


  // ================= SEND DOCUMENT =================

  sendDocument(
    formData: FormData
  ): Observable<any> {

    console.log(
      'CUSTOMER UPLOAD SERVICE: SENDING DOCUMENT'
    );


    return this.http.post<any>(

      `${this.apiUrl}/print-requests`,

      formData

    );

  }

}
