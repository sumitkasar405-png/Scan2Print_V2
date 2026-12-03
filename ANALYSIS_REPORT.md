# Scan2Print_V2 - Complete Read-Only Analysis Report

**Analyzed by:** Senior Full Stack Developer & Software Testing Engineer  
**Date:** December 3, 2026  
**Project Root:** `C:\Users\sumit\Scan2Print_V2`

---

## 1. Complete Project Folder Structure

```
Scan2Print_V2/
├── .angular/                      # Angular CLI cache
├── automated-testing/             # Playwright E2E testing
│   ├── playwright.config.ts
│   ├── tests/
│   │   └── frontend/
│   │       └── home.spec.ts       # Single E2E test
│   ├── test-results/              # Test artifacts
│   └── playwright-report/         # HTML reports
├── backend/                       # Node.js/Express Backend
│   ├── config/
│   │   └── db.js                  # MongoDB connection config
│   ├── controllers/               # Route handlers
│   │   ├── adminController.js
│   │   ├── authController.js
│   │   ├── centerController.js
│   │   ├── dashboardController.js
│   │   ├── mqttAuthController.js
│   │   ├── notificationController.js
│   │   ├── printRequestController.js
│   │   ├── printerController.js
│   │   ├── qrController.js
│   │   ├── queueController.js
│   │   ├── reportController.js
│   │   ├── searchController.js
│   │   ├── settingsController.js
│   │   └── socialAuthController.js
│   ├── logs/                      # PM2/process logs
│   ├── middleware/                # Express middleware
│   │   ├── authMiddleware.js
│   │   ├── errorMiddleware.js
│   │   ├── sanitizeMiddleware.js
│   │   ├── uploadMiddleware.js
│   │   └── validateMiddleware.js
│   ├── models/                    # Mongoose models
│   │   ├── ActivityLog.js
│   │   ├── AuditLog.js
│   │   ├── CompletedQueue.js
│   │   ├── Counter.js
│   │   ├── DeleteJob.js
│   │   ├── Notification.js
│   │   ├── Owner.js
│   │   ├── PasswordReset.js
│   │   ├── PendingQueue.js
│   │   ├── PrintCenter.js
│   │   ├── PrintRequest.js (CustomerUpload)
│   │   ├── Printer.js
│   │   ├── PrinterJob.js
│   │   ├── QRCode.js
│   │   ├── Report.js
│   │   ├── Settings.js
│   │   ├── Session.js
│   │   ├── Subscription.js
│   │   └── User.js
│   ├── routes/                    # Express route definitions
│   │   ├── adminRoutes.js
│   │   ├── authRoutes.js
│   │   ├── centerRoutes.js
│   │   ├── dashboardRoutes.js
│   │   ├── mqttAuthRoutes.js
│   │   ├── notificationRoutes.js
│   │   ├── printRequestRoutes.js
│   │   ├── printerRoutes.js
│   │   ├── qrRoutes.js
│   │   ├── queueRoutes.js
│   │   ├── reportRoutes.js
│   │   ├── searchRoutes.js
│   │   └── settingsRoutes.js
│   ├── scripts/                   # Backend test/validation scripts
│   │   ├── check.js               # Syntax validation
│   │   ├── integration.js         # Full integration tests
│   │   ├── live-e2e.js
│   │   ├── migrate-legacy.js
│   │   └── smoke.js               # Smoke tests
│   ├── services/                  # Business logic layer
│   │   ├── auditService.js
│   │   ├── centerService.js
│   │   ├── cleanupService.js      # Auto-delete after 5 min
│   │   ├── emailService.js
│   │   ├── ippService.js
│   │   ├── mqttService.js
│   │   ├── notificationService.js
│   │   ├── otpService.js
│   │   ├── printWorkflowService.js
│   │   ├── printerService.js      # Core printer orchestration
│   │   ├── qrService.js
│   │   ├── realtimeService.js
│   │   ├── reportService.js
│   │   ├── socialAuthService.js
│   │   └── socketService.js
│   ├── uploads/                   # File storage (per center)
│   ├── utils/                     # Shared utilities
│   │   ├── apiError.js
│   │   ├── asyncHandler.js
│   │   ├── businessDay.js
│   │   ├── crypto.js              # QR token signing/verification
│   │   ├── files.js               # File validation/sanitization
│   │   ├── ids.js
│   │   ├── publicUrl.js
│   │   ├── serializers.js
│   │   └── uploadPaths.js
│   ├── Dockerfile
│   ├── package.json
│   ├── server.js                  # Main entry point
│   └── README.md
├── dist/                          # Angular build output
├── public/                        # Static assets
│   └── assets/images/
├── src/                           # Angular 22 Frontend
│   ├── app/
│   │   ├── core/
│   │   │   ├── config/api.config.ts
│   │   │   ├── guards/auth.guard.ts
│   │   │   ├── interceptors/auth.interceptor.ts
│   │   │   ├── models/
│   │   │   │   ├── print-request.model.ts
│   │   │   │   ├── printer.model.ts
│   │   │   │   ├── print-center.model.ts
│   │   │   │   └── settings.model.ts
│   │   │   ├── services/
│   │   │   │   ├── auth.service.ts
│   │   │   │   ├── customer-upload.service.ts
│   │   │   │   ├── notification.service.ts
│   │   │   │   ├── print-request.service.ts
│   │   │   │   ├── print-workflow.spec.ts
│   │   │   │   ├── printer.service.ts
│   │   │   │   ├── qr-code.service.ts
│   │   │   │   ├── queue.service.ts
│   │   │   │   ├── realtime.service.ts
│   │   │   │   ├── registration.service.ts
│   │   │   │   ├── report.service.ts
│   │   │   │   ├── settings.service.ts
│   │   │   │   ├── social-auth.service.ts
│   │   │   │   └── storage.service.ts
│   │   │   └── components/toast-container/
│   │   ├── features/
│   │   │   ├── auth/
│   │   │   │   ├── login/
│   │   │   │   ├── register/
│   │   │   │   └── reset-password/
│   │   │   ├── completed-queue/
│   │   │   ├── customer-upload/   # Public upload page
│   │   │   ├── dashboard/
│   │   │   ├── pending-queue/
│   │   │   ├── printer-status/
│   │   │   ├── qr-code/
│   │   │   ├── reports/
│   │   │   ├── settings/
│   │   │   └── upload-requests/
│   │   ├── layout/
│   │   │   ├── dashboard-layout/
│   │   │   ├── sidebar/
│   │   │   └── top-header/
│   │   ├── app.ts
│   │   ├── app.html
│   │   ├── app.css
│   │   ├── app.config.ts
│   │   ├── app.routes.ts
│   │   └── app.spec.ts
│   ├── index.html
│   ├── main.ts
│   └── styles.css
├── angular.json
├── package.json
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.spec.json
├── proxy.conf.json
├── MQTT_SETUP.md
└── README.md
```

---

## 2. Frontend Architecture and Components

### Architecture Pattern
- **Standalone Components** (Angular 22): All components use `standalone: true`
- **Service-Based State Management**: `BehaviorSubject` for reactive state
- **Route Guards**: `authGuard` protects dashboard routes
- **HTTP Interceptors**: `authInterceptor` injects Bearer tokens
- **Real-time Updates**: Socket.IO via `RealtimeService`

### Key Components

| Component | Path | Purpose |
|-----------|------|---------|
| `CustomerUpload` | `features/customer-upload/` | Public upload page (no auth) |
| `Dashboard` | `features/dashboard/` | Overview with stats, recent requests |
| `PendingQueue` | `features/pending-queue/` | Manage pending print jobs |
| `CompletedQueue` | `features/completed-queue/` | Track completed jobs + auto-delete countdown |
| `PrinterStatus` | `features/printer-status/` | Monitor printers, agent setup |
| `QrCode` | `features/qr-code/` | Generate/manage permanent QR codes |
| `Reports` | `features/reports/` | Daily summaries, CSV export |
| `Settings` | `features/settings/` | Center configuration |
| `UploadRequests` | `features/upload-requests/` | All uploads history |

### State Management
- **AuthService**: Central auth state, token in localStorage
- **PrintRequestService**: Cached requests + real-time sync
- **PrinterService**: Printer states + job tracking
- **SettingsService**: localStorage-backed per-center settings
- **RealtimeService**: Single Socket.IO connection per center

---

## 3. Backend Architecture and APIs

### Server Entry Point (`backend/server.js`)
- Express 5 + Socket.IO + MQTT
- Security: Helmet, CORS, Rate Limiting, Input Sanitization
- Request timeout: 6 minutes for large uploads
- Printer heartbeat: 10-second interval
- Cleanup service: Cron every 5 seconds

### API Route Structure

| Prefix | Controller | Auth Required |
|--------|------------|---------------|
| `/api/auth` | AuthController | No (login/register) |
| `/api/public/centers` | CenterController | No (QR-token) |
| `/api/centers` | CenterController | Yes |
| `/api/print-requests` | PrintRequestController | Mixed |
| `/api/dashboard` | DashboardController | Yes |
| `/api/queues` | QueueController | Yes |
| `/api/qr` | QRController | Yes |
| `/api/printers` | PrinterController | Yes |
| `/api/mqtt` | MQTTAuthController | Special |
| `/api/reports` | ReportController | Yes |
| `/api/settings` | SettingsController | Yes |
| `/api/notifications` | NotificationController | Yes |
| `/api/admin` | AdminController | Admin only |
| `/api/search` | SearchController | Yes |
| `/api/statistics` | DashboardController | Yes |

### Key Middleware
- `authMiddleware.js`: JWT verification, attaches `req.user` + `req.center`
- `uploadMiddleware.js`: Multer with file validation, size limits
- `sanitizeMiddleware.js`: Input sanitization
- `errorMiddleware.js`: Centralized error handling
- `validateMiddleware.js`: express-validator integration

---

## 4. MongoDB Connection and Schemas

### Connection Config (`backend/config/db.js`)
```javascript
mongoose.connect(MONGO_URI, {
  serverSelectionTimeoutMS: 10000,
  maxPoolSize: 100,
  minPoolSize: 10,
  socketTimeoutMS: 20000,        // Stalled command timeout
  connectTimeoutMS: 10000,
  heartbeatFrequencyMS: 10000,
  maxIdleTimeMS: 60000,
  bufferTimeoutMS: 10000,        // Fail fast when disconnected
})
```

### Core Schemas

| Model | Collection | Key Indexes |
|-------|------------|-------------|
| `PrintRequest` | `customeruploads` | `centerId+status+createdAt`, `centerId+idempotencyKey` (unique), `deleteAt` (sparse) |
| `PendingQueue` | `pendingqueue` | `centerId+priority+sequenceNumber`, `uploadId` (unique) |
| `CompletedQueue` | `completedqueue` | `centerId+printedAt`, `uploadId` (unique), `deleteAt` |
| `QRCode` | `qrcode` | `centerId+qrId`, `centerId+permanentKey` (partial unique) |
| `Printer` | `printers` | `centerId+name` (unique), `centerId+status` |
| `PrinterJob` | `printerjobs` | `printerId+status`, `uploadId` |
| `DeleteJob` | `deletejobs` | `status+runAt`, `uploadId` |
| `User` | `users` | `email` (unique), `username` (unique), `centerCode` (unique) |
| `Settings` | `settings` | `centerId` (unique) |
| `PrintCenter` | `printcenters` | `shopId` (unique), `centerCode` (unique) |

---

## 5. Authentication and Authorization

### JWT Implementation (`backend/middleware/authMiddleware.js`)
- **Token Type**: Bearer JWT with `type: 'access'`
- **Secret**: `JWT_SECRET` (validated ≥32 chars in production)
- **Payload**: `{ sub: userId, type: 'access' }`
- **Storage**: localStorage (`token`, `currentUser`)

### Authorization Gaps
1. **No Role-Based Access Control (RBAC)**: User model has `role` field (`owner|manager|operator|admin`) but middleware doesn't enforce it
2. **No API Key Scoping**: MQTT credentials are per-center but not tied to specific permissions
3. **Token Refresh Missing**: No refresh token implementation; long-lived access tokens
4. **Session Management**: `Session` model exists but unused in auth flow

### Frontend Auth Guard (`src/app/core/guards/auth.guard.ts`)
```typescript
// Only checks localStorage, no server validation
const currentUser = localStorage.getItem('currentUser');
return currentUser ? true : router.createUrlTree(['/login']);
```

---

## 6. File Upload Functionality

### Backend Upload Flow (`backend/controllers/printRequestController.js`)
1. **Public Endpoint**: `POST /api/print-requests` (requires QR token + centerCode)
2. **Validation**:
   - Max file size: 25 MB (configurable)
   - Max batch: 100 MB / 10 files
   - Allowed extensions: PDF, DOC/DOCX, PPT/PPTX, XLS/XLSX, JPG, PNG
   - MIME type verification + **file signature validation** (`validateStoredFile`)
   - ZIP container validation for Office formats (prevents zip bombs)
3. **Idempotency**: `Idempotency-Key` header prevents duplicate uploads
4. **Storage**: Per-center directory under `uploads/{shopId}/`
5. **Atomic Operations**: File moved only after DB commit; cleanup on failure

### Frontend Upload (`src/app/features/customer-upload/customer-upload.ts`)
- Single batch request for all files → shared token number
- Retry logic: 3 attempts with exponential backoff
- Progress tracking: Smooth animation + real upload progress
- Hard timeout: 180 seconds inactivity

### Security Strengths
- File signature validation (magic bytes)
- ZIP container inspection (entry count, expansion ratio, path traversal)
- Path traversal protection in `safeUploadPath()`
- Sanitized filenames

---

## 7. QR Code Generation and Scanning

### Backend (`backend/services/qrService.js`, `backend/utils/crypto.js`)
- **Permanent QR**: One per center, never expires, never regenerates
- **Signed Token**: AES-256-GCM + HMAC-SHA256
- **Payload**: `{ shopId, centerId, qrId, issuedAt, expiresAt: null }`
- **Token Format**: `iv.ciphertext.tag.signature` (base64url)
- **Verification**: Timing-safe HMAC comparison

### QR Controller (`backend/controllers/qrController.js`)
- `GET /api/qr` - Current QR + history
- `POST /api/qr/regenerate` - Returns same permanent QR (idempotent)
- `PATCH /api/qr/:id` - Toggle active status only
- `GET /api/qr/:id/download` - PNG download

### Frontend (`src/app/features/qr-code/qr-code.ts`)
- Displays QR image + link
- Usage stats: scans, uploads, conversion rate
- Mobile link warning for localhost URLs
- Regenerate button (actually just confirms existing)

### Critical Design Decision
> **"The permanent QR code cannot be given an expiration date."** (qrController.js:24)
> This is a deliberate security/usability tradeoff — printed QR codes must work indefinitely.

---

## 8. Pending and Completed Queues

### State Machine (`backend/services/printWorkflowService.js`)
```
new → pending → printing → completed → deleted
  ↘ rejected ↗
  ↘ deleted
```

### Pending Queue (`backend/models/PendingQueue.js`)
- Created when status → `pending`
- Priority ordering: `urgent > high > normal` then `sequenceNumber`
- Tracks `acceptedBy`, `acceptedAt`

### Completed Queue (`backend/models/CompletedQueue.js`)
- Created when status → `completed`
- Stores: `printerJobId`, `printedBy`, `pages`, `copies`, `printDurationSeconds`, `deleteAt`
- Used for reports and retention tracking

### Frontend Components
- **PendingQueue**: Filter/sort, secure PDF viewer (toolbar hidden), print action
- **CompletedQueue**: Countdown timer to auto-delete, CSV export, stats

---

## 9. Automatic File Deletion After 5 Minutes

### Backend Implementation

#### Settings (`backend/models/Settings.js`)
```javascript
autoDeleteMinutes: { type: Number, default: 5, min: 0, max: 10080 }
```

#### Cleanup Service (`backend/services/cleanupService.js`)
- **Cron**: Every 5 seconds (`*/5 * * * * *`)
- **DeleteJob Model**: Scheduled deletions with retry logic (max 5 attempts)
- **Process**:
  1. Find due jobs (`runAt <= now`)
  2. Claim atomically (`findOneAndUpdate` status: scheduled → processing)
  3. Delete file + all related artifacts (thumb, tmp)
  4. Remove from: `PendingQueue`, `CompletedQueue`, `PrinterJob`, `PrintRequest`
  5. Emit real-time events

#### Print Workflow (`backend/services/printWorkflowService.js:42-50`)
```javascript
async function autoDeleteAt(centerId, completedAt) {
  const settings = await Settings.findOne({ centerId }).lean();
  const stored = settings?.autoDeleteMinutes;
  const minutes = Number.isFinite(stored) ? stored : 5;  // BUG FIX: handles 0
  return new Date(completedAt.getTime() + minutes * 60 * 1000);
}
```

### Frontend Countdown (`src/app/features/completed-queue/completed-queue.ts`)
```typescript
countdown(request: PrintRequest): string {
  if (!request.deleteAt) return '--:--';
  const seconds = Math.max(0, Math.ceil((Date.parse(request.deleteAt) - this.now) / 1000));
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
}
```
- Updates every 1 second via `setInterval`

---

## 10. Printer Status Functionality

### Backend Printer Service (`backend/services/printerService.js`)
**Connections Supported:**
- **System** (Windows `pdf-to-printer`, Linux CUPS `lp`)
- **IPP** (Network printers via HTTP)
- **Agent** (Remote Print Agent via MQTT)

**Key Functions:**
- `detectSystemPrinters()` - PowerShell `Get-Printer` / `lpstat`
- `heartbeatPrinter()` - Every 10s: probes IPP, checks Windows spooler
- `reconcilePrinterJobs()` - Polls spooler/IPP for job completion
- `startPrinterJob()` - Submits to spooler, creates `PrinterJob` record
- `completePrinterJob()` - Finalizes, triggers retention timer
- `runPrinterCommand()` - Pause/Resume/Cancel/Restart

### Frontend (`src/app/features/printer-status/printer-status.ts`)
- Real-time printer state via Socket.IO
- **Self-service Print Agent**: One-click credential generation + `.env` download
- Test print, queue management

### MQTT Integration (`backend/services/mqttService.js`)
- Print Agent runs on shop machine
- Publishes job status, receives print commands
- Redis adapter for Socket.IO scaling

---

## 11. Dashboard and Reports

### Dashboard (`src/app/features/dashboard/dashboard.ts`)
- **Stats**: Total uploads, pending, completed today, storage used
- **Real-time**: Socket.IO events update counts instantly
- **Recent Requests**: Last 5 with secure viewer
- **Printer Status**: Connected/disconnected indicator

### Reports (`src/app/features/reports/reports.ts`)
- **Summary**: Total prints, pages, completed/pending jobs
- **Breakdowns**: Daily, document type, print type
- **Export**: CSV download
- **Support Links**: Phone, Email, WhatsApp

### Backend Report Service (`backend/services/reportService.js`)
- `snapshotReports()` - Called on completion for daily aggregates
- `summarize()` - Client-side aggregation (Reports component)

---

## 12. Existing Automated-Testing Folder

### Playwright Config (`automated-testing/playwright.config.ts`)
```typescript
{
  testDir: './tests',
  timeout: 30000,
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4200',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure'
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
}
```

### Single E2E Test (`automated-testing/tests/frontend/home.spec.ts`)
```typescript
test('Scan2Print frontend should load successfully', async ({ page }) => {
  await page.goto('http://127.0.0.1:4200/');
  expect(response!.status()).toBeLessThan(400);
  await expect(page).toHaveURL(/127\.0\.0\.1:4200/);
  await expect(page.getByLabel('Email Address')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
});
```

### Coverage Assessment
- ❌ **Only 1 E2E test** (login page load)
- ❌ No tests for: upload flow, queue management, printing, QR, reports
- ❌ No cross-browser testing (only Chromium)
- ❌ No mobile viewport tests
- ❌ No API-level E2E tests

---

## 13. Existing Tests Folder (Angular Unit Tests)

### Test Files Found
```
src/app/
├── app.spec.ts                           # App shell
├── core/services/print-workflow.spec.ts  # PrintRequestService
├── features/
│   ├── auth/login/login.spec.ts
│   ├── auth/register/register.spec.ts
│   ├── customer-upload/customer-upload.spec.ts
│   ├── dashboard/dashboard.spec.ts
│   ├── pending-queue/pending-queue.spec.ts
│   ├── completed-queue/completed-queue.spec.ts
│   ├── printer-status/printer-status.spec.ts
│   ├── qr-code/qr-code.spec.ts
│   ├── reports/reports.spec.ts
│   ├── settings/settings.spec.ts
│   └── upload-requests/upload-requests.spec.ts
```

### Test Quality Analysis

| Test File | Coverage | Quality |
|-----------|----------|---------|
| `app.spec.ts` | App creation, router-outlet, toast | Basic |
| `print-workflow.spec.ts` | Service normalization + API calls | Good - tests HTTP interactions |
| `customer-upload.spec.ts` | Center loading + form render | Basic |
| `pending-queue.spec.ts` | Component creation only | **Minimal** |
| Others | Mostly component creation only | **Minimal** |

### Testing Framework
- **Angular**: Vitest (`package.json: "vitest": "^4.0.8"`)
- **TestBed** for component testing
- **HttpTestingController** for HTTP mocking
- **No**: Component interaction tests, integration tests, visual regression

---

## 14. Existing Testing Frameworks and Dependencies

### Frontend (`package.json`)
```json
{
  "devDependencies": {
    "@angular/build": "^22.0.6",
    "@angular/cli": "^22.0.6",
    "@angular/compiler-cli": "^22.0.0",
    "jsdom": "^28.0.0",
    "prettier": "^3.8.1",
    "typescript": "~6.0.2",
    "vitest": "^4.0.8"
  }
}
```

### Backend (`backend/package.json`)
```json
{
  "devDependencies": {
    "nodemon": "^3.1.14"
  }
}
```

### Backend Test Scripts (Integration/Unit)
- `npm run check` - Syntax validation (`scripts/check.js`)
- `npm run smoke` - Quick smoke test (`scripts/smoke.js`)
- `npm run integration` - Full API integration (`scripts/integration.js`)
- `scripts/live-e2e.js` - Live environment E2E
- `scripts/migrate-legacy.js` - Data migration

**Note**: No Jest/Mocha/Vitest in backend; tests are custom Node scripts using `assert`.

---

## IDENTIFIED ISSUES

### 🔴 Critical Bugs

| # | Location | Issue | Impact |
|---|----------|-------|--------|
| 1 | `backend/services/printWorkflowService.js:47` | **Fixed in code** but comment reveals: `settings?.autoDeleteMinutes || 5` treated `0` as falsy. Fixed to `Number.isFinite(stored) ? stored : 5` | Immediate deletion (0 min) was broken |
| 2 | `backend/controllers/printRequestController.js:191` | `maximumBatchBytes` hardcoded fallback `100 * 1024 * 1024` but env var `MAX_UPLOAD_BATCH_BYTES` may not exist | Configuration inconsistency |
| 3 | `backend/middleware/uploadMiddleware.js:30` | File filter allows generic MIME (`application/octet-stream`) relying on later signature validation | Brief window for invalid file in temp dir |

### 🟠 High-Priority Issues

| # | Category | Issue | File |
|---|----------|-------|------|
| 1 | **Auth** | No RBAC enforcement despite `role` field | `authMiddleware.js` |
| 2 | **Auth** | No token refresh / rotation mechanism | `authMiddleware.js`, `authController.js` |
| 3 | **Auth** | Frontend guard only checks localStorage, no server validation | `auth.guard.ts` |
| 4 | **Security** | QR tokens are capability URLs in query string - logged in morgan (mitigated by `safe-url` token) | `server.js:58` |
| 5 | **Security** | `preventScreenshot` setting exists but not enforced | `settings.model.ts`, no implementation |
| 6 | **Data** | No database migration strategy for schema changes | `migrate-legacy.js` exists but ad-hoc |
| 7 | **Queue** | Race condition: `transitionUpload` reads status, then saves - no optimistic locking | `printWorkflowService.js:90` |

### 🟡 Medium-Priority Issues

| # | Category | Issue |
|---|----------|-------|
| 1 | **Performance** | `PrintRequestService` caches ALL requests in memory per center - no pagination in cache |
| 2 | **Performance** | `CompletedQueue` component runs `setInterval` every 1 second for countdown |
| 3 | **Performance** | `reconcilePrinterJobs` runs on every heartbeat (10s) - queries all active jobs |
| 4 | **Duplication** | PDF viewer logic duplicated in `Dashboard`, `PendingQueue`, `CompletedQueue` |
| 5 | **Duplication** | Filter/sort/pagination logic duplicated across queue components |
| 6 | **Error Handling** | Frontend `sendDocument()` catches errors but shows generic messages |
| 7 | **Error Handling** | Backend `cleanupService` swallows errors in `Promise.allSettled` |
| 8 | **API** | `/api/statistics` aliases to `dashboardRoutes` - confusing |

### 🟢 Low-Priority / Technical Debt

| # | Category | Issue |
|---|----------|-------|
| 1 | **Code Style** | Inconsistent quote styles (single vs double) |
| 2 | **Code Style** | Mixed `var`/`let`/`const` in backend |
| 3 | **Naming** | `CustomerUpload` model exported as `PrintRequest` - confusing |
| 4 | **Dead Code** | `Owner.js`, `Subscription.js`, `Session.js` models unused? |
| 5 | **Config** | `proxy.conf.json` exists but not documented |
| 6 | **MQTT** | `MQTT_SETUP.md` exists but integration optional |

---

## MISSING TEST CASES

### Unit Tests Needed
- [ ] `AuthService` - token storage, logout, center normalization
- [ ] `PrintRequestService` - real-time event handling, cache invalidation
- [ ] `PrinterService` - printer selection, job tracking, agent credentials
- [ ] `SettingsService` - persistence, defaults merging, auto-delete calculation
- [ ] `QrCodeService` - scan recording, URL generation
- [ ] `RealtimeService` - connection lifecycle, event routing
- [ ] Backend: `cleanupService` - scheduling, retry logic, artifact cleanup
- [ ] Backend: `qrService` - permanent QR creation, collision handling
- [ ] Backend: `printWorkflowService` - state transitions, validation
- [ ] Backend: `printerService` - spooler reconciliation, job completion

### Integration Tests Needed
- [ ] Full upload → pending → printing → completed → auto-delete flow
- [ ] Concurrent upload idempotency (100 parallel requests)
- [ ] QR token validation (valid, expired, tampered, wrong center)
- [ ] Printer job lifecycle (submit, progress, complete, cancel, fail)
- [ ] Multi-center isolation (data never leaks between centers)
- [ ] Settings persistence (localStorage + server sync)

### E2E Tests Needed (Playwright)
- [ ] Customer upload flow (scan QR → select files → configure → submit)
- [ ] Owner dashboard (login → view pending → print → verify completed)
- [ ] QR code page (view, download, regenerate, copy link)
- [ ] Printer setup (detect → set default → test print)
- [ ] Settings (modify → save → verify persistence)
- [ ] Reports (filter date → export CSV)
- [ ] Mobile responsive (upload page on phone viewport)

### Security Tests Needed
- [ ] File upload: malicious extensions, zip bombs, path traversal
- [ ] QR token: replay attacks, token forgery, timing attacks
- [ ] Auth: JWT tampering, expired tokens, role escalation
- [ ] Rate limiting: burst uploads, auth brute force

---

## BROKEN API INTEGRATIONS

| Integration | Status | Issues |
|-------------|--------|--------|
| **Socket.IO** | ✅ Works | No reconnection UI, no connection status indicator |
| **MQTT/Print Agent** | ⚠️ Optional | Requires separate agent process; credentials shown once |
| **IPP Printing** | ✅ Implemented | Limited testing; no fallback if IPP fails |
| **Email (Nodemailer)** | ⚠️ Configured | `emailService.js` exists but not visibly used |
| **Social Auth** | ⚠️ Scaffolded | `socialAuthController/Service` exist but routes not wired? |
| **Redis (Socket scaling)** | ⚠️ Optional | `@socket.io/redis-adapter` in deps but `enableSocketScaling` may no-op |
| **PDF-to-Printer** | ✅ Windows | Requires `pdf-to-printer` native module; may fail in Docker |

---

## DUPLICATE CODE

### 1. PDF Viewer Logic (3 Components)
**Files:**
- `src/app/features/dashboard/dashboard.ts:108-157`
- `src/app/features/pending-queue/pending-queue.ts:118-167`
- `src/app/features/completed-queue/completed-queue.ts:125-174`

**Solution**: Extract to `PdfViewerComponent` + `PdfViewerService`

### 2. Filter/Sort/Pagination (3 Components)
**Files:**
- `pending-queue.ts:93-115`
- `completed-queue.ts:93-115`
- `upload-requests.ts` (similar pattern)

**Solution**: `TableDataSource` directive or composable service

### 3. Sidebar/Layout Logic (7 Components)
Every feature component has: `sidebarOpen`, `toggleSidebar()`, `logout()`, `centerName`

**Solution**: `DashboardLayout` already exists but components reimplement

### 4. Date Formatting / Countdown
- `completed-queue.ts:119-123` (countdown)
- `dashboard.ts` (date parsing)
- `reports.ts` (date filtering)

---

## SECURITY WEAKNESSES

### High Severity
1. **No RBAC**: Any authenticated user can access all center functions
2. **Long-lived JWT**: No refresh token, no automatic expiry enforcement
3. **Client-side Auth Guard**: No server-side session validation on route access

### Medium Severity
4. **QR Token in URL**: Capability URL exposed in browser history, referrer headers
   - Mitigated: `safe-url` morgan token strips query string
5. **No CORS Restriction on Public Endpoint**: `/api/public/centers/:code` allows any origin with valid QR
6. **Settings `preventScreenshot`**: Declared but not implemented (no CSP, no watermark)
7. **File Download**: `preventFileDownload` only hides UI button; direct API call still works

### Low Severity
8. **No Security Headers CSP**: Helmet configured but no Content-Security-Policy
9. **No Audit Log Tamper Protection**: `AuditLog` model exists but append-only not enforced
10. **Environment Secrets**: `.env` files in repo root (check `.gitignore`)

---

## PERFORMANCE ISSUES

| # | Component | Issue | Recommendation |
|---|-----------|-------|----------------|
| 1 | `PrintRequestService` | Unbounded in-memory cache | Implement LRU or max-age eviction |
| 2 | `CompletedQueue` | 1-second countdown interval | Use `requestAnimationFrame` or 30s + client calc |
| 3 | `reconcilePrinterJobs` | Runs every 10s for all printers | Only reconcile printers with active jobs |
| 4 | `cleanupService` | Cron every 5 seconds | Increase to 30s; use TTL index on `DeleteJob.runAt` |
| 5 | `PrintRequest.find` | No pagination in `getPrintRequests` for large centers | Enforce `limit ≤ 100` (already done) |
| 6 | Socket.IO | Single connection per center | Good; but no message batching |

---

## MISSING ERROR HANDLING

### Frontend
1. **Network Offline**: Handled in `customer-upload.ts` but not in dashboard components
2. **Socket Disconnect**: No UI indicator, no auto-reconnect feedback
3. **API Errors**: Generic `error?.error?.message` - no user-friendly mapping
4. **File Preview Failure**: Shows "no longer available" but doesn't distinguish deleted vs network error

### Backend
1. **Multer Errors**: `enforceUploadRequestSize` checks Content-Length but Multer may still process
2. **Cleanup Service**: `Promise.allSettled` swallows individual failures
3. **Printer Commands**: `runPrinterCommand` throws generic errors; no structured error codes
4. **MQTT**: No dead letter queue for failed agent messages
5. **Database**: No connection retry logic in services (handled at driver level only)

---

## RECOMMENDATIONS SUMMARY

### Immediate (Week 1)
1. Implement RBAC middleware using `user.role`
2. Add JWT refresh token flow
3. Extract PDF viewer to shared component
4. Fix `preventFileDownload` server-side enforcement
5. Add Playwright tests for critical user flows

### Short-term (Month 1)
1. Implement token refresh + automatic re-auth
2. Add database migration framework (e.g., `migrate-mongo`)
3. Optimize `reconcilePrinterJobs` and cleanup cron
4. Add structured logging (Pino/Winston) + error tracking (Sentry)
5. Implement CSP headers

### Long-term (Quarter 1)
1. Add comprehensive test coverage (unit + integration + E2E)
2. Implement request/response validation schemas (Zod/JSON Schema)
3. Add OpenAPI/Swagger documentation
4. Implement feature flags for gradual rollouts
5. Load testing for 100 concurrent uploads

---

## FILES REFERENCED IN THIS REPORT

| Category | Files |
|----------|-------|
| **Backend Core** | `server.js`, `config/db.js`, `middleware/*.js`, `utils/*.js` |
| **Models** | `models/PrintRequest.js`, `PendingQueue.js`, `CompletedQueue.js`, `QRCode.js`, `Printer.js`, `User.js`, `Settings.js`, `DeleteJob.js`, `PrinterJob.js` |
| **Services** | `services/cleanupService.js`, `qrService.js`, `printWorkflowService.js`, `printerService.js`, `mqttService.js`, `centerService.js`, `reportService.js` |
| **Controllers** | `controllers/printRequestController.js`, `qrController.js`, `printerController.js`, `authController.js`, `dashboardController.js` |
| **Routes** | `routes/printRequestRoutes.js`, `qrRoutes.js`, `printerRoutes.js`, `authRoutes.js` |
| **Frontend Core** | `app.routes.ts`, `app.config.ts`, `core/services/*.ts`, `core/guards/auth.guard.ts`, `core/interceptors/auth.interceptor.ts` |
| **Frontend Features** | `features/customer-upload/`, `dashboard/`, `pending-queue/`, `completed-queue/`, `printer-status/`, `qr-code/`, `reports/`, `settings/` |
| **Testing** | `automated-testing/playwright.config.ts`, `automated-testing/tests/frontend/home.spec.ts`, `src/app/**/*.spec.ts`, `backend/scripts/*.js` |

---

*Report generated through static code analysis only. No files were modified, executed, or deleted during this analysis.*