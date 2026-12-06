# Local Setup

Steps for running the project on your own machine. Only the `backend` folder needs an `.env` file; the frontend needs none.

## 1. Get the latest code

```powershell
git pull origin main
```

## 2. Install packages

Run from the project root:

```powershell
npm install --prefix backend
```

```powershell
npm install --prefix frontend
```

## 3. Start the database (PostgreSQL in Docker)

Install and open [Docker Desktop](https://www.docker.com/products/docker-desktop/), then run this from the project root:

```powershell
docker compose up -d db
```

This starts PostgreSQL on `localhost:5432` with two databases: `waas` for the app and `waas_test` for the automated tests. Your data is kept in a Docker volume, so it survives restarts. The database starts again on its own whenever Docker Desktop is running.

## 4. Create your `.env`

`backend/.env` is never pushed to GitHub, so everyone creates their own copy from the template:

```powershell
Copy-Item backend\.env.example backend\.env
```

Open `backend/.env` and fill in:

| Setting | What to put |
|---|---|
| `DATABASE_URL` | Leave as `"postgresql://postgres:postgres@localhost:5432/waas?schema=public"` (matches the Docker database) |
| `JWT_SECRET` | Any long random text (doesn't need to match anyone else's) |
| `APP_URL` | Leave as `"http://localhost:5001"` |
| `VERCEL_TOKEN` | A Vercel token (see step 5) |
| `VERCEL_TEAM_ID` | The Team ID of the Vercel account that token belongs to |
| `GEMINI_API_KEY` | Optional, only needed for the "AI Enhance" button |

Leave everything else as it is.

## 5. Vercel token (for publishing)

Pick one:

- **Shared token (simplest):** get `VERCEL_TOKEN` and `VERCEL_TEAM_ID` from the project owner in a private message. Never commit them or post them in a group chat. All published sites then appear in one Vercel account.
- **Your own token:** create a free Vercel account, then go to **Account Settings → Tokens → Create Token**. Your Team ID is under **Settings → General** in Vercel. Sites you publish go to your own Vercel account.

Without a token everything else still works locally; only the **Publish** button will fail. To publish locally only (no Vercel upload), set `SKIP_VERCEL_DEPLOY="true"`.

## 6. Create the tables and demo data

```powershell
npm run prisma:push --prefix backend
```

```powershell
npm run prisma:seed --prefix backend
```

This creates the tables in your Docker database and fills them with demo sites and a demo login. The login email is in `backend/prisma/seed.ts`; the password is `password123`. Running the seed again resets the demo data.

Your old SQLite `backend/prisma/dev.db` is no longer used; sites you made there are not copied over.

## 7. Run the app

In two separate terminals:

```powershell
npm run backend
```

```powershell
npm run frontend
```

Then open http://localhost:5173.

## 8. Run the automated tests

```powershell
npm test --prefix backend
```

The API tests use the separate `waas_test` database (it is reloaded with the demo data on every run), so they never touch your own data and never publish to Vercel. If the Docker database isn't running, they are skipped.

## Emails

Order confirmations, new-order and new-inquiry alerts for the owner, and password reset links are sent by email. Without the `SMTP_*` settings in `.env`, nothing is sent; the email is printed in the backend terminal instead, which is enough for local testing.

## Changing storefront styles

Published storefronts use a pre-built stylesheet, `backend/public/storefront.css`. After adding or changing Tailwind classes in `backend/src/utils/storefrontRenderer.ts`, rebuild it:

```powershell
npm run build:css --prefix backend
```

Colours that come from a site's theme must use the CSS variables (for example `text-[var(--text)]`, `border-[var(--border)]`, `bg-[var(--primary)]`), not `${...}` inside a class name: the stylesheet is built in advance, so it can't contain classes made from each site's own colours.

## Good to know

- After changing `.env`, stop the backend (Ctrl+C) and start it again. It only reads `.env` at startup.
- Each person's database is separate, so sites, products and orders are not shared between machines.
- To stop the database: `docker compose stop db`. To delete it and all its data: `docker compose down -v`.
- On a published Vercel page, the cart, contact form and uploaded images only work once the backend is hosted online (for example on Render) and `APP_URL` points to it.
