# DateABase

Matchmaking for Trinity University students. Students sign up with a `@trinity.edu` email, build a profile, browse public profiles, and apply to date each other. Accepted applications become matches, and matches can send date requests. Email notifications go out for each request and response.

- Product design: [docs/DESIGN.md](docs/DESIGN.md)
- Technical design: [docs/TECHNICAL_DESIGN.md](docs/TECHNICAL_DESIGN.md)

**Stack:** Node 22 · Express 5 · EJS (server-rendered) · SQLite (better-sqlite3 v12) · express-session · bcryptjs · multer · Nodemailer (Gmail SMTP). Deploys to Railway with a volume mounted at `/data`.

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
| `GMAIL_USER` | No | Gmail address that sends notifications. **If blank, emails are printed to the server console instead of sent.** |
| `GMAIL_APP_PASSWORD` | With `GMAIL_USER` | 16-character Gmail app password (see [Gmail setup](#gmail-setup)). |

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
   GMAIL_APP_PASSWORD=<app password>
   ```
   Railway sets `PORT` itself.
6. Under **Networking**, click **Generate Domain**, then set `APP_URL` to that domain.
7. Deploy. Visit `https://<your-app>.up.railway.app/healthz`; it should say `ok`.
8. Point the campus QR codes at `APP_URL`.

Every push to `main` redeploys automatically. The data on the volume is kept between deploys.

### Gmail setup
1. Create a Gmail account just for the app.
2. Turn on **2-Step Verification** (Google Account → Security).
3. Go to Google Account → Security → **App passwords**, create one named "DateABase", and copy the 16-character password.
4. Put the address in `GMAIL_USER` and the app password in `GMAIL_APP_PASSWORD`.

Gmail allows about 500 emails per day, which is plenty for this project.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `SESSION_SECRET must be set in production` on startup | Set `SESSION_SECRET` in `.env` or the Railway variables. |
| Crash or `Segmentation fault` when the server starts | Make sure `better-sqlite3` is v12 (`npm ls better-sqlite3`). v13.2 crashes on Node 22.13. Run `npm install` again so the package lock is respected. |
| `EADDRINUSE` | Something else is using port 3000. Stop it or set `PORT=3001`. |
| Logged out immediately on a deployed site | `NODE_ENV=production` needs HTTPS. Use the Railway `https://` domain, not plain `http://`. |
| No emails arrive | Check the server logs for `[mail] failed`. Confirm the app password and that 2-Step Verification is on. With `GMAIL_USER` blank, emails only appear in the console. |
| "Too many attempts" on login or signup | Rate limit: 10 tries per 15 minutes per IP. Wait or restart the server locally. |
| Data disappeared after a Railway deploy | The volume isn't mounted at `/data`, or `DATA_DIR` isn't `/data`. |
