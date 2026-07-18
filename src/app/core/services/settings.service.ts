import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { CenterSettings } from '../models/settings.model';
import { AuthService } from './auth.service';
import { StorageService } from './storage.service';

const SETTINGS_KEY = 'scan2print.center-settings';

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly settingsSubject: BehaviorSubject<Record<string, CenterSettings>>;
  readonly settings$;

  constructor(
    private readonly storage: StorageService,
    private readonly auth: AuthService,
  ) {
    this.settingsSubject = new BehaviorSubject<Record<string, CenterSettings>>(
      this.storage.get<Record<string, CenterSettings>>(SETTINGS_KEY, {}),
    );
    this.settings$ = this.settingsSubject.asObservable();
  }

  getForCenter(centerId: string): CenterSettings {
    const existing = this.settingsSubject.value[centerId];
    // Merge persisted values with defaults so future settings additions remain
    // backwards-compatible with centers already saved in localStorage.
    return { ...this.defaultSettings(centerId), ...existing };
  }

  getCurrent(): CenterSettings | null {
    const center = this.auth.currentCenter;
    return center ? this.getForCenter(center.id) : null;
  }

  save(centerId: string, settings: CenterSettings): void {
    const all = { ...this.settingsSubject.value, [centerId]: settings };
    this.storage.set(SETTINGS_KEY, all);
    this.settingsSubject.next(all);
  }

  autoDeleteMinutes(centerId: string): number {
    const value = this.getForCenter(centerId).autoDeleteTime;
    const numeric = Number.parseInt(value, 10);
    if (!Number.isFinite(numeric) || numeric <= 0) return 5;
    return value.toLowerCase().includes('hour') ? numeric * 60 : numeric;
  }

  defaultSettings(centerId: string): CenterSettings {
    const center = this.auth.findCenter(centerId);
    return {
      centerName: center?.centerName ?? '',
      centerId,
      timeZone: '(GMT+05:30) Asia/Kolkata',
      timeFormat: '12 Hour',
      language: 'English',
      currency: 'INR (₹)',
      dateFormat: 'DD MMM YYYY',
      defaultPrinter: 'No printer connected',
      connectionType: 'USB',
      paperSize: 'A4 (210 × 297 mm)',
      defaultCopies: 1,
      autoDeleteTime: '5 Minutes',
      allowMultipleUploads: true,
      newUploadRequest: true,
      printCompleted: true,
      autoDeleteAlert: true,
      printerOfflineAlert: true,
      lowPaperAlert: true,
      lowTonerAlert: true,
      preventFileDownload: true,
      preventScreenshot: false,
      sessionTimeout: 30,
    };
  }
}
