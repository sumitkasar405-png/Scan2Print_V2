import { Injectable } from '@angular/core';
import { PrintRequest } from '../models/print-request.model';

export interface ReportSummary {
  totalPrints: number;
  totalPagesPrinted: number;
  completedJobs: number;
  pendingJobs: number;
  dailySummary: Array<{ label: string; count: number }>;
  documentTypeSummary: Array<{ label: string; count: number }>;
  printTypeSummary: Array<{ label: string; count: number }>;
}

@Injectable({ providedIn: 'root' })
export class ReportService {
  summarize(requests: PrintRequest[]): ReportSummary {
    const completed = requests.filter((request) => request.status === 'completed' || request.status === 'deleted');
    const pending = requests.filter((request) => request.status === 'new' || request.status === 'pending' || request.status === 'printing');
    return {
      totalPrints: completed.length,
      totalPagesPrinted: completed.reduce((sum, request) => sum + request.pages * request.copies, 0),
      completedJobs: completed.length,
      pendingJobs: pending.length,
      dailySummary: this.group(completed, (request) => new Date(request.completedAt ?? request.uploadedAt).toLocaleDateString()),
      documentTypeSummary: this.group(requests, (request) => request.fileType.toUpperCase()),
      printTypeSummary: this.group(requests, (request) => request.colorMode === 'color' ? 'Color' : 'Black & White'),
    };
  }

  private group(requests: PrintRequest[], selector: (request: PrintRequest) => string): Array<{ label: string; count: number }> {
    const groups = new Map<string, number>();
    requests.forEach((request) => groups.set(selector(request), (groups.get(selector(request)) ?? 0) + 1));
    return [...groups.entries()].map(([label, count]) => ({ label, count }));
  }
}
