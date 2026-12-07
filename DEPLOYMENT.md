# Nexsite — Production Deployment & CI/CD Guide

This guide covers end-to-end cloud deployment for **Nexsite (Website-as-a-Service)** using **GitHub Actions**, **Neon PostgreSQL**, **Render** (Backend), and **Vercel** (Frontend + User-Generated Storefronts).

---

## 1. Neon Cloud PostgreSQL Setup

1. Create a free project at https://neon.tech.
2. Create separate databases/branches for **development**, **testing**, and **production**.
3. Copy the pooled connection string (`?sslmode=require`) for **production**:
   - `DATABASE_URL="postgresql://USER:PASSWORD@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require"`
4. **Initial Migration / Baseline:**
   - Never run `prisma migrate reset` or `prisma db seed` against production.
   - Generate and apply migrations locally against a dev/staging DB first:
     ```bash
     npx --prefix backend prisma migrate dev --name init
     ```
   - In production, Render's `startCommand` runs `npx prisma migrate deploy && npm start`.

---

## 2. Render Backend Setup

1. In Render Dashboard → **New Web Service** (or import `render.yaml`).
2. **Root Directory:** `backend`
3. **Runtime:** Node (`22`)
4. **Build Command:** `npm ci --include=dev && npx prisma generate && npm run build`
5. **Start Command:** `npx prisma migrate deploy && npm start`
6. **Health Check Path:** `/api/ready`
7. **Auto-Deploy:** **Disabled** (`autoDeploy: false` in `render.yaml` so GitHub Actions is the sole deployment controller).
8. **Environment Variables on Render:**
   - `NODE_ENV=production`
   - `PORT=5001`
   - `DATABASE_URL` (Neon pooled URL with `sslmode=require`)
   - `JWT_SECRET` (strong random 32+ char secret)
   - `ENCRYPTION_KEY` (strong random 32+ char secret for AES-256-GCM payment keys)
   - `JWT_EXPIRES_IN=7d`
   - `CORS_ORIGIN=https://<your-frontend>.vercel.app`
   - `APP_URL=https://<your-backend>.onrender.com`
   - `FRONTEND_URL=https://<your-frontend>.vercel.app`
   - `VERCEL_TOKEN` (for Workflow B: deploying user-generated storefronts)
   - `VERCEL_PROJECT_PREFIX=waas`
   - `STORAGE_DRIVER=s3` + `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`
   - Optional: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `GEMINI_API_KEY`

---

## 3. Vercel Frontend Setup

1. In Vercel Dashboard → **Add New Project** → import repository.
2. **Framework Preset:** `Vite`
3. **Root Directory:** `frontend`
4. **Install Command:** `npm ci`
5. **Build Command:** `npm run build`
6. **Output Directory:** `dist`
7. **Git Auto-Deploy:** Disabled via `frontend/vercel.json` (`"git": { "deploymentEnabled": false }`) so GitHub Actions deploys prebuilt artifacts after backend readiness passes.
8. **Environment Variables on Vercel:**
   - `VITE_API_URL=https://<your-backend>.onrender.com`
   - *(Never put `DATABASE_URL`, `JWT_SECRET`, `ENCRYPTION_KEY`, or `VERCEL_TOKEN` in frontend env vars.)*

---

## 4. GitHub Repository Secrets & Variables

Configure under **Settings → Environments → `production`** (and/or **Repository Secrets**):

| Name | Type | Description |
| --- | --- | --- |
| `RENDER_API_KEY` | Secret | Render API key for triggering & polling deploys |
| `RENDER_SERVICE_ID` | Secret | Render Web Service ID (`srv-...`) |
| `VERCEL_TOKEN` | Secret | Vercel Personal/Team Token |
| `VERCEL_ORG_ID` | Secret | Vercel Team/User ID (`team_...` or `user_...`) |
| `VERCEL_PROJECT_ID` | Secret | Vercel Frontend Project ID (`prj_...`) |
| `RENDER_BACKEND_URL` | Variable (optional) | Override URL if using a custom Render domain |

---

## 5. Group Collaboration Workflow

- **`main`**: Production-ready code only. Protected branch.
- **`develop`**: Integration branch for combining team features.
- **`feature/<name>`**: Individual feature branches.
- **`fix/<name>`**: Bug fix branches.

Recommended GitHub Branch Protection on `main`:
1. Require a pull request before merging.
2. Require status checks to pass (`Validate, Test, Scan & Build`, `Stage 5d — CodeQL SAST`).
3. Do not allow force pushes or deletions.
4. Restrict `production` environment deployments to `main`.

---

## 6. Rollback & Recovery

- **Render Rollback:** Render Dashboard → Service → **Events / Deploys** → select previous `live` deploy → **Rollback to this deploy**.
- **Vercel Rollback:** Vercel Dashboard → Project → **Deployments** → `...` on previous production deployment → **Instant Rollback**.
- **Database Recovery:** Use Neon's **Point-in-Time Restore (PITR)** / branching to recover from accidental data loss. Never run destructive down-migrations automatically in CI.
