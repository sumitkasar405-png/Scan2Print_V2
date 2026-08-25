export type PrinterStatusValue = 'Online' | 'Offline' | 'Ready' | 'Printing' | 'Paused' | 'Busy' | 'Error';

export interface PrinterState {
  connected: boolean;
  name: string;
  status: PrinterStatusValue;
  connection: string;
  ipAddress: string;
  paperSize: string;
  paperRemaining: number;
  tonerLevel: number;
  driverStatus: string;
  currentRequestId?: string;
  progress: number;
  paused: boolean;
}
