import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { PrintRequest } from '../../core/models/print-request.model';
import { AuthService } from '../../core/services/auth.service';
import { PrintRequestService } from '../../core/services/print-request.service';
import { ReportService } from '../../core/services/report.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-reports', standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './reports.html', styleUrl: './reports.css',
})
export class Reports implements OnInit, OnDestroy {
  totalPrints = 0;
  totalPagesPrinted = 0;
  completedJobs = 0;
  pendingJobs = 0;
  totalJobs = 0;
  printJobs: PrintRequest[] = [];
  allJobs: PrintRequest[] = [];
  filterDate = '';
  dailySummary: Array<{ label: string; count: number }> = [];
  documentTypeSummary: Array<{ label: string; count: number }> = [];
  printTypeSummary: Array<{ label: string; count: number }> = [];
  supportEmail = 'support@scan2print.demo';
  supportPhone = '9370443092';
  centerName = 'Print Center';
  private subscription = new Subscription();

  constructor(
    private readonly router: Router,
    private readonly auth: AuthService,
    private readonly requests: PrintRequestService,
    private readonly reports: ReportService,
  ) {}

  ngOnInit(): void {
    const center = this.auth.currentCenter;
    if (center) {
      this.centerName = center.centerName;
      this.subscription.add(this.requests.forCenter(center.id).subscribe((requests) => { this.allJobs = requests; this.applyDateFilter(); }));
    }
  }
  ngOnDestroy(): void { this.subscription.unsubscribe(); }

  applyDateFilter(): void {
    this.printJobs = this.filterDate
      ? this.allJobs.filter((job) => (job.completedAt ?? job.uploadedAt).slice(0, 10) === this.filterDate)
      : this.allJobs;
    const summary = this.reports.summarize(this.printJobs);
    this.totalPrints = summary.totalPrints;
    this.totalPagesPrinted = summary.totalPagesPrinted;
    this.completedJobs = summary.completedJobs;
    this.pendingJobs = summary.pendingJobs;
    this.totalJobs = this.completedJobs + this.pendingJobs;
    this.dailySummary = summary.dailySummary;
    this.documentTypeSummary = summary.documentTypeSummary;
    this.printTypeSummary = summary.printTypeSummary;
  }

  downloadReport(): void {
    const lines = ['Request ID,Customer,Document,Pages,Copies,Status,Completed At', ...this.printJobs.map((job) =>
      [job.id, job.customerName, job.fileName, job.pages, job.copies, job.status, job.completedAt ?? ''].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','),
    )];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); link.download = 'scan2print-report.csv'; link.click(); URL.revokeObjectURL(link.href);
  }
  callSupport(): void { window.location.href = `tel:${this.supportPhone}`; }
  emailSupport(): void { window.location.href = `mailto:${this.supportEmail}?subject=Scan2Print%20Support`; }
  whatsappSupport(): void { window.open(`https://wa.me/91${this.supportPhone}`, '_blank', 'noopener'); }
  logout(): void { this.auth.logout(); this.router.navigate(['/login']); }
}
