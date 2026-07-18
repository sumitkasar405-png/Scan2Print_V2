import { Injectable } from '@angular/core';
import * as QRCode from 'qrcode';
import { AuthService } from './auth.service';
import { StorageService } from './storage.service';

const QR_SCANS_KEY = 'scan2print.qr-scans';

@Injectable({ providedIn: 'root' })
export class QrCodeService {
  constructor(
    private readonly auth: AuthService,
    private readonly storage: StorageService,
  ) {}

  uploadUrl(centerId: string): string {
    return this.auth.getUploadUrl(centerId);
  }

  generateDataUrl(value: string): Promise<string> {
    return QRCode.toDataURL(value, { width: 320, margin: 2, errorCorrectionLevel: 'H' });
  }

  recordScan(centerId: string): void {
    const scans = this.storage.get<Record<string, number>>(QR_SCANS_KEY, {});
    this.storage.set(QR_SCANS_KEY, { ...scans, [centerId]: (scans[centerId] ?? 0) + 1 });
  }

  scansFor(centerId: string): number {
    return this.storage.get<Record<string, number>>(QR_SCANS_KEY, {})[centerId] ?? 0;
  }
}
