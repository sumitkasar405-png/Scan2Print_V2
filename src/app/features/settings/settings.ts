import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { CenterSettings } from '../../core/models/settings.model';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { PrinterService } from '../../core/services/printer.service';
import { PrintRequestService } from '../../core/services/print-request.service';
import { SettingsService } from '../../core/services/settings.service';
import { apiUrl } from '../../core/config/api.config';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-settings', standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './settings.html', styleUrl: './settings.css',
})
export class Settings implements OnInit {
  sidebarOpen = true;
  currentDate = new Date();
  activeSection = 'general';
  saveMessage = '';
  settings: CenterSettings;
  availablePrinters: Array<{ _id: string; name: string }> = [];
  private centerId = '';

  constructor(
    private readonly router: Router,
    private readonly auth: AuthService,
    private readonly settingsService: SettingsService,
    private readonly requestService: PrintRequestService,
    private readonly printerService: PrinterService,
    private readonly notifications: NotificationService,
    private readonly http: HttpClient,
  ) {
    this.settings = this.settingsService.defaultSettings('');
  }

  ngOnInit(): void {
    const center = this.auth.currentCenter;
    if (!center) return;
    this.centerId = center.id;
    this.settings = this.settingsService.getForCenter(center.id);
    this.loadServerSettings();
    this.printerService.printers$.subscribe((printers) => {
      this.availablePrinters = (printers[center.id] || []).map((printer) => ({ _id: printer._id, name: printer.name }));
      const selected = this.availablePrinters.find((printer) => printer.name === this.settings.defaultPrinter);
      if (!selected && this.availablePrinters.length) this.settings.defaultPrinter = this.availablePrinters[0].name;
    });
  }

  saveSettings(): void {
    if (!this.centerId) return;
    this.settings = { ...this.settings, centerId: this.centerId };
    this.settingsService.save(this.centerId, this.settings);
    this.auth.updateCenter(this.centerId, { centerName: this.settings.centerName });
    const defaultPrinter = this.availablePrinters.find((printer) => printer.name === this.settings.defaultPrinter);
    if (defaultPrinter) void this.printerService.setDefaultPrinter(this.centerId, defaultPrinter._id);
    this.http.put<any>(apiUrl('settings'), {
      general: {
        timeZone: this.settings.timeZone,
        timeFormat: this.settings.timeFormat,
        language: this.settings.language,
        currency: this.settings.currency,
        dateFormat: this.settings.dateFormat,
      },
      printer: {
        defaultPrinter: this.settings.defaultPrinter,
        connectionType: this.settings.connectionType,
        paperSize: this.settings.paperSize,
        defaultCopies: this.settings.defaultCopies,
      },
      autoDeleteMinutes: this.autoDeleteMinutes(),
      notifications: {
        newUploadRequest: this.settings.newUploadRequest,
        printCompleted: this.settings.printCompleted,
        autoDeleteAlert: this.settings.autoDeleteAlert,
        printerOfflineAlert: this.settings.printerOfflineAlert,
        lowPaperAlert: this.settings.lowPaperAlert,
        lowTonerAlert: this.settings.lowTonerAlert,
      },
      security: {
        preventFileDownload: this.settings.preventFileDownload,
        preventScreenshot: this.settings.preventScreenshot,
        sessionTimeout: this.settings.sessionTimeout,
      },
    }).subscribe({
      next: () => {
        this.showMessage('Settings saved successfully');
        this.notifications.success('Settings saved.');
      },
      error: (error) => this.notifications.error(error?.error?.message || 'Settings were saved locally but not on the server.'),
    });
  }

  selectSection(section: string): void { this.activeSection = section; }
  toggleSidebar(): void { this.sidebarOpen = !this.sidebarOpen; }
  increaseCopies(): void { if (this.settings.defaultCopies < 99) this.settings.defaultCopies += 1; }
  decreaseCopies(): void { if (this.settings.defaultCopies > 1) this.settings.defaultCopies -= 1; }
  testPrint(): void { this.printerService.testPrint(this.centerId); }

  clearCompletedQueue(): void {
    if (!window.confirm('Remove completed job records for this center?')) return;
    const requestIds = this.requestService
      .listForCenter(this.centerId)
      .filter((request) => request.status === 'completed')
      .map((request) => request.id);
    if (!requestIds.length) {
      this.showMessage('There are no completed jobs to clear');
      return;
    }
    this.requestService.deletePrintRequests(requestIds).subscribe({
      next: () => {
        this.requestService.refreshRequests();
        this.showMessage('Completed queue cleared');
        this.notifications.success('Completed job records cleared.');
      },
      error: (error) => this.notifications.error(error?.error?.message || 'Could not clear the completed queue.'),
    });
  }

  clearCache(): void {
    const removed = this.requestService.cleanupExpired(false);
    this.showMessage(removed ? 'Expired temporary files cleared' : 'No expired temporary files found');
  }

  backupNow(): void {
    const backup = { centerId: this.centerId, settings: this.settings, requests: this.requestService.listForCenter(this.centerId), backupDate: new Date().toISOString() };
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    link.download = `scan2print-${this.centerId}-backup.json`; link.click(); URL.revokeObjectURL(link.href);
    this.showMessage('Backup created successfully');
  }

  resetSettings(): void {
    this.settings = this.settingsService.defaultSettings(this.centerId);
    this.settingsService.save(this.centerId, this.settings);
    this.showMessage('Settings reset successfully');
  }

  checkForUpdates(): void { this.showMessage('Scan2Print is running the latest frontend prototype version'); }
  logout(): void { this.auth.logout(); this.router.navigate(['/login']); }

  private showMessage(message: string): void {
    this.saveMessage = message;
    window.setTimeout(() => { this.saveMessage = ''; }, 3000);
  }

  private loadServerSettings(): void {
    this.http.get<any>(apiUrl('settings')).subscribe({
      next: (response) => {
        const remote = response?.settings;
        if (!response?.success || !remote) return;
        this.settings = {
          ...this.settings,
          ...remote.general,
          ...remote.printer,
          ...remote.notifications,
          ...remote.security,
          autoDeleteTime: this.autoDeleteLabel(
            Number.isFinite(Number(remote.autoDeleteMinutes)) && remote.autoDeleteMinutes !== null && remote.autoDeleteMinutes !== undefined
              ? Number(remote.autoDeleteMinutes)
              : 5
          ),
        };
        this.settingsService.save(this.centerId, this.settings);
      },
      // The local copy keeps the app usable if the API is temporarily offline.
      error: () => undefined,
    });
  }

  private autoDeleteMinutes(): number {
    if (this.settings.autoDeleteTime.toLowerCase().includes('immediately')) return 0;
    const value = Number.parseInt(this.settings.autoDeleteTime, 10);
    return this.settings.autoDeleteTime.toLowerCase().includes('hour') ? value * 60 : value;
  }

  private autoDeleteLabel(minutes: number): string {
    if (minutes === 0) return 'Immediately after printing';
    if (minutes === 60) return '1 Hour';
    return `${minutes} Minute${minutes === 1 ? '' : 's'}`;
  }
}