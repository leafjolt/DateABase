# DateABase

Matchmaking for Trinity University students. Students sign up with a `@trinity.edu` email, build a profile, browse public profiles, and apply to date each other. Accepted applications become matches, and matches can send date requests. Email notifications go out for each request and response.

- Product design: [docs/DESIGN.md](docs/DESIGN.md)
- Technical design: [docs/TECHNICAL_DESIGN.md](docs/TECHNICAL_DESIGN.md)

## Run locally

```bash
cd backend
cp .env.example .env
npm install
npm run seed:dev   # optional fake users (password: password123)
npm run dev        # http://localhost:3000
npm test
```

Without `GMAIL_USER` set, emails are printed to the console instead of sent.

## Stack

Node 22 · Express 5 · EJS (server-rendered) · SQLite (better-sqlite3) · express-session · bcryptjs · multer · Nodemailer (Gmail SMTP). Deploys to Railway with a volume mounted at `/data`.
