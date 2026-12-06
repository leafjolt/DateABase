# DateABase

Matchmaking for Trinity University students. Students sign up with a `@trinity.edu` email, build a profile, browse public profiles, and apply to date each other. Accepted applications become matches, and matches can send date requests. Email notifications go out for each request and response.

- Product design: [docs/DESIGN.md](docs/DESIGN.md)
- Technical design: [docs/TECHNICAL_DESIGN.md](docs/TECHNICAL_DESIGN.md)

**Stack:** Node 22 · Express 5 · EJS (server-rendered) · SQLite (better-sqlite3 v12) · express-session · bcryptjs · multer · Gmail API (HTTPS) for email. Deploys to Railway with a volume mounted at `/data`.

---

## Server setup

All server code lives in `backend/`. Run every command below from that folder.

### 1. Prerequisites
- **Node.js 22 or newer** (`node --version`). Get it from https://nodejs.org (LTS).
- **npm** (comes with Node).
- **Git**.

No separate database server is needed. SQLite is a file that the app creates for you.

### 2. Install
```bash
git clone git@github.com:leafjolt/DateABase.git
cd DateABase/backend
npm install
```

### 3. Configure
Copy the example settings file:

```bash
cp .env.example .env              # macOS / Linux / Git Bash
```
```powershell
Copy-Item .env.example .env       # Windows PowerShell
```

Then edit `.env`:

| Variable | Required? | What it does |
|----------|-----------|--------------|
| `PORT` | No (default `3000`) | Port the server listens on. |
| `NODE_ENV` | No | Set to `production` on a real server. This turns on secure (HTTPS-only) cookies and requires `SESSION_SECRET`. |
| `SESSION_SECRET` | **Yes in production** | Long random string that signs login cookies. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `DATA_DIR` | No (default `./data`) | Folder for the database (`dateabase.db`), login sessions (`sessions.db`), and uploaded pictures (`uploads/`). Use `/data` on Railway. |
| `APP_URL` | Yes for email links | Public base URL, e.g. `http://localhost:3000` or `https://dateabase.up.railway.app`. |
| `CONTACT_EMAIL` | No (default `GMAIL_USER`) | Address shown on the [privacy policy](backend/views/privacy.ejs) (`/privacy`) for questions and deletion requests. |
| `GMAIL_USER` | No | Gmail address that sends notifications. **If this or any `GMAIL_*` value below is blank, emails are printed to the server console instead of sent.** |
| `GMAIL_CLIENT_ID` | To send email | OAuth client ID from Google Cloud (see [Gmail setup](#gmail-setup)). |
| `GMAIL_CLIENT_SECRET` | To send email | OAuth client secret. |
| `GMAIL_REFRESH_TOKEN` | To send email | Refresh token for `GMAIL_USER` with the `gmail.send` scope. |

`.env` is gitignored. Never commit it.

### 4. Run

**Development** (restarts automatically when you edit `.js`, `.ejs`, or `.sql` files):
```bash
npm run dev
```

**Production-style:**
```bash
npm start
```

Open http://localhost:3000. On first start the app creates `DATA_DIR`, builds the tables from `db/schema.sql`, and loads the majors list. This is safe to repeat on every start.

**Optional sample data** (local only, refuses to run when `NODE_ENV=production`):
```bash
npm run seed:dev
```
This creates 6 public profiles. Log in as any of them with password `password123`, e.g. `alex@trinity.edu`, `bea@trinity.edu`, `casey@trinity.edu`, `dana@trinity.edu`, `eli@trinity.edu`, or `fran@trinity.edu`.

**Reset local data:** stop the server and delete the `backend/data/` folder.

### 5. Test
```bash
npm test
```
Runs the integration tests against a throwaway in-memory database. No `.env` is needed.

### npm scripts

| Script | Does |
|--------|------|
| `npm run dev` | Start with auto-reload (nodemon). |
| `npm start` | Start normally. |
| `npm test` | Run tests. |
| `npm run seed:dev` | Add sample users (not in production). |

---

## Deploying to Railway

1. Push this repo to GitHub.
2. On https://railway.app create a project, choose **Deploy from GitHub repo**, and pick `DateABase`.
3. In the service's **Settings**:
   - **Root Directory:** `backend`
   - **Start Command:** `npm start`
   - **Healthcheck Path:** `/healthz`
4. Add a **Volume** to the service mounted at `/data`. Without it, the database and pictures are wiped on every deploy.
5. In **Variables**, set:
   ```
   NODE_ENV=production
   SESSION_SECRET=<long random string>
   DATA_DIR=/data
   APP_URL=https://<your-app>.up.railway.app
   GMAIL_USER=<sender gmail address>
   GMAIL_CLIENT_ID=<oauth client id>
   GMAIL_CLIENT_SECRET=<oauth client secret>
   GMAIL_REFRESH_TOKEN=<refresh token>
   ```
   Railway sets `PORT` itself.
6. Under **Networking**, click **Generate Domain**, then set `APP_URL` to that domain.
7. Deploy. Visit `https://<your-app>.up.railway.app/healthz`; it should say `ok`.
8. Point the campus QR codes at `APP_URL`.

Every push to `main` redeploys automatically. The data on the volume is kept between deploys.

### Gmail setup
Email goes out through the **Gmail API over HTTPS**, not SMTP. Railway blocks outgoing SMTP on its Free, Trial and Hobby plans, so `smtp.gmail.com` just times out there. This is one-time setup, about 10 minutes. Do every step while signed in as the sender Gmail account.

1. **Create a Google Cloud project.** Go to https://console.cloud.google.com, open the project picker, choose **New project**, and name it `DateABase`.
2. **Enable the Gmail API.** Go to **APIs & Services → Library**, search for "Gmail API", and click **Enable**.
3. **Set up the consent screen.** Go to **Google Auth Platform** (also listed as **OAuth consent screen**) and click **Get started**.
   - App name: `DateABase`. Support email: the sender address.
   - Audience: **External**. Contact email: the sender address. Agree and click **Create**.
4. **Publish the app.** Go to **Audience** and click **Publish app**, then confirm, so the status reads **In production**. Skip verification: you're the only one who signs in. If you leave it in **Testing**, the refresh token stops working after 7 days.
5. **Create OAuth credentials.** Go to **Clients → Create client**.
   - Application type: **Web application**.
   - Authorized redirect URI: `https://developers.google.com/oauthplayground`.
   - Click **Create**, then copy the **Client ID** and **Client secret**.
6. **Get a refresh token.** Open https://developers.google.com/oauthplayground.
   - Click the gear icon (top right), tick **Use your own OAuth credentials**, and paste in the client ID and secret.
   - In **Step 1**, type `https://www.googleapis.com/auth/gmail.send` in the box at the bottom and click **Authorize APIs**.
   - Sign in as the sender account. On "Google hasn't verified this app", click **Advanced → Go to DateABase (unsafe)**, then **Continue**. It's your own app, so this warning is expected.
   - In **Step 2**, click **Exchange authorization code for tokens** and copy the **Refresh token**.
7. **Set the Railway variables** (and local `.env`, to test from your machine):
   - Set `GMAIL_USER`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_REFRESH_TOKEN`.
   - Delete the old `GMAIL_APP_PASSWORD` if it's there.

   On startup the logs should say `[mail] sending via Gmail API as <address>`.

Gmail allows about 500 emails per day, which is plenty for this project.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `SESSION_SECRET must be set in production` on startup | Set `SESSION_SECRET` in `.env` or the Railway variables. |
| Crash or `Segmentation fault` when the server starts | Make sure `better-sqlite3` is v12 (`npm ls better-sqlite3`). v13.2 crashes on Node 22.13. Run `npm install` again so the package lock is respected. |
| `EADDRINUSE` | Something else is using port 3000. Stop it or set `PORT=3001`. |
| Logged out immediately on a deployed site | `NODE_ENV=production` needs HTTPS. Use the Railway `https://` domain, not plain `http://`. |
| No emails arrive | Check the server logs. `[mail] Gmail API not configured` means a `GMAIL_*` variable is blank. `[mail] failed: ...` shows Google's error (see the next rows). |
| `[mail] failed: Gmail token refresh failed (400): invalid_grant` | The refresh token expired or was revoked. Usually the consent screen is still in **Testing**: publish it, then redo step 6 of [Gmail setup](#gmail-setup). |
| `[mail] failed: Gmail send failed (403)` | The Gmail API isn't enabled in the project, or the token lacks the `gmail.send` scope. Redo steps 2 and 6. |
| `[mail] failed: Connection timeout` | Old SMTP build. Deploy the current code, which uses HTTPS. |
| "Too many attempts" on login or signup | Rate limit: 10 tries per 15 minutes per IP (5 for "forgot password" and "send a new link"). Wait or restart the server locally. |
| Verification or reset email never arrives locally | Without Gmail configured, the email (with its link) is printed in the server console as `[mail:dev]`. The link uses `APP_URL`, so set it to your local address. |
| Data disappeared after a Railway deploy | The volume isn't mounted at `/data`, or `DATA_DIR` isn't `/data`. |
