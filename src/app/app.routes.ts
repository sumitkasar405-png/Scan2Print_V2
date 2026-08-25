import { Routes } from '@angular/router';

import { Login }    from './features/auth/login/login';
import { Register } from './features/auth/register/register';

// NEW: Import the ResetPassword component
import { ResetPassword } from './features/auth/reset-password/reset-password';

import { Dashboard }     from './features/dashboard/dashboard';
import { UploadRequests} from './features/upload-requests/upload-requests';
import { PendingQueue }  from './features/pending-queue/pending-queue';
import { CompletedQueue} from './features/completed-queue/completed-queue';
import { QrCode }        from './features/qr-code/qr-code';
import { PrinterStatus } from './features/printer-status/printer-status';
import { Reports }       from './features/reports/reports';
import { Settings }      from './features/settings/settings';
import { CustomerUpload} from './features/customer-upload/customer-upload';
import { authGuard }     from './core/guards/auth.guard';
import { DashboardLayout} from './layout/dashboard-layout/dashboard-layout';


export const routes: Routes = [

  // ================= PUBLIC AUTH ROUTES =================

  { path: '',           component: Login,    pathMatch: 'full' },
  { path: 'login',      component: Login                       },
  { path: 'register',   component: Register                    },
  { path: 'admin-login',component: Login                       },

  // NEW: Password reset page (public — no auth needed)
  // Handles both flows:
  //   OTP flow:        /reset-password  (user goes through verify → otp → new password)
  //   Email link flow: /reset-password?token=xxx  (skips straight to new password step)
  { path: 'reset-password', component: ResetPassword },


  // ================= PUBLIC CUSTOMER UPLOAD =================

  { path: 's/:centerCode', component: CustomerUpload },


  // ================= PROTECTED DASHBOARD =================

  {
    path: '',
    component: DashboardLayout,
    canActivate: [authGuard],
    children: [

      {
        path: 'dashboard',
        component: Dashboard,
        data: { title: 'Dashboard', subtitle: 'Your print center at a glance' }
      },
      {
        path: 'upload-requests',
        component: UploadRequests,
        data: { title: 'Upload Requests', subtitle: 'Review documents sent by your customers' }
      },
      {
        path: 'pending-queue',
        component: PendingQueue,
        data: { title: 'Pending Queue', subtitle: 'Manage requests waiting to be printed' }
      },
      {
        path: 'completed-queue',
        component: CompletedQueue,
        data: { title: 'Completed Queue', subtitle: 'Track completed jobs and file retention' }
      },
      {
        path: 'qr-code',
        component: QrCode,
        data: { title: 'QR Code', subtitle: 'Share your unique customer upload link' }
      },
      {
        path: 'printer-status',
        component: PrinterStatus,
        data: { title: 'Printer Status', subtitle: 'Monitor your live printer workflow' }
      },
      {
        path: 'reports',
        component: Reports,
        data: { title: 'Reports', subtitle: 'Print activity calculated from your live data' }
      },
      {
        path: 'settings',
        component: Settings,
        data: { title: 'Settings', subtitle: 'Manage your print center preferences' }
      }

    ]
  },


  // ================= NOT FOUND =================

  { path: '**', redirectTo: 'login' }

];
