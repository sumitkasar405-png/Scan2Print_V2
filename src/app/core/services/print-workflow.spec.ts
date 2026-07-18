import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { PrintRequest } from '../models/print-request.model';
import { PrintRequestService } from './print-request.service';

describe('PrintRequestService API workflow', () => {
  let requests: PrintRequestService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });

    requests = TestBed.inject(PrintRequestService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('normalizes a backend request and sends lifecycle changes to the API', () => {
    let request: PrintRequest | undefined;

    requests.getNormalizedPrintRequestById('mongo-request-id').subscribe((result) => {
      request = result;
    });

    http.expectOne('/api/print-requests/mongo-request-id').flush({
      success: true,
      message: 'Print request fetched successfully.',
      request: {
        _id: 'mongo-request-id',
        requestId: 'REQ-1001',
        centerId: 'center-id',
        customerName: 'Asha',
        customerMobile: '9123456789',
        originalFileName: 'resume.pdf',
        fileType: 'application/pdf',
        fileSize: 512,
        copies: 1,
        colorMode: 'black-white',
        paperSize: 'A4',
        printSide: 'single',
        priority: 'normal',
        status: 'new',
        createdAt: '2026-01-01T10:00:00.000Z',
      },
    });

    expect(request).toMatchObject({
      id: 'mongo-request-id',
      requestId: 'REQ-1001',
      customerPhone: '9123456789',
      fileName: 'resume.pdf',
      status: 'new',
    });

    requests.updatePrintRequestStatus('mongo-request-id', 'pending').subscribe();
    const statusChange = http.expectOne('/api/print-requests/mongo-request-id/status');
    expect(statusChange.request.method).toBe('PATCH');
    expect(statusChange.request.body).toEqual({ status: 'pending' });
    statusChange.flush({ success: true, message: 'Updated.', request: {} });
  });
});
