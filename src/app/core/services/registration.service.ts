import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { apiUrl } from '../config/api.config';
import { Observable } from 'rxjs';

export interface RegistrationInput {
  fullName: string;
  username: string;
  mobile: string;
  email: string;
  centerName: string;
  address: string;
  password: string;
}

export interface RegistrationResponse {
  message: string;
  user: {
    id: string;
    fullName: string;
    email: string;
  };
}

@Injectable({
  providedIn: 'root'
})
export class RegistrationService {

  private readonly apiUrl = apiUrl('auth/register');

  constructor(
    private readonly http: HttpClient
  ) {}

  register(
    input: RegistrationInput
  ): Observable<RegistrationResponse> {

    return this.http.post<RegistrationResponse>(
      this.apiUrl,
      input
    );
  }
}
