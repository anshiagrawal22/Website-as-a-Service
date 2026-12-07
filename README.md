# Nexsite: Website as a Service

A website-builder platform for small businesses. Users sign up, pick a template, edit their site with a live preview, add products and publish it as an online storefront. The project has a React/Vite frontend and an Express/Prisma backend with a PostgreSQL database.

## Features

**Accounts**
- Registration and sign-in with JWT tokens and bcrypt-hashed passwords
- Password reset by email link
- Profile updates
- Each user has their own workspace and can only see and change their own sites

**Templates**
- Seven ready-made templates: fashion boutique, ceramics, creative portfolio, winery, bakery, interior design and photography
- Template previews before choosing one
- Switching template on an existing site while keeping its business details

**Website editor**
- Live preview with desktop, tablet and mobile views
- Editable sections and navigation
- Colour palettes and heading fonts
- Draft saving, and version history with restore

**Business details**
- Business name, contact information and social links
- Logo upload

**Products**
- Add, edit and delete products
- Multiple images per product, with upload and delete
- Categories, stock levels, visibility and sort order

**Publishing**
- Each published site gets its own live URL on Vercel
- Published sites are also served by the backend at `/s/:slug`
- A published site can be moved back to draft

**Storefront**
- Product listing, cart and checkout
- Placing an order records it, reduces stock and emails a confirmation to the customer and an alert to the owner
- Contact form for customer inquiries

**Owner dashboard**
- Order list with status updates
- Inquiry list with status updates

**Plans**
- Pricing page with three plans
- Site and product limits for each plan

**Platform**
- Image storage on local disk or any S3-compatible service (for example Supabase Storage)
- Rate limiting and security headers on the API
- Automated tests for the API, multi-user workspaces and core utilities

## Tech stack and dependencies

| Area | Packages |
| --- | --- |
| Frontend | React 19, React Router 7, Vite 8, TypeScript 5, Tailwind CSS 4, Motion, Lucide icons |
| Backend | Node.js 22, Express 4, TypeScript 5, tsx |
| Database | PostgreSQL 16 with Prisma 6 |
| Auth and security | jsonwebtoken, bcryptjs, helmet, express-rate-limit, cors |
| Uploads | multer, AWS SDK S3 client |
| Email | nodemailer |
| Storefront styling | Tailwind CSS CLI (compiles `backend/public/storefront.css`) |
| Testing | Vitest, Supertest |

## Requirements

- Node.js 22 and npm
- Docker Desktop (runs the local PostgreSQL database)

## Setup

Run these from the project root.

1. Install packages:

   ```powershell
   npm install --prefix backend
   ```

   ```powershell
   npm install --prefix frontend
   ```

2. Start PostgreSQL in Docker. This creates two databases: `waas` for the app and `waas_test` for the tests.

   ```powershell
   docker compose up -d db
   ```

3. Create the backend environment file, then open `backend/.env` and set `JWT_SECRET` to any long random text:

   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```

4. Create the tables and load the templates and pricing plans:

   ```powershell
   npm run prisma:push --prefix backend
   ```

   ```powershell
   npm run prisma:seed --prefix backend
   ```

   The seed clears existing records, so run it only on a new database.

5. Start the backend and the frontend in two terminals:

   ```powershell
   npm run backend
   ```

   ```powershell
   npm run frontend
   ```

   Open `http://localhost:5173`. The API runs on `http://localhost:5001` and its health check is at `/api/health`.

6. Run the tests:

   ```powershell
   npm test --prefix backend
   ```

See [SETUP.md](./SETUP.md) for more detail, including the Vercel token for publishing and email settings.

## Configuration

Backend settings live in `backend/.env` (template: [`backend/.env.example`](./backend/.env.example)).

| Variable | Purpose |
| --- | --- |
| `PORT` | API port, `5001` by default |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Secret used to sign login tokens |
| `JWT_EXPIRES_IN` | How long a login lasts |
| `CORS_ORIGIN` | Frontend address allowed to call the API |
| `APP_URL` | Public address of the backend |
| `FRONTEND_URL` | Public address of the frontend, used in email links |
| `ENCRYPTION_KEY` | Key for encrypting stored secrets |
| `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, `VERCEL_PROJECT_PREFIX` | Publishing sites to Vercel |
| `STORAGE_DRIVER` | `local` or `s3` for uploaded images |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL` | S3-compatible storage, when `STORAGE_DRIVER` is `s3` |
| `MAX_UPLOAD_BYTES` | Largest allowed upload, 5 MB by default |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Outgoing email (printed to the backend console when not set) |

## Scripts

| Command (from the project root) | What it does |
| --- | --- |
| `npm run backend` | Starts the API with auto-reload |
| `npm run frontend` | Starts the Vite dev server |
| `npm run build` | Builds the backend and the frontend |
| `npm start` | Runs the built backend |
| `npm test --prefix backend` | Runs the test suite |
| `npm run lint --prefix frontend` | Type-checks the frontend |
| `npm run build:css --prefix backend` | Rebuilds the storefront stylesheet |

## App pages

- `/`: workspace with your drafts and published sites
- `/templates`: template gallery
- `/manageinfo`: business details
- `/pricing`: plans
- `/s/:slug`: a published storefront


## CI/CD & Production Deployment

Automated validation, security scanning, and production deployments to **Render** (Backend), **Vercel** (Frontend), and **Neon PostgreSQL** are configured in [.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml).

See [DEPLOYMENT.md](DEPLOYMENT.md) for full setup instructions, required GitHub Secrets, environment variables, group branching rules, and rollback procedures.
