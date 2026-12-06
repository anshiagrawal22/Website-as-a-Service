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

## 3. Create your `.env`

`backend/.env` is never pushed to GitHub, so everyone creates their own copy from the template:

```powershell
Copy-Item backend\.env.example backend\.env
```

Open `backend/.env` and fill in:

| Setting | What to put |
|---|---|
| `DATABASE_URL` | Leave as `"file:./dev.db"` |
| `JWT_SECRET` | Any long random text (doesn't need to match anyone else's) |
| `APP_URL` | Leave as `"http://localhost:5001"` |
| `VERCEL_TOKEN` | A Vercel token (see step 4) |
| `VERCEL_TEAM_ID` | The Team ID of the Vercel account that token belongs to |
| `GEMINI_API_KEY` | Optional, only needed for the "AI Enhance" button |

Leave everything else as it is.

## 4. Vercel token (for publishing)

Pick one:

- **Shared token (simplest):** get `VERCEL_TOKEN` and `VERCEL_TEAM_ID` from the project owner in a private message. Never commit them or post them in a group chat. All published sites then appear in one Vercel account.
- **Your own token:** create a free Vercel account, then go to **Account Settings → Tokens → Create Token**. Your Team ID is under **Settings → General** in Vercel. Sites you publish go to your own Vercel account.

Without a token everything else still works locally; only the **Publish** button will fail.

## 5. Create the local database with demo data

```powershell
npm run prisma:push --prefix backend
```

```powershell
npm run prisma:seed --prefix backend
```

This creates your own `backend/prisma/dev.db` (also never pushed) with demo sites and a demo login. The login email is in `backend/prisma/seed.ts`; the password is `password123`.

## 6. Run the app

In two separate terminals:

```powershell
npm run backend
```

```powershell
npm run frontend
```

Then open http://localhost:5173.

## Good to know

- After changing `.env`, stop the backend (Ctrl+C) and start it again. It only reads `.env` at startup.
- Each person's database is separate, so sites, products and orders are not shared between machines.
- On a published Vercel page, the cart, contact form and uploaded images only work once the backend is hosted online (for example on Render) and `APP_URL` points to it.
