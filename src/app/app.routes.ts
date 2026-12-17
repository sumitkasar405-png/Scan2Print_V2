import { Routes } from '@angular/router';


// NEW: Import the ResetPassword component

import { authGuard }     from './core/guards/auth.guard';


export const routes: Routes = [

  // ================= PUBLIC AUTH ROUTES =================

  { path: '',           loadComponent: () => import('./features/auth/login/login').then(m => m.Login),    pathMatch: 'full' },
  { path: 'login',      loadComponent: () => import('./features/auth/login/login').then(m => m.Login)                       },
  { path: 'register',   loadComponent: () => import('./features/auth/register/register').then(m => m.Register)                    },
  { path: 'admin-login',loadComponent: () => import('./features/auth/login/login').then(m => m.Login)                       },

  // NEW: Password reset page (public — no auth needed)
  // Handles both flows:
  //   OTP flow:        /reset-password  (user goes through verify → otp → new password)
  //   Email link flow: /reset-password?token=xxx  (skips straight to new password step)
  { path: 'reset-password', loadComponent: () => import('./features/auth/reset-password/reset-password').then(m => m.ResetPassword) },


  // ================= PUBLIC CUSTOMER UPLOAD =================

  { path: 's/:centerCode', loadComponent: () => import('./features/customer-upload/customer-upload').then(m => m.CustomerUpload) },


  // ================= PROTECTED DASHBOARD =================

  {
    path: '',
    loadComponent: () => import('./layout/dashboard-layout/dashboard-layout').then(m => m.DashboardLayout),
    canActivate: [authGuard],
    children: [

      {
        path: 'dashboard',
        loadComponent: () => import('./features/dashboard/dashboard').then(m => m.Dashboard),
        data: { title: 'Dashboard', subtitle: 'Your print center at a glance' }
      },
      {
        path: 'upload-requests',
        loadComponent: () => import('./features/upload-requests/upload-requests').then(m => m.UploadRequests),
        data: { title: 'Upload Requests', subtitle: 'Review documents sent by your customers' }
      },
      {
        path: 'pending-queue',
        loadComponent: () => import('./features/pending-queue/pending-queue').then(m => m.PendingQueue),
        data: { title: 'Pending Queue', subtitle: 'Manage requests waiting to be printed' }
      },
      {
        path: 'completed-queue',
        loadComponent: () => import('./features/completed-queue/completed-queue').then(m => m.CompletedQueue),
        data: { title: 'Completed Queue', subtitle: 'Track completed jobs and file retention' }
      },
      {
        path: 'qr-code',
        loadComponent: () => import('./features/qr-code/qr-code').then(m => m.QrCode),
        data: { title: 'QR Code', subtitle: 'Share your unique customer upload link' }
      },
      {
        path: 'printer-status',
        loadComponent: () => import('./features/printer-status/printer-status').then(m => m.PrinterStatus),
        data: { title: 'Printer Status', subtitle: 'Monitor your live printer workflow' }
      },
      {
        path: 'reports',
        loadComponent: () => import('./features/reports/reports').then(m => m.Reports),
        data: { title: 'Reports', subtitle: 'Print activity calculated from your live data' }
      },
      {
        path: 'settings',
        loadComponent: () => import('./features/settings/settings').then(m => m.Settings),
        data: { title: 'Settings', subtitle: 'Manage your print center preferences' }
      }

    ]
  },


  // ================= NOT FOUND =================

  { path: '**', redirectTo: 'login' }

];