import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';

import { CustomerUpload } from './customer-upload';
import { API_BASE_URL } from '../../core/config/api.config';

describe('CustomerUpload', () => {
  let fixture: ComponentFixture<CustomerUpload>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CustomerUpload],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ centerCode: 'PRT-TEST' }),
              queryParamMap: convertToParamMap({ qr: 'signed-test-token' }),
            },
          },
        },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CustomerUpload);
  });

  afterEach(() => http.verify());

  it('loads the signed QR print center and renders the upload form', async () => {
    fixture.detectChanges();

    const request = http.expectOne(
      `${API_BASE_URL}/public/centers/PRT-TEST?qr=signed-test-token`,
    );
    expect(request.request.method).toBe('GET');
    request.flush({
      success: true,
      center: {
        printCenterName: 'Verified Test Print Center',
        address: '1 Test Street',
        centerCode: 'PRT-TEST',
        logo: '',
      },
    });

    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.loadingCenter).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Verified Test Print Center');
    expect(fixture.nativeElement.textContent).toContain('Send Your Document');
    expect(fixture.nativeElement.querySelector('input[type="file"]')).toBeTruthy();
  });
});
