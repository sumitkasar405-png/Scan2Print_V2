import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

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
            paramMap: of(convertToParamMap({ centerCode: 'PRT-TEST' })),
            queryParamMap: of(convertToParamMap({ qr: 'signed-test-token' })),
          },
        },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CustomerUpload);
  });

  afterEach(() => {
    http.verify();
  });

  it('loads the signed QR print center and updates component state', () => {
    fixture.detectChanges();

    // Should only make ONE request now (fixed duplicate API calls)
    // URL includes cache-busting timestamp: /api/public/centers/PRT-TEST?qr=signed-test-token&_=123456789
    const request = http.expectOne((req) => 
      req.url.startsWith(`${API_BASE_URL}/public/centers/PRT-TEST?qr=signed-test-token`)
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

    // Flush microtasks to allow subscription callback to execute
    queueMicrotask(() => {});
    fixture.detectChanges();

    // Test component internal state
    expect(fixture.componentInstance.loadingCenter).toBe(false);
    expect(fixture.componentInstance.center).toEqual({
      printCenterName: 'Verified Test Print Center',
      address: '1 Test Street',
      centerCode: 'PRT-TEST',
      logo: '',
    });
    expect(fixture.componentInstance.centerError).toBe('');
  });
});
