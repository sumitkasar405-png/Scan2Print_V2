# Scan2Print V2 - Production Deployment Guide

**Version:** 1.0  
**Date:** December 2026  
**Project:** Scan2Print V2 - Angular 22 + Node.js/Express + MongoDB

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Production Build Commands](#production-build-commands)
3. [Environment Variables](#environment-variables)
4. [Frontend Deployment (Vercel)](#frontend-deployment-vercel)
5. [Backend Deployment (Render)](#backend-deployment-render)
6. [Database Deployment (MongoDB Atlas)](#database-deployment-mongodb-atlas)
7. [File Storage Configuration](#file-storage-configuration)
8. [QR Code & URL Configuration](#qr-code--url-configuration)
9. [CORS & Security Configuration](#cors--security-configuration)
10. [Printer Integration Requirements](#printer-integration-requirements)
11. [Socket.IO & Real-time Configuration](#socketio--real-time-configuration)
12. [Auto File Deletion (Cleanup Service)](#auto-file-deletion-cleanup-service)
13. [Deployment Checklist](#deployment-checklist)
14. [Known Deployment Blockers](#known-deployment-blockers)

---

## Architecture Overview

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   Vercel        │     │   Render        │     │   MongoDB Atlas │
│   (Frontend)    │────▶│   (Backend)     │────▶│   (Database)    │
│                 │     │                 │     │                 │
│  Angular 22     │     │  Express 5.x    │     │  Mongoose 9.x   │
│  Static Files   │     │  Socket.IO      │     │  Replica Set    │
│  CDN Distribution│    │  MQTT (optional)│     │                 │
└─────────────────┘     └─────────────────┘     └─────────────────┘
                              │
                              ▼
                       ┌─────────────────┐
                       │  File Storage   │
                       │  (Persistent    │
                       │   Volume / S3)  │
                       └─────────────────┘
```

---

## Production Build Commands

### Frontend (Angular 22)

```bash
# Development build
npm run build

# Production build (outputs to dist/Scan2Print/)
npm run build --configuration production

# Or use the default (production is default)
npm run build
```

**Output:** `dist/Scan2Print/` - Static files ready for CDN deployment

### Backend (Node.js/Express)

```bash
# Production start
npm start

# Development (with nodemon)
npm run dev

# Health checks
npm run check      # Syntax validation (85 files)
npm run smoke      # Basic service checks
npm run integration # Full API integration tests
```

**Entry Point:** `backend/server.js`

---

## Environment Variables

### Required Environment Variables (Production)

| Variable | Description | Required | Example |
|----------|-------------|----------|---------|
| `NODE_ENV` | Runtime environment | ✅ | `production` |
| `PORT` | Backend port | ✅ | `5000` (Render assigns dynamically) |
| `MONGO_URI` | MongoDB Atlas connection string | ✅ | `mongodb+srv://user:pass@cluster.mongodb.net/scan2print` |
| `JWT_SECRET` | JWT signing secret (32+ chars) | ✅ | `secure-random-64-char-string` |
| `QR_SIGNING_SECRET` | QR token signing secret (32+ chars, different from JWT) | ✅ | `different-secure-random-64-char-string` |
| `PUBLIC_APP_URL` | Production frontend HTTPS URL | ✅ | `https://scan2print.vercel.app` |
| `FRONTEND_URL` | Fallback frontend URL | ✅ | `https://scan2print.vercel.app` |
| `CORS_ORIGIN` | Allowed origins (comma-separated) | ✅ | `https://scan2print.vercel.app` |
| `SMTP_HOST` | Email SMTP host | ✅ | `smtp.gmail.com` |
| `SMTP_PORT` | Email SMTP port | ✅ | `587` |
| `SMTP_SECURE` | Use SSL/TLS | ❌ | `false` |
| `SMTP_USER` | SMTP username | ✅ | `noreply@yourdomain.com` |
| `SMTP_PASS` | SMTP password/app password | ✅ | `app-specific-password` |
| `MAIL_FROM` | From address | ✅ | `Scan2Print <noreply@yourdomain.com>` |

### Optional / Scaling Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `REDIS_URL` | Redis for Socket.IO scaling | (empty) |
| `MQTT_URL` | MQTT broker for printer agents | (empty) |
| `MQTT_PUBLIC_URL` | Public MQTT URL | (empty) |
| `MQTT_HTTP_PLUGIN_SECRET` | MQTT auth plugin secret | (empty) |
| `UPLOADS_ROOT` | File upload directory | `./uploads` |
| `OAUTH_CALLBACK_BASE_URL` | OAuth callback base | (empty) |
| `GOOGLE_CLIENT_ID` | Google OAuth | (empty) |
| `GOOGLE_CLIENT_SECRET` | Google OAuth | (empty) |
| `BCRYPT_ROUNDS` | Password hashing rounds | `12` |
| `RATE_LIMIT_MAX` | General rate limit | `2000` |
| `MAX_UPLOAD_BYTES` | Max file size (25MB) | `26214400` |
| `MAX_UPLOAD_BATCH_BYTES` | Max batch size (100MB) | `104857600` |

### Critical Production Validations (from `server.js`)

The backend **will crash on startup** if these are not properly configured:

1. `JWT_SECRET` - Must be 32+ chars, not a placeholder
2. `QR_SIGNING_SECRET` - Must be 32+ chars, not a placeholder, different from JWT
3. `PUBLIC_APP_URL` - Must be HTTPS URL (required for permanent QR codes on mobile)
4. `MONGO_URI` - Must be valid MongoDB Atlas URI

---

## Frontend Deployment (Vercel)

### 1. Prepare for Vercel

**No code changes needed** - The Angular app is already configured for relative API URLs (`/api/*`).

### 2. Vercel Configuration

Create `vercel.json` in project root:

```json
{
  "buildCommand": "npm run build",
  "outputDirectory": "dist/Scan2Print/browser",
  "framework": "angular",
  "rewrites": [
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ],
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        {
          "key": "X-Content-Type-Options",
          "value": "nosniff"
        },
        {
          "key": "X-Frame-Options",
          "value": "DENY"
        },
        {
          "key": "X-XSS-Protection",
          "value": "1; mode=block"
        }
      ]
    }
  ]
}
```

### 3. Vercel Environment Variables

| Name | Value |
|------|-------|
| `NODE_ENV` | `production` |

### 4. Deploy Steps

```bash
# 1. Install Vercel CLI
npm i -g vercel

# 2. Login
vercel login

# 3. Deploy from project root
vercel --prod
```

### 5. Post-Deploy Configuration

1. Go to Vercel Dashboard → Project → Settings → Domains
2. Add custom domain (e.g., `scan2print.com`)
3. Configure DNS (CNAME to `cname.vercel-dns.com`)

---

## Backend Deployment (Render)

### 1. Render Configuration

Create `render.yaml` in project root:

```yaml
services:
  - type: web
    name: scan2print-backend
    runtime: node
    repo: https://github.com/yourusername/Scan2Print_V2
    branch: main
    rootDir: backend
    buildCommand: npm ci
    startCommand: node server.js
    envVars:
      - key: NODE_ENV
        value: production
      - key: PORT
        value: "5000"
      - key: MONGO_URI
        sync: false
      - key: JWT_SECRET
        generateValue: true
      - key: QR_SIGNING_SECRET
        generateValue: true
      - key: PUBLIC_APP_URL
        value: https://your-frontend.vercel.app
      - key: FRONTEND_URL
        value: https://your-frontend.vercel.app
      - key: CORS_ORIGIN
        value: https://your-frontend.vercel.app
      - key: SMTP_HOST
        value: smtp.gmail.com
      - key: SMTP_PORT
        value: "587"
      - key: SMTP_SECURE
        value: "false"
      - key: SMTP_USER
        sync: false
      - key: SMTP_PASS
        sync: false
      - key: MAIL_FROM
        value: "Scan2Print <noreply@yourdomain.com>"
      - key: BCRYPT_ROUNDS
        value: "12"
      - key: RATE_LIMIT_MAX
        value: "2000"
      - key: MAX_UPLOAD_BYTES
        value: "26214400"
      - key: MAX_UPLOAD_BATCH_BYTES
        value: "104857600"
      - key: UPLOADS_ROOT
        value: /var/data/uploads
    disk:
      name: uploads
      mountPath: /var/data/uploads
      sizeGB: 10
    healthCheckPath: /api/health
    autoDeploy: true
```

### 2. Persistent Disk for Uploads

**Critical:** The backend requires a persistent disk for file uploads.

- **Mount Path:** `/var/data/uploads`
- **Size:** Minimum 10GB (configure in `render.yaml` under `disk`)
- **Environment Variable:** `UPLOADS_ROOT=/var/data/uploads`

### 3. Deploy Steps

1. Connect GitHub repo to Render
2. Create new Web Service
3. Select `backend` as root directory
4. Add environment variables in Render Dashboard
4. Create persistent disk (Settings → Disks → Add Disk)
5. Deploy

### 4. Post-Deploy Verification

```bash
# Check health endpoint
curl https://your-backend.onrender.com/api/health

# Expected response:
{
  "success": true,
  "status": "ok",
  "database": "connected",
  "timestamp": "2026-..."
}
```

---

## Database Deployment (MongoDB Atlas)

### 1. Create Atlas Cluster

1. Go to [MongoDB Atlas](https://cloud.mongodb.com)
2. Create new project: `scan2print-production`
3. Build Cluster:
   - **Provider:** AWS / GCP / Azure (match Render region)
   - **Region:** Same as Render (e.g., `us-east-1`)
   - **Tier:** M10 or higher (production)
   - **Cluster Name:** `scan2print-prod`

### 2. Database Configuration

```javascript
// Database name: scan2print
// Collections will be auto-created
```

### 3. Network Access

1. Network Access → Add IP Address
2. **Option A (Secure):** Add Render's NAT IPs (get from Render docs)
3. **Option B (Development):** `0.0.0.0/0` (allow all)

### 4. Database User

1. Database Access → Add New Database User
2. Username: `scan2print_app`
3. Password: Generate secure password
4. Privileges: `readWrite` on `scan2print` database

### 5. Connection String

```
mongodb+srv://scan2print_app:<password>@scan2print-prod.xxxxx.mongodb.net/scan2print?retryWrites=true&w=majority
```

**Set as `MONGO_URI` in Render environment variables.**

### 5. Atlas Configuration for Production

- **Backup:** Enable continuous backup (M10+)
- **Monitoring:** Enable alerts for CPU, memory, connections
- **Indexes:** The application creates indexes automatically on first run

---

## File Storage Configuration

### Current Architecture

```
Local Development:     backend/uploads/           (gitignored)
Production (Render):   /var/data/uploads/         (persistent disk)
```

### Required Configuration

**Environment Variable:**
```bash
UPLOADS_ROOT=/var/data/uploads
```

**Disk Mount (Render):**
- Name: `uploads`
- Mount Path: `/var/data/uploads`
- Size: 10GB minimum

### File Structure

```
/var/data/uploads/
├── PRT-ABC123/           # Center-specific directories
│   ├── _system/          # Test files
│   ├── document.pdf
│   ├── document.thumb.png
│   └── _thumbnails/
│       └── document.png
├── PRT-XYZ789/
└── tmp/                  # Temporary uploads
```

### Backup Strategy

1. **Render Disk Snapshots:** Daily automatic snapshots
2. **Manual Backup:** `rsync -av /var/data/uploads/ backup-location/`
3. **Consider S3 Migration:** For multi-instance scaling, migrate to S3-compatible storage

---

## QR Code & URL Configuration

### Critical Production Requirements

The backend **enforces** these validations on startup (see `server.js:35-45`):

```javascript
// QR_SIGNING_SECRET must be 32+ chars, non-placeholder
// PUBLIC_APP_URL must be HTTPS
```

### Configuration for Production

```bash
# Backend .env
PUBLIC_APP_URL=https://scan2print.vercel.app
FRONTEND_URL=https://scan2print.vercel.app
QR_SIGNING_SECRET=<64-char-secure-random>
JWT_SECRET=<64-char-secure-random-different-from-above>
```

### QR Code Flow

1. **Registration:** User registers → `publicUploadUrl(centerCode)` generates permanent URL
2. **QR Generation:** `qrService.createPermanentQr()` creates signed token
3. **Customer Scan:** Customer scans QR → Opens `https://scan2print.vercel.app/s/PRT-CODE?qr=TOKEN`
4. **Validation:** Backend validates QR token via `verifyQrPayload()`
5. **Upload:** Customer uploads → Backend verifies QR token again

### URL Structure

| Environment | Frontend URL | QR URL Pattern |
|-------------|--------------|----------------|
| Development | `http://localhost:4200` | `http://192.168.x.x:4200/s/PRT-CODE?qr=TOKEN` |
| Production  | `https://scan2print.vercel.app` | `https://scan2print.vercel.app/s/PRT-CODE?qr=TOKEN` |

---

## CORS & Security Configuration

### Backend CORS (server.js)

```javascript
const allowedOrigins = allowedBrowserOrigins();
// Includes: CORS_ORIGIN, FRONTEND_URL, publicFrontendUrl(), 'http://localhost:4200'
app.use(cors({ 
  origin(origin, callback) { 
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true); 
    return callback(new Error('CORS origin not allowed')); 
  }, 
  credentials: true 
}));
```

### Required Production Headers (Helmet)

```javascript
app.use(helmet({ 
  crossOriginResourcePolicy: { policy: 'cross-origin' } 
}));
```

### Rate Limiting

| Endpoint | Limit | Window |
|----------|-------|--------|
| General API | 2000 req | 15 min |
| Auth endpoints | 20 req | 15 min |

### Security Checklist

- [ ] `JWT_SECRET` - 64 char random string
- [ ] `QR_SIGNING_SECRET` - 64 char random string, **different** from JWT
- [ ] `PUBLIC_APP_URL` - HTTPS URL
- [ ] `CORS_ORIGIN` - Production frontend URL only
- [ ] `SMTP_*` - Configured for transactional emails
- [ ] `NODE_ENV=production`
- [ ] Helmet CSP headers enabled
- [ ] Rate limiting active

---

## Printer Integration Requirements

### Current Architecture

The printer integration has **two modes**:

| Mode | Description | Production Ready |
|------|-------------|------------------|
| **System Printers** | Windows `pdf-to-printer` / Linux `lpstat` | ❌ Local only |
| **IPP Printers** | Network IPP (Internet Printing Protocol) | ✅ Network |

### For Production Deployment

**Option 1: Local Print Agent (Recommended for small deployments)**
- Run a lightweight print agent on the same network as printers
- Connect via MQTT to backend
- Requires: `MQTT_URL`, `MQTT_PUBLIC_URL`

**Option 2: IPP Network Printers**
- Configure printers with IPP URLs
- Backend prints directly via IPP
- No local agent needed

**Option 3: Cloud Print Service (Future)**
- Not yet implemented

### Configuration

```bash
# If using MQTT print agent
MQTT_URL=mqtts://your-mqtt-broker:8883
MQTT_PUBLIC_URL=mqtts://your-mqtt-broker:8883
MQTT_HTTP_PLUGIN_SECRET=<secure-secret>
```

**Note:** The current `pdf-to-printer` dependency is Windows-specific and **will not work on Render's Linux containers**. For production, use IPP printers or a separate print agent.

---

## Socket.IO & Real-time Configuration

### Current Architecture

```javascript
// server.js
initializeSocket(httpServer);
enableSocketScaling(); // Optional: requires REDIS_URL
```

### Production Scaling

For multi-instance deployments, configure Redis:

```bash
REDIS_URL=redis://:password@redis-host:6379
```

### Render Configuration

1. Add Redis instance (Render Redis or external)
2. Set `REDIS_URL` environment variable
3. Socket.IO will automatically use Redis adapter for cross-node messaging

### Without Redis

Single-instance deployment works without Redis. Real-time events (uploads, printer status) only work within that instance.

---

## Auto File Deletion (Cleanup Service)

### How It Works

1. **Upload Complete:** Document enters `completed` queue
2. **Retention Period:** 5 minutes (configurable via Settings)
3. **DeleteJob Created:** Scheduled for `completedAt + retentionMinutes`
4. **Cron Job:** Runs every 5 seconds (`*/5 * * * * *`)
5. **Cleanup:** Deletes file + database records + notifies UI

### Configuration

```bash
# Settings API allows changing retention per center
# Default: 5 minutes
# Max: 10080 minutes (7 days)
```

### Production Considerations

- **Cron runs every 5 seconds** - Low overhead
- **Delete jobs persisted** - Survives restarts
- **Retry logic** - Up to 5 attempts with exponential backoff
- **Disk space** - Monitor `/var/data/uploads` usage

---

## Deployment Checklist

### Pre-Deployment

- [ ] All tests pass locally (`npm test`, `npm run integration`, `npx playwright test`)
- [ ] `backend/.env.example` updated with production placeholders
- [ ] `vercel.json` created for frontend
- [ ] `render.yaml` created for backend
- [ ] MongoDB Atlas cluster created
- [ ] Environment variables documented
- [ ] SSL certificates configured (Vercel/Render handle automatically)

### Frontend (Vercel)

- [ ] Repository connected to Vercel
- [ ] Build command: `npm run build`
- [ ] Output directory: `dist/Scan2Print/browser`
- [ ] Custom domain configured
- [ ] Environment variables set (if any)

### Backend (Render)

- [ ] Repository connected to Render
- [ ] Root directory: `backend`
- [ ] Build command: `npm ci`
- [ ] Start command: `node server.js`
- [ ] Persistent disk created (10GB, `/var/data/uploads`)
- [ ] All environment variables set in dashboard
- [ ] Health check path: `/api/health`
- [ ] Auto-deploy enabled

### Database (MongoDB Atlas)

- [ ] Cluster created (M10+)
- [ ] Network access configured (Render IPs)
- [ ] Database user created with `readWrite`
- [ ] Connection string added to Render env vars
- [ ] Backups enabled

### Post-Deployment Verification

- [ ] Frontend loads at production URL
- [ ] Backend health check: `GET /api/health` → `{"success":true,"status":"ok"}`
- [ ] Registration flow works
- [ ] QR code generation works
- [ ] Customer upload via QR works
- [ ] Dashboard accessible after login
- [ ] File upload completes
- [ ] Real-time updates work (Socket.IO)
- [ ] Email notifications work
- [ ] Printer status page loads (IPP printers only)

---

## Known Deployment Blockers

| Blocker | Severity | Workaround / Status |
|---------|----------|---------------------|
| **Local printer support (`pdf-to-printer`)** | High | Windows-only binary; won't work on Render Linux. Use IPP printers or separate print agent. |
| **MQTT broker** | Medium | Not included in Render. Use external MQTT (CloudMQTT, EMQX Cloud, or self-hosted). |
| **Redis for Socket.IO scaling** | Low | Optional for single instance. Add Render Redis or external for multi-instance. |
| **File storage on ephemeral filesystem** | High | **Must** configure persistent disk on Render at `/var/data/uploads`. |
| **PUBLIC_APP_URL must be HTTPS** | High | Backend validates on startup. Must set before first deploy. |
| **QR_SIGNING_SECRET must differ from JWT_SECRET** | High | Backend validates on startup. Generate separate secrets. |
| **Large file uploads (100MB batch)** | Medium | Increase Render's body parser limits if needed. |
| **Long-running uploads (6 min timeout)** | Low | Configure load balancer timeouts accordingly. |

---

## Quick Reference: Production Environment Variables

### Backend (Render)

```bash
NODE_ENV=production
PORT=5000
MONGO_URI=mongodb+srv://user:pass@cluster.mongodb.net/scan2print
JWT_SECRET=<64-char-random>
QR_SIGNING_SECRET=<64-char-random-different>
PUBLIC_APP_URL=https://your-frontend.vercel.app
FRONTEND_URL=https://your-frontend.vercel.app
CORS_ORIGIN=https://your-frontend.vercel.app
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=noreply@yourdomain.com
SMTP_PASS=app-password
MAIL_FROM="Scan2Print <noreply@yourdomain.com>"
UPLOADS_ROOT=/var/data/uploads
BCRYPT_ROUNDS=12
RATE_LIMIT_MAX=2000
MAX_UPLOAD_BYTES=26214400
MAX_UPLOAD_BATCH_BYTES=104857600
# Optional
REDIS_URL=redis://...
MQTT_URL=mqtts://...
```

### Frontend (Vercel)

```bash
NODE_ENV=production
```

---

## Support & Monitoring

### Health Endpoints

| Service | Endpoint | Expected |
|---------|----------|----------|
| Backend | `GET /api/health` | `{"success":true,"status":"ok"}` |
| Frontend | `GET /` | HTML page loads |

### Key Logs to Monitor

- `MongoDB connected successfully`
- `Scan2Print retention scheduler started`
- `Socket.IO Redis adapter enabled` (if Redis configured)
- `MQTT connected` (if MQTT configured)

### Alerting Recommendations

- Database connection failures
- High error rates on `/api/print-requests`
- Disk usage > 80% on uploads volume
- Memory/CPU sustained > 80%

---

*This guide covers the complete production deployment of Scan2Print V2. Review each section carefully before deploying to production.*