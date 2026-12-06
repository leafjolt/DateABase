# DateABase: Technical Design Doc

> **Status:** v1 implemented (2026-12-04). Update as decisions change.
> **Last updated:** 2026-12-04
> **Companion doc:** [DESIGN.md](DESIGN.md)

This doc covers **how** DateABase is built: architecture, data model, routes, and how each feature is implemented. Feature numbers (F1–F10) refer to [DESIGN.md §6](DESIGN.md#6-features).

---

## 1. Architecture Overview
A single server-rendered Node.js app. There is no separate frontend and no JSON API.

```
 Phone/browser
      │  HTTPS (Railway edge)
      ▼
 ┌───────────────────────────── Railway service ─────────────────────────────┐
 │  Express 5 app                                                             │
 │   ├─ middleware: helmet, sessions, CSRF, rate limit, locals                │
 │   ├─ routes/*  ──►  services/*  ──►  db (better-sqlite3, sync)             │
 │   ├─ views/*.ejs (server-rendered HTML)                                    │
 │   ├─ multer ──► /data/uploads/*.jpg|png|webp                               │
 │   └─ mailer (Gmail API) ──────────────────────────────►  Gmail API (HTTPS) │
 │                                                                            │
 │  Volume mounted at /data:  dateabase.db, sessions.db, uploads/             │
 └────────────────────────────────────────────────────────────────────────────┘
```

- **Request flow:** route handler → validate input → service function runs SQL (inside a transaction when it makes several writes) → render an EJS view or redirect (Post/Redirect/Get) with a flash message.
- **Emails** are sent *after* the DB transaction commits, without blocking the response (fire-and-forget with error logging).

## 2. Tech Stack
| Layer | Choice | Notes |
|-------|--------|-------|
| Runtime | Node.js 22 LTS | `engines` field in package.json |
| Web framework | Express 5 | Already installed |
| Templates | EJS + `express-ejs-layouts` | One shared layout with nav |
| Styling | Pico.css (CDN) + small `public/css/app.css` | Mobile-friendly with no build step |
| Database | SQLite via `better-sqlite3` **v12** | WAL mode, foreign keys on. v13.2 segfaults on Node 22.13/Windows when opening a DB, so we pinned v12. |
| Sessions | `express-session` + `better-sqlite3-session-store` | Sessions survive restarts. The store is passed into `createApp` so tests can use `MemoryStore` (the SQLite store always starts a cleanup timer, ignoring `clear: false`). |
| Passwords | `bcryptjs` (cost 12) | Already installed |
| Uploads | `multer` (disk storage) | 5 MB limit, MIME + extension allowlist |
| Email | Gmail REST API over HTTPS (OAuth refresh token); `nodemailer` only builds the MIME message | Railway blocks SMTP on non-Pro plans |
| Security | `helmet`, `express-rate-limit`, custom CSRF token | |
| Config | `dotenv` | Local only; Railway injects env vars |
| Dev | `nodemon` | `npm run dev` |
| Tests | `node:test` + `supertest` | In-memory SQLite |
| Hosting | Railway (Nixpacks), volume at `/data` | Deploys on push to `main` |

## 3. Repository Layout
```
DateABase/
├── docs/
│   ├── DESIGN.md
│   └── TECHNICAL_DESIGN.md
└── backend/
    ├── package.json
    ├── .env.example
    ├── index.js                 # entry: load config, open DB, start server
    ├── app.js                   # builds the Express app (exported for tests)
    ├── config.js                # reads and validates env vars
    ├── db/
    │   ├── index.js             # opens the DB, pragmas, runs schema + seeds
    │   ├── schema.sql           # CREATE TABLE/INDEX IF NOT EXISTS ...
    │   └── seeds/
    │       ├── majors.js        # Trinity majors list (idempotent insert)
    │       └── devUsers.js      # fake users for local dev only
    ├── middleware/
    │   ├── auth.js              # loadUser, requireLogin, requireLoggedOut, requireCompleteProfile
    │   ├── csrf.js
    │   ├── flash.js
    │   └── upload.js            # multer config
    ├── services/                # all SQL lives here
    │   ├── users.js
    │   ├── profiles.js
    │   ├── questions.js
    │   ├── browse.js
    │   ├── applications.js
    │   ├── matches.js
    │   ├── dates.js
    │   └── mailer.js
    ├── routes/
    │   ├── auth.js
    │   ├── browse.js
    │   ├── profile.js
    │   ├── applications.js
    │   ├── matches.js
    │   ├── dates.js
    │   ├── settings.js
    │   ├── pages.js             # static pages (/privacy)
    │   └── uploads.js
    ├── lib/
    │   ├── validate.js          # small validation helpers
    │   └── time.js              # Central Time ↔ UTC helpers
    ├── views/
    │   ├── layout.ejs
    │   ├── partials/ (nav, flash, profileCard, pagination, errors)
    │   ├── landing.ejs, signup.ejs, login.ejs
    │   ├── browse.ejs, profile.ejs, profileEdit.ejs, apply.ejs
    │   ├── inbox.ejs, sent.ejs, application.ejs
    │   ├── matches.ejs, dates.ejs, dateNew.ejs
    │   ├── settings.ejs, 404.ejs, 500.ejs
    │   └── emails/ (one .ejs per email type)
    ├── public/
    │   ├── css/app.css
    │   ├── img/default-avatar.png
    │   └── robots.txt           # Disallow: /
    └── test/
        └── *.test.js
```

## 4. Data Model

### 4.1 Conventions
- Table names follow the proposal (`User`, `Question`, `Answer`, `Application`, `Date`), plus three supporting tables: `Major`, `UserMajor`, `UserInterest`.
- Timestamps are ISO-8601 UTC strings (`TEXT`), set with `strftime('%Y-%m-%dT%H:%M:%fZ','now')`.
- Booleans are `INTEGER` 0/1 with a `CHECK`. Enums are `TEXT` with a `CHECK`.
- `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;` are set on every connection.
- Nothing is hard-deleted, so foreign keys use the default `NO ACTION` (deletes would fail loudly).

### 4.2 Schema (`db/schema.sql`)
```sql
CREATE TABLE IF NOT EXISTS Major (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS User (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE
                CHECK (email LIKE '%_@trinity.edu'),
  firstName     TEXT NOT NULL CHECK (length(firstName) BETWEEN 1 AND 50),
  lastName      TEXT NOT NULL CHECK (length(lastName)  BETWEEN 1 AND 50),
  passwordHash  TEXT NOT NULL,
  pictureUrl    TEXT,                                   -- '/uploads/<file>'
  year          INTEGER,                                -- graduation year
  gender        TEXT CHECK (gender IN ('man','woman','nonbinary','other')),
  pronouns      TEXT CHECK (pronouns IS NULL OR length(pronouns) <= 30),
  bio           TEXT CHECK (bio IS NULL OR length(bio) <= 500),
  isPublic      INTEGER NOT NULL DEFAULT 0 CHECK (isPublic IN (0,1)),
  isActive      INTEGER NOT NULL DEFAULT 1 CHECK (isActive IN (0,1)),
  deactivatedAt TEXT,
  createdAt     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updatedAt     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS UserMajor (           -- 1 or 2 per user (enforced in app)
  user_id   INTEGER NOT NULL REFERENCES User(id),
  major_id  INTEGER NOT NULL REFERENCES Major(id),
  PRIMARY KEY (user_id, major_id)
);

CREATE TABLE IF NOT EXISTS UserInterest (        -- "interested in" multi-select
  user_id  INTEGER NOT NULL REFERENCES User(id),
  gender   TEXT NOT NULL CHECK (gender IN ('man','woman','nonbinary','other')),
  PRIMARY KEY (user_id, gender)
);

CREATE TABLE IF NOT EXISTS Question (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES User(id),
  question    TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 200),
  position    INTEGER NOT NULL DEFAULT 0,
  archivedAt  TEXT,                               -- NULL = active
  createdAt   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS Application (
  id            INTEGER PRIMARY KEY,
  submitter_id  INTEGER NOT NULL REFERENCES User(id),
  recipient_id  INTEGER NOT NULL REFERENCES User(id),
  message       TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 1000),
  response      TEXT NOT NULL DEFAULT 'not responded'
                CHECK (response IN ('accepted','denied','not responded')),
  createdAt     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  respondedAt   TEXT,
  UNIQUE (submitter_id, recipient_id),            -- one per directed pair, ever
  CHECK (submitter_id <> recipient_id)
);

CREATE TABLE IF NOT EXISTS Answer (
  id              INTEGER PRIMARY KEY,
  question_id     INTEGER NOT NULL REFERENCES Question(id),
  application_id  INTEGER NOT NULL REFERENCES Application(id),
  answer          TEXT NOT NULL CHECK (length(answer) BETWEEN 1 AND 1000),
  UNIQUE (application_id, question_id)
);

CREATE TABLE IF NOT EXISTS "Date" (
  id            INTEGER PRIMARY KEY,
  submitter_id  INTEGER NOT NULL REFERENCES User(id),
  recipient_id  INTEGER NOT NULL REFERENCES User(id),
  time          TEXT NOT NULL,                    -- UTC ISO-8601
  info          TEXT NOT NULL CHECK (length(info) BETWEEN 1 AND 500),
  response      TEXT NOT NULL DEFAULT 'not responded'
                CHECK (response IN ('accepted','denied','not responded','cancelled')),
  createdAt     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  respondedAt   TEXT,
  CHECK (submitter_id <> recipient_id)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_user_browse     ON User(isActive, isPublic, updatedAt DESC);
CREATE INDEX IF NOT EXISTS idx_usermajor_major ON UserMajor(major_id);
CREATE INDEX IF NOT EXISTS idx_question_user   ON Question(user_id, archivedAt, position);
CREATE INDEX IF NOT EXISTS idx_app_recipient   ON Application(recipient_id, response);
CREATE INDEX IF NOT EXISTS idx_answer_app      ON Answer(application_id);
CREATE INDEX IF NOT EXISTS idx_date_recipient  ON "Date"(recipient_id, response);
CREATE INDEX IF NOT EXISTS idx_date_submitter  ON "Date"(submitter_id, response);
-- At most one pending date request per direction per pair:
CREATE UNIQUE INDEX IF NOT EXISTS uq_date_pending
  ON "Date"(submitter_id, recipient_id) WHERE response = 'not responded';
```

**Added 2026-12-06** (see `schema.sql` for the full definitions):
- `User.emailVerifiedAt` (NULL until verified) and `User.passwordChangedAt` (sessions that logged in earlier are signed out).
- `EmailToken(id, user_id, purpose 'verify'|'reset', tokenHash UNIQUE, expiresAt, usedAt, createdAt)`.
- **Migrations:** `schema.sql` only creates missing tables, so `db/index.js` `migrate()` runs on every start and adds missing `User` columns with `ALTER TABLE`. When it adds `emailVerifiedAt`, it sets it to `createdAt` for every existing user (grandfathered as verified).

### 4.3 Relationships
```
Major 1───* UserMajor *───1 User
User  1───* UserInterest
User  1───* Question
User  1───* Application (submitter)    User 1───* Application (recipient)
Application 1───* Answer *───1 Question
User  1───* Date (submitter)           User 1───* Date (recipient)
```

### 4.4 Changes from the original proposal
| Change | Why |
|--------|-----|
| Added `gender`, `pronouns`, `bio`, `isActive`, `deactivatedAt`, timestamps to `User` | New profile fields; deactivation instead of deletion |
| `major` string → `Major` + `UserMajor` tables | Fixed list, up to 2 majors, clean filtering |
| New `UserInterest` table | Multi-select "interested in" |
| Added `position`, `archivedAt` to `Question` | Ordering; never hard-delete |
| Added `'cancelled'` to `Date.response` | Senders can cancel pending requests |
| Added `createdAt` / `respondedAt` | Sorting, display, and "matched on" dates |

### 4.5 Key derived concepts (SQL)
**Active, visible user:** `isActive = 1` (plus `isPublic = 1` for browse).

**Profile complete:**
```sql
SELECT u.pictureUrl IS NOT NULL AND u.year IS NOT NULL AND u.gender IS NOT NULL
       AND EXISTS (SELECT 1 FROM UserMajor m WHERE m.user_id = u.id) AS complete
FROM User u WHERE u.id = ?;
```

**Matched pair (A, B):**
```sql
SELECT EXISTS (
  SELECT 1 FROM Application
  WHERE response = 'accepted'
    AND ((submitter_id = :a AND recipient_id = :b) OR (submitter_id = :b AND recipient_id = :a))
) AS matched;
```

## 5. Routes
All state-changing routes are `POST` and require a CSRF token. Every `POST` ends with a redirect (PRG pattern).

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/` | any | Landing (logged out) or Browse (logged in) |
| GET/POST | `/signup` | logged out | Create account |
| GET/POST | `/login` | logged out | Log in (+ reactivate) |
| POST | `/logout` | login | Destroy session |
| GET | `/verify` | login (unverified) | "Check your email" page |
| POST | `/verify/resend` | login (unverified) | Send a new verification link |
| GET | `/verify/:token` | any | Verify email |
| GET/POST | `/forgot` | any | Request a password reset link |
| GET/POST | `/reset/:token` | any | Set a new password |
| GET | `/privacy` | any | Privacy Policy (`routes/pages.js`, `views/privacy.ejs`; contact address from `CONTACT_EMAIL`, falling back to `GMAIL_USER`) |
| GET | `/users/:id` | login | View profile (visibility rules) |
| GET | `/profile/edit` | login | Edit profile + questions |
| POST | `/profile` | login | Save profile fields |
| POST | `/profile/picture` | login | Upload picture (multipart) |
| POST | `/profile/visibility` | login | Toggle public |
| POST | `/profile/questions` | login | Add question |
| POST | `/profile/questions/:id` | login (owner) | Edit question (archive + insert) |
| POST | `/profile/questions/:id/archive` | login (owner) | Delete (archive) question |
| POST | `/profile/questions/:id/move` | login (owner) | Move up/down (`dir=up|down`) |
| GET | `/users/:id/apply` | login + complete | Apply form |
| POST | `/users/:id/apply` | login + complete | Submit application |
| GET | `/applications/inbox` | login | Received applications |
| GET | `/applications/sent` | login | Sent applications |
| GET | `/applications/:id` | login (party) | Application detail |
| POST | `/applications/:id/respond` | login (recipient) | `response=accepted|denied` |
| GET | `/matches` | login | Matches list |
| GET | `/matches/:userId/dates/new` | login (matched) | Propose date form |
| POST | `/matches/:userId/dates` | login (matched) | Create date request |
| GET | `/dates` | login | Incoming / Outgoing / Upcoming |
| POST | `/dates/:id/respond` | login (recipient) | `response=accepted|denied` |
| POST | `/dates/:id/cancel` | login (submitter) | Cancel pending |
| GET | `/settings` | login | Settings page |
| POST | `/settings/deactivate` | login | Deactivate + logout |
| GET | `/uploads/:file` | login | Serve picture |
| GET | `/healthz` | any | Railway health check |

## 6. Authentication & Sessions (F1)
- **Session store:** `better-sqlite3-session-store` writing to `${DATA_DIR}/sessions.db` (a separate file keeps the project DB clean for grading), with expired-session cleanup every 15 minutes.
- **Cookie:** `httpOnly`, `sameSite: 'lax'`, `secure` in production, `maxAge` 14 days. `app.set('trust proxy', 1)` because Railway terminates TLS.
- **Session data:** `{ userId, authAt, csrfToken, flash }` only. `authAt` is when the session logged in.
- **`loadUser` middleware:** on each request, if `userId` is in the session, load the user. If the user is missing or inactive, or `User.passwordChangedAt` is later than the session's `authAt` (or the session has no `authAt`), regenerate the session (signed out). Sets `res.locals.me` and the pending-count badge.
- **`requireVerifiedEmail` middleware** (right after `loadUser`): a logged-in user with `emailVerifiedAt IS NULL` is redirected to `/verify` from every path except `/verify*`, `/logout`, `/privacy`, `/forgot`, `/reset/*`. The nav shows only *Log out* for them.
- **Signup:** validate → if the email has a *verified* user, show "already exists" → `bcrypt.hash(pw, 12)` → `INSERT INTO User`, or, if the email has an *unverified* user, `users.reclaimUnverified` (overwrite name and hash, set `passwordChangedAt`, which signs out the old sessions) → issue a `verify` token and email it → log in → redirect `/verify`.
- **Email tokens** (`services/tokens.js`, table `EmailToken`):
  - Token = 32 random bytes, base64url, sent only in the email link. The DB stores its SHA-256 hash.
  - `issue()` marks earlier unused tokens of the same purpose as used. `find()` only returns unused, unexpired tokens. `consume()` atomically marks the token used (and any other unused tokens for that user and purpose); a second use fails.
  - TTL: `verify` 24 h, `reset` 1 h.
  - Resend and forgot are limited to one email per user per purpose per minute, plus an IP limit (see Rate limit).
- **Verify:** `GET /verify/:token` → consume → `emailVerifiedAt = COALESCE(emailVerifiedAt, now)`. If the clicker is logged in as that user → `/profile/edit`, else → `/login`. Bad or expired link → 400 page with a link to `/verify`.
- **Forgot / reset:**
  - `POST /forgot` always renders the same "if there's an account…" message.
  - `GET /reset/:token` only renders the form, so link scanners in email clients can't use the token up.
  - `POST /reset/:token` validates the password → hash → re-checks and consumes the token → `users.setPassword` (sets hash, `passwordChangedAt`, and `emailVerifiedAt` if null) → regenerate the session → `/login`.
  - Deactivated accounts can reset (`mailer` `force` option); logging in afterwards reactivates as usual.
- **Login:** look up by email (case-insensitive) → `bcrypt.compare`. If the user is inactive: `UPDATE User SET isActive=1, deactivatedAt=NULL` and flash "Welcome back". Then regenerate the session.
- **Logout:** `req.session.destroy()`, clear the cookie, redirect `/`.
- **Rate limit:** `express-rate-limit` per IP. `POST /login`, `POST /signup`, `POST /reset/:token`: 10 per 15 minutes. `POST /forgot`, `POST /verify/resend`: 5 per 15 minutes.

## 7. Feature Implementation

### F2. Profile — `services/profiles.js`, `routes/profile.js`
- **Save profile** (`POST /profile`): validate year (`currentYear ≤ year ≤ currentYear + 5`), majors (1–2 distinct ids that exist in `Major`), gender, interests (subset of the 4 values), pronouns, and bio. One transaction:
  1. `UPDATE User SET year, gender, pronouns, bio, updatedAt`
  2. `DELETE FROM UserMajor WHERE user_id=?`, then insert the new rows. (Join-table rows are replaced; this is not user data deletion.)
  3. Same for `UserInterest`.
  4. If the profile is no longer complete, `SET isPublic = 0`.
- **Visibility** (`POST /profile/visibility`): turning it on requires the "profile complete" query to be true; otherwise flash an error listing the missing fields.
- **View** (`GET /users/:id`): load the target. Allow if `target.id = me.id`, OR (`target.isActive AND target.isPublic`), OR (`target.isActive` AND an application exists between them in either direction). Otherwise 404. Also computes `alreadyApplied`, `canApply`, and `matched` for the buttons.

### F3. Questions — `services/questions.js`
- **Active questions:** `WHERE user_id=? AND archivedAt IS NULL ORDER BY position, id`.
- **Add:** count active questions; reject if ≥ 5. `position = MAX(position)+1`.
- **Edit:** in a transaction, set `archivedAt = now` on the old row and insert a new row with the same `position`.
- **Archive:** set `archivedAt = now`.
- **Move:** swap `position` with the neighbor, in a transaction.
- **Ownership check:** every mutation includes `AND user_id = :me` in the WHERE clause; 0 rows changed → 404.

### F4. Browse — `services/browse.js`, `routes/browse.js`
`GET /?gender=man&gender=woman&year=2027&major=12&q=sam&page=2`. The query is built from fixed fragments with bound parameters; user input is never concatenated into SQL.

```sql
SELECT u.id, u.firstName, substr(u.lastName,1,1) AS lastInitial, u.year,
       u.pronouns, u.pictureUrl,
       (SELECT group_concat(m.name, ' / ') FROM UserMajor um
          JOIN Major m ON m.id = um.major_id WHERE um.user_id = u.id) AS majors,
       EXISTS (SELECT 1 FROM Application a
               WHERE a.submitter_id = :me AND a.recipient_id = u.id) AS applied
FROM User u
WHERE u.isActive = 1 AND u.isPublic = 1 AND u.id <> :me
  /* if gender[] */ AND u.gender IN (:g1, :g2, ...)
  /* if year[]   */ AND u.year IN (:y1, ...)
  /* if major    */ AND EXISTS (SELECT 1 FROM UserMajor um WHERE um.user_id = u.id AND um.major_id = :major)
  /* if q        */ AND (u.firstName LIKE :q ESCAPE '\' OR u.lastName LIKE :q ESCAPE '\')
ORDER BY u.updatedAt DESC, u.id DESC
LIMIT 24 OFFSET :offset;
```
- A matching `COUNT(*)` query drives pagination. `q` is escaped for `%`, `_`, and `\`, then wrapped in `%…%`.
- The filter form's major dropdown lists all `Major` rows; the year options are the distinct years present among visible users.
- Rendered by `browse.ejs` on the server (satisfies the SSR requirement).

### F5. Applications — `services/applications.js`
- **Apply form** (`GET /users/:id/apply`): `requireCompleteProfile`. The target must be active, public, and not me, and there must be no existing application from me to them. Renders the target's active questions.
- **Submit** (`POST`): re-check every rule (the target's questions may have changed). Require an answer for every *currently active* question id; reject unknown or archived ids. One transaction:
  1. `INSERT INTO Application (submitter_id, recipient_id, message)`. A UNIQUE violation means already applied (flash + redirect).
  2. `INSERT INTO Answer` once per question.
  After commit: `mailer.newApplication(recipient, submitter, appId)`.
- **Inbox:** `WHERE recipient_id = :me` joined to the submitter `WHERE submitter.isActive = 1`, `ORDER BY (response='not responded') DESC, createdAt DESC`.
- **Sent:** `WHERE submitter_id = :me` joined to the recipient `WHERE recipient.isActive = 1`.
- **Detail:** allowed only if `me` is the submitter or recipient and the other party is active. Answers are joined to `Question` (including archived questions) to show the exact question text.
- **Respond:** `UPDATE Application SET response=:r, respondedAt=now WHERE id=:id AND recipient_id=:me AND response='not responded' AND <submitter active>`. 0 rows → error. Then email the submitter.

### F6. Matches — `services/matches.js`
```sql
SELECT other.id, other.firstName, other.lastName, other.email, other.pictureUrl,
       MIN(a.respondedAt) AS matchedAt
FROM Application a
JOIN User other ON other.id = CASE WHEN a.submitter_id = :me THEN a.recipient_id ELSE a.submitter_id END
WHERE a.response = 'accepted'
  AND (a.submitter_id = :me OR a.recipient_id = :me)
  AND other.isActive = 1
GROUP BY other.id
ORDER BY matchedAt DESC;
```
`GROUP BY other.id` turns a two-way acceptance into a single match.

### F7. Date requests — `services/dates.js`, `lib/time.js`
- **Time handling:** the form uses `<input type="datetime-local">`, which is interpreted as `America/Chicago`. `lib/time.js` converts it to UTC with `Intl` (no extra dependency) for storage, and formats UTC back to Central Time for display.
- **Create:** require a match (§4.5), the other party active, `time > now`, and info 1–500 characters. `INSERT`. A violation of the `uq_date_pending` partial unique index means "You already have a pending request to this person." After commit, email the recipient.
- **Respond:** `UPDATE "Date" SET response=:r, respondedAt=now WHERE id=? AND recipient_id=:me AND response='not responded' AND <submitter active>`. Accepting additionally requires `time > now` (otherwise "Expired"). Then email the submitter.
- **Cancel:** `UPDATE ... SET response='cancelled', respondedAt=now WHERE id=? AND submitter_id=:me AND response='not responded'`. No email.
- **Dates page:** three queries — Incoming (`recipient_id=:me`), Outgoing (`submitter_id=:me`), Upcoming (`response='accepted' AND time > now`, either side) — each filtered to active counterparts. A pending request with `time <= now` is labelled "Expired" in the view. Incoming and Outgoing render inside native `<details class="date-section">` elements (no JS, so the CSP is unaffected), closed by default; the `<summary>` shows the count and the number still waiting.

### F8. Image upload — `middleware/upload.js`, `routes/uploads.js`
- `multer.diskStorage` writes to `${DATA_DIR}/uploads`, with filename `${crypto.randomUUID()}.${ext}`.
- `limits: { fileSize: 5 * 1024 * 1024, files: 1 }`.
- `fileFilter`: the MIME type must be one of `image/jpeg`, `image/png`, `image/webp`, and the extension must match. After saving, the first bytes are checked against JPEG/PNG/WebP magic numbers; if they don't match, the file is unlinked and rejected.
- On success: `UPDATE User SET pictureUrl='/uploads/<file>', updatedAt=now`. The previous file is left on disk (nothing is hard-deleted; disk use is small).
- **Serving:** `GET /uploads/:file` behind `requireLogin`, and only if the viewer may see the profile that currently uses this picture (same rules as F2; replaced pictures are no longer served). The filename must match `^[0-9a-f-]{36}\.(jpg|png|webp)$` (prevents path traversal), then `res.sendFile` with cache headers.
- The multipart form posts to a separate route, so the CSRF token is sent as a hidden field and multer runs before the CSRF check on that route.

### F9. Email — `services/mailer.js`
- Transport: the Gmail REST API over HTTPS. Railway blocks outbound SMTP on Free/Trial/Hobby plans, so SMTP timed out in production.
  - Nodemailer's `streamTransport` builds the raw MIME message.
  - An access token comes from `POST https://oauth2.googleapis.com/token` with `grant_type=refresh_token` and is cached in memory until a minute before it expires (or until a 401).
  - The message goes to `POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send` as `{ raw: <base64url> }`.
  - Uses the built-in `fetch` with a 15 s timeout, and needs no extra packages.
  - Settings: `GMAIL_USER`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` (scope `gmail.send`).
- One function per event (`newApplication`, `applicationResponded`, `newDate`, `dateResponded`, `verifyEmail`, `passwordReset`). Each renders `views/emails/<type>.ejs` to HTML with a plain-text fallback, and links use `APP_URL`.
- **Spam-filter guidelines** for email content (keep these when adding emails):
  - Every email is a full HTML document (`_wrap_start` / `_wrap_end`, `<title>` = subject) with a matching plain-text part from `htmlToText` (links as `text: url`).
  - Plain, specific subjects that name DateABase, with no `!`, all caps, or hype.
  - Several sentences of real text around one or two links; no images and no hidden text.
  - The footer says why the person got the email, what DateABase is, and how to stop emails (deactivate in Settings), and links the privacy policy.
  - Verify and reset emails also show the raw link.
- Called after the DB commit with `mailer.x(...).catch(err => console.error(...))`. It is never awaited in the request path.
- Skipped if the recipient is inactive.
- If any `GMAIL_*` setting is unset (local dev/tests), the mailer logs the email to the console instead of sending. Startup logs which mode is active.

### F10. Deactivation — `routes/settings.js`
- `POST /settings/deactivate` (with a confirm checkbox): `UPDATE User SET isActive=0, deactivatedAt=now WHERE id=:me`, then destroy the session and redirect to `/` with a flash.
- Hiding is done by the `isActive = 1` filters in every query above (browse, profile view, inbox, sent, detail, matches, dates, respond).
- Reactivation happens on login (§6).

## 8. Frontend (Server-Rendered)
- `layout.ejs` holds the `<head>` (Pico.css, `app.css`, `<meta name="robots" content="noindex">`, viewport meta), the nav partial, the flash partial, and `<%- body %>`.
- Forms are plain HTML `<form method="post">`. On validation errors the route re-renders the form with `errors` and the previous `values` (no redirect).
- Small inline JS only for: confirm dialogs (deactivate, deny) and a live character counter. The site is fully functional without JS.
- Mobile-first: single-column cards under 600px, a grid above that.
- All output uses `<%= %>` (escaped). `<%- %>` is used only for trusted partials and the layout body.

## 9. Security Considerations
| Threat | Mitigation |
|--------|------------|
| SQL injection | Prepared statements only. Dynamic browse SQL is built from fixed fragments plus bound params. |
| XSS | EJS auto-escaping (`<%= %>`). `helmet` CSP: `default-src 'self'`, plus the Pico CDN for styles. |
| CSRF | Per-session random token in a hidden `_csrf` field, checked on every POST (constant-time compare). `sameSite=lax` cookie as a second layer. |
| Session fixation | `req.session.regenerate()` on login and signup. |
| Brute-force login | Rate limit on `/login`, `/signup`, `/reset`; bcrypt cost 12. |
| Registering with someone else's email | Email verification before any feature works; unverified accounts can be reclaimed by the inbox owner; reset tokens are hashed, single-use, 1 h. |
| Account enumeration via reset | `/forgot` gives the same response either way (signup still reveals verified emails, accepted). |
| IDOR | Every query that reads or changes another row is scoped by `:me` (owner, submitter, or recipient) in SQL. |
| Malicious uploads | MIME + extension + magic-byte checks, random filenames, regex-checked serving path, login required. |
| Scraping student photos | Login required for profiles and uploads; `robots.txt` disallow; `noindex`. |
| Secrets | `.env` is gitignored; Railway env vars in production; `.env.example` committed. |

## 10. Testing Strategy
- **Automated** (`npm test` → `node --test`): `app.js` is built against an in-memory SQLite DB, and `supertest` drives it with a cookie agent. Covers:
  - Signup rejects non-Trinity emails; duplicate email; login/logout.
  - Can't go public with an incomplete profile.
  - Browse hides private, inactive, and self; each filter works.
  - Apply: incomplete profile blocked; duplicate blocked; missing answers rejected.
  - Respond: only the recipient can; only once.
  - Dates: blocked without a match; past time rejected; second pending rejected; cancel works.
  - Deactivated user hidden everywhere and reactivated on login.
  - CSRF: a POST without a token gets 403.
- **Manual QA checklist** on the deployed site from a phone: the full flow with two test accounts, including receiving real emails.

## 11. Setup, Build & Deployment

### Environment variables (`backend/.env.example`)
| Var | Example | Purpose |
|-----|---------|---------|
| `PORT` | `3000` | Railway sets this |
| `NODE_ENV` | `production` | Enables the secure cookie |
| `SESSION_SECRET` | long random string | Signs the session cookie |
| `DATA_DIR` | `/data` (prod), `./data` (dev) | DB, sessions, uploads |
| `APP_URL` | `https://dateabase.up.railway.app` | Links in emails |
| `GMAIL_USER` | `dateabase.trinity@gmail.com` | Sender account |
| `GMAIL_CLIENT_ID` | from Google Cloud | Gmail API OAuth client |
| `GMAIL_CLIENT_SECRET` | from Google Cloud | Gmail API OAuth client |
| `GMAIL_REFRESH_TOKEN` | from OAuth Playground | Gmail API auth (`gmail.send` scope) |

### Local
```bash
cd backend
cp .env.example .env        # fill in values
npm install
npm run seed:dev            # optional: 6 fake public users, e.g. alex@trinity.edu / password123
npm run dev                 # http://localhost:3000
npm test                    # 13 integration tests (in-memory DB)
```

### Railway
1. New project → deploy from the GitHub repo `leafjolt/DateABase`, root directory `backend`.
2. Add a **volume** mounted at `/data`.
3. Set the env vars above. Generate a public domain, then set `APP_URL` to it.
4. Start command `npm start`; health check `/healthz`.
5. On startup, `db/index.js` runs `schema.sql` (idempotent) and the majors seed.
6. Point the campus QR codes at `APP_URL`.

### Gmail setup (one-time, done by the team)
Create a dedicated Gmail account → Google Cloud project with the Gmail API enabled → publish the OAuth consent screen (In production) → Web OAuth client → refresh token from OAuth Playground with the `gmail.send` scope → set the four `GMAIL_*` variables in Railway. Step-by-step instructions are in the README.

## 12. Build Plan (24-hour target)
Claude implements everything, in this order. Each step ends in a working, committed state.
1. Project skeleton: config, DB init + schema + majors seed, layout, health check, error pages.
2. Auth: signup, login, logout, sessions, CSRF, rate limit.
3. Profile edit + picture upload + visibility toggle + profile view.
4. Questions CRUD (archive, reorder).
5. Browse homepage with filters + pagination.
6. Applications: apply, inbox, sent, detail, respond.
7. Mailer + all six emails.
8. Matches page.
9. Date requests: create, respond, cancel, Dates page.
10. Settings / deactivation + reactivation on login.
11. Tests, dev seed, styling pass on mobile.
12. Railway deploy + volume + env + live smoke test.

**Needs from the team:** the Gmail account + Gmail API OAuth credentials, and a Railway account connected to the GitHub repo.

## 13. Open Technical Questions
- None currently.

## 14. Decision Log
| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-12-04 | Express 5 + better-sqlite3 + express-session + bcryptjs | Already chosen in initial setup |
| 2026-12-04 | EJS for all pages; no SPA | SSR requirement; speed |
| 2026-12-04 | Pico.css via CDN | Mobile-friendly with no build step |
| 2026-12-04 | Railway + volume at `/data` | Durable SQLite + uploads |
| 2026-12-04 | Sessions in a separate SQLite file | Survive restarts; keep the project DB clean |
| 2026-12-04 | Nodemailer + Gmail app password; fire-and-forget after commit | Free; email failures don't break actions |
| 2026-12-06 | Switched from Gmail SMTP to the Gmail API over HTTPS (OAuth refresh token) | Railway blocks outbound SMTP on non-Pro plans (`Connection timeout` in prod); keeps the same Gmail sender with no new vendor or packages |
| 2026-12-04 | `Major`/`UserMajor`/`UserInterest` tables | Normalization; multi-values |
| 2026-12-04 | Partial unique index for one pending date per direction | Enforced by the DB, not just the app |
| 2026-12-04 | Soft states only (`isActive`, `archivedAt`, `cancelled`); no hard deletes | Keep all data in the DB |
| 2026-12-04 | Times stored in UTC, entered/shown in America/Chicago | Trinity is in San Antonio |
| 2026-12-04 | Uploads served only to users who can view the owner's profile | Privacy |
| 2026-12-04 | Pinned `better-sqlite3` to v12 | v13.2 native binary crashes on this machine's Node 22.13 |
| 2026-12-04 | Session store injected into `createApp` | Testability; library timer bug |
| 2026-12-06 | `/privacy` page served by `routes/pages.js`; `CONTACT_EMAIL` config | Public policy with a configurable contact address for deletion requests |
| 2026-12-06 | Email verification + password reset with hashed single-use tokens in `EmailToken`; `migrate()` for column additions | Close the impersonation gap; reuse the Gmail sender; schema.sql can't alter existing tables |
| 2026-12-06 | Sign out sessions with `passwordChangedAt` vs. session `authAt` | Session stores can't be searched by user; this works with any store |
| 2026-12-06 | Rewrote email templates for deliverability | Emails landed in spam; full HTML documents, matching text parts, calmer subjects, and an identifying footer |
