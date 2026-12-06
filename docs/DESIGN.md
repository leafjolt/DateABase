# DateABase: Product Design Doc

> **Status:** Design settled (v1). Update as decisions change.
> **Last updated:** 2026-12-04
> **Companion doc:** [TECHNICAL_DESIGN.md](TECHNICAL_DESIGN.md)

This doc covers **what** DateABase is and **how it behaves** from the user's point of view. Implementation details go in the technical design doc.

---

## 1. Overview
DateABase is a matchmaking site for **Trinity University students**. Students sign up with their `@trinity.edu` email, build a profile, and choose whether to list it publicly. Logged-in students browse public profiles and submit **applications** to date someone, answering the questions that person wrote. If the recipient accepts, the two are **matched**: they can see each other's email and send each other **date requests** (a proposed time plus a note). Email notifications go out for every new application, date request, and response.

### Usefulness
Lets students meet like-minded people specifically within the Trinity community, which general dating apps don't target.

### Realness (data source)
Real data from the student body: QR codes posted around campus link to the site, where students sign up and submit applications.

## 2. Course Context & Constraints
- **Course:** Database class project (Trinity University).
- **Team:** 2 students. Claude implements the full project.
- **Deadline:** Operational within 24 hours of 2026-12-04.
- **Grading requirements:**
  - *Basic functionality:* records are inserted when users create accounts, post profiles, send applications, etc. The database is queried whenever a user visits, and the homepage is **server-side rendered**.
  - *Advanced functionality:* (1) uploaded images are stored; (2) applications and date requests send **email notifications** to recipients.
- **Required or forbidden technologies:** None.

## 3. Goals & Non-Goals
### Goals
- Trinity-only accounts (`@trinity.edu` format check).
- Browsable, filterable list of public profiles (server-rendered).
- Owner-written profile questions that applicants must answer.
- Applications → accept/deny → match.
- Date requests between matched students → accept/deny/cancel.
- Required profile picture upload.
- Email notifications for every request and response.
- Account deactivation that keeps all data in the DB.
- Live on the public internet so the QR codes work.

### Non-Goals (explicitly out of scope for v1)
- Algorithmic matching or compatibility scores. A "match" is just an accepted application.
- In-app messaging. Matches contact each other by email.
- Proving email ownership (no verification link). The format check only.
- Forgot-password / password reset.
- Blocking, reporting, or an admin UI.
- Multiple photos per profile.
- Withdrawing an application once sent.
- Hard-deleting accounts.

## 4. Target Users
Current Trinity University students, reaching the site mostly from phones via campus QR codes. **All pages must work well on mobile.**

## 5. Core User Flows

### 5.1 Sign up and build a profile
1. Scan QR code → **Landing page** (logged out). Short pitch, *Sign up* and *Log in* buttons.
2. **Sign up:** email, first name, last name, password (twice).
   - Email must end in `@trinity.edu` (case-insensitive) and not already be registered.
   - Password at least 8 characters.
3. Redirect to **Edit Profile** with a banner: "Finish your profile to go public and apply to people."
4. Fill in picture, graduation year, major(s), gender, interested in, pronouns, bio.
5. Add up to 5 questions for applicants (optional, can be zero).
6. Turn on **Public** (only allowed once the profile is complete).

### 5.2 Browse and apply
1. **Homepage** (logged in) shows a grid of public profile cards, with filters for gender, graduation year, major, and name search.
2. Tap a card → **Profile page**: picture, name, pronouns, year, major(s), gender, interested in, bio.
3. *Apply* button (hidden if already applied, or if the viewer's profile is incomplete) → **Apply form:** a message plus one required answer for each of the recipient's active questions.
4. Submit → the recipient gets an email; the application appears under the applicant's **Sent**.

### 5.3 Respond to an application
1. Recipient opens the email link → **Inbox** → application detail, showing the applicant's profile, message, and answers.
2. *Accept* or *Deny*. The response is final.
3. The applicant gets an email with the outcome.
4. If accepted, the pair appears on both users' **Matches** page with each other's email address.

### 5.4 Date requests
1. From **Matches**, either person clicks *Propose a date* → time (must be in the future) + info text.
2. Recipient gets an email → *Accept* or *Deny* from **Dates**.
3. The sender gets an email with the outcome.
4. While pending, the sender can *Cancel*. No email is sent for a cancel.

### 5.5 Deactivate and come back
1. **Settings → Deactivate account** (confirmation required).
2. The user is logged out and disappears everywhere: browse, profile pages, other people's inboxes, matches, and dates. Nothing is deleted or changed.
3. Logging in again automatically reactivates the account ("Welcome back, your account is active again"), and everything reappears as it was.

## 6. Features

| # | Feature | Status |
|---|---------|--------|
| F1 | Accounts: signup, login, logout | Designed |
| F2 | Profile: fields, picture, completeness, public toggle | Designed |
| F3 | Profile questions | Designed |
| F4 | Homepage browse + filters (SSR) | Designed |
| F5 | Applications | Designed |
| F6 | Matches | Designed |
| F7 | Date requests | Designed |
| F8 | Image upload | Designed |
| F9 | Email notifications | Designed |
| F10 | Account deactivation | Designed |

### F1. Accounts
- **Rules:**
  - Email is lowercased and trimmed. It must match `something@trinity.edu`, and it is unique.
  - Password is at least 8 characters, and the two entries must match.
  - Name fields: 1–50 characters each.
  - Login failure shows one generic message ("Email or password is incorrect").
  - Sessions last 14 days. Logout ends the session.
- **Email verification (added 2026-12-06):**
  - After signup, we email a one-time link that's valid for 24 hours. Until it's clicked, the user can log in but only sees a "Check your email" page (with a resend button, limited to one email a minute). Browse, profile, and everything else redirect there.
  - Signing up with an email that has an *unverified* account takes that account over (new name and password, old link and sessions stop working). Whoever controls the inbox ends up owning the account, so nobody can squat on another student's address.
  - Accounts created before verification existed were marked verified by the migration.
- **Password reset (added 2026-12-06):**
  - "Forgot your password?" on the login page → enter email → we email a one-time link valid for 1 hour. The page says the same thing whether or not the account exists.
  - The link opens a form for a new password. Saving it signs out every existing session and also verifies the email, since it proves inbox ownership. This also lets the real owner of an address take back an account someone else registered.
- **Edge cases:** Signing up with an email that has a verified account shows "An account with this email already exists" with a pointer to password reset. Logging in to a deactivated account reactivates it (see F10).
- **Acceptance:** A Trinity email can register and log in; any other domain is rejected with a clear error.

### F2. Profile
- **Fields:**
  | Field | Required for "complete" | Rules |
  |-------|-------------------------|-------|
  | Picture | Yes | JPG/PNG/WebP, ≤ 5 MB |
  | Graduation year | Yes | Current year to current year + 5 |
  | Major(s) | Yes (at least 1) | 1 or 2 from the fixed Trinity list, no duplicates |
  | Gender | Yes | Man / Woman / Non-binary / Other |
  | Interested in | No | Multi-select from the same 4 options. Display only. |
  | Pronouns | No | Free text, ≤ 30 characters |
  | Bio | No | ≤ 500 characters |
- **Complete profile** = picture + graduation year + ≥ 1 major + gender.
- **Public toggle:** defaults to off. It can only be turned on when the profile is complete. If a required field is later removed, the profile automatically becomes private.
- **Who can view a profile page:**
  - the owner, always;
  - any logged-in user, if the profile is public and active;
  - any user who has an application with this person in either direction, even if the profile is private (as long as both accounts are active).
  - Everyone else gets a 404.
- **Private users** are hidden from browse but can still apply to public profiles (if complete).

### F3. Profile questions
- Up to **5 active** questions per user, each 1–200 characters.
- Applicants must answer **every** active question (each answer 1–1000 characters).
- **Editing** a question archives the old one and creates a new one. **Deleting** archives it. Questions are never hard-deleted, so past applications always show the exact question text that was answered.
- Owners can reorder questions; the order is shown on the apply form.

### F4. Homepage (browse)
- Logged-out visitors see the landing page. Logged-in users see the browse grid.
- **Shows:** active, public users, excluding the viewer.
- **Card:** picture, first name + last initial, graduation year, major(s), pronouns. Users already applied to are marked "Applied".
- **Filters** (combined with AND, each multi-value filter is an OR within itself):
  - Gender (multi-select)
  - Graduation year (multi-select)
  - Major (single select; matches either of a user's majors)
  - Name search (case-insensitive substring of first or last name)
- **Order:** most recently updated profiles first.
- **Pagination:** 24 per page.
- Filters live in the URL query string, so results are bookmarkable and the back button works.

### F5. Applications
- **Rules:**
  - The applicant must be logged in, active, and have a **complete** profile. Their profile can be private.
  - The recipient must be active and public at the time of applying.
  - You can't apply to yourself.
  - **One application per (applicant, recipient) pair, ever**, regardless of outcome. A → B and B → A are separate and both allowed.
  - Message: 1–1000 characters.
  - Answers are required for all of the recipient's active questions at submit time.
  - The response (accept/deny) is made once, is final, and only by the recipient.
- **Views:** *Inbox* (received, newest first, with pending ones on top) and *Sent* (with status).
- **Visibility:** an application's message and answers are visible only to its applicant and recipient.
- **Edge case:** If the recipient goes private or the applicant goes private after applying, the application stays visible to both and can still be answered. If either deactivates, it is hidden from the other until they reactivate.

### F6. Matches
- A **match** exists between A and B when **any** application between them (either direction) is accepted. If both directions were accepted, they still appear as a single match.
- The **Matches page** lists each match: picture, name, trinity.edu email, the date they matched, and a *Propose a date* button.

### F7. Date requests
- **Allowed only between matched users.** Either person can send one.
- **Fields:** time (date + time, entered and displayed in Central Time) and info (1–500 characters).
- **Rules:**
  - The time must be in the future when the request is sent.
  - At most **one pending** request per direction per pair.
  - The recipient can accept or deny; the response is final.
  - The sender can cancel while it is pending.
- **Status values:** `not responded`, `accepted`, `denied`, `cancelled`.
- **Dates page:** *Upcoming* (accepted with a future time) is always shown. *Requests to you* and *Requests you sent* keep the full history but are collapsible sections, closed by default, so accepted dates don't take up the screen twice. Each heading shows the total count and how many are still waiting for an answer.
- **Edge case:** A pending request whose time has passed shows as "Expired" and can no longer be accepted (it can still be denied or cancelled).

### F8. Image upload
- One profile picture. Uploading a new one replaces the old.
- JPG, PNG, or WebP only, ≤ 5 MB. Anything else shows an error.
- Pictures are only viewable by logged-in users.

### F9. Email notifications
Sent from the project's Gmail account. Every email includes a link back to the relevant page.

| Trigger | Recipient | Content |
|---------|-----------|---------|
| New application | Recipient | "{First name} applied to date you" + link to the application |
| Application accepted | Applicant | "{First name} accepted your application!" + link to Matches |
| Application denied | Applicant | "{First name} passed on your application" |
| New date request | Recipient | "{First name} wants to go on a date" + time + link |
| Date accepted | Sender | "{First name} accepted your date" + time |
| Date denied | Sender | "{First name} declined your date" |

- No email is sent for a cancel, or to a deactivated user.
- If an email fails to send, the action still succeeds; the failure is logged.

### F10. Account deactivation
- From Settings, with a confirmation prompt.
- **Effect:** the account is flagged inactive and logged out. No rows are deleted or changed.
- An inactive user is hidden from browse, profile pages, other users' inboxes, Sent lists, Matches, and Dates, and can't receive emails.
- Pending applications and date requests stay pending but can't be acted on by the other person while hidden.
- Logging in again reactivates the account automatically.

## 7. Screens / Pages
| Page | Path | Access |
|------|------|--------|
| Landing | `/` | Logged out |
| Sign up | `/signup` | Logged out |
| Log in | `/login` | Logged out |
| Browse (homepage) | `/` | Logged in |
| Profile | `/users/:id` | See F2 |
| Edit profile + questions | `/profile/edit` | Self |
| Apply | `/users/:id/apply` | Logged in, complete profile |
| Inbox | `/applications/inbox` | Self |
| Sent | `/applications/sent` | Self |
| Application detail | `/applications/:id` | Applicant or recipient |
| Matches | `/matches` | Self |
| Dates | `/dates` | Self |
| Propose date | `/matches/:userId/dates/new` | Matched users |
| Settings (deactivate) | `/settings` | Self |
| Privacy Policy | `/privacy` | Anyone (linked in the footer and on signup) |

**Global nav (logged in):** Browse · Inbox (pending count badge) · Matches · Dates · My Profile · Log out.

## 8. Data the App Stores (user-facing view)
- **Account/profile:** email, name, hashed password, picture, graduation year, up to 2 majors, gender, interested-in genders, pronouns, bio, public flag, active flag, timestamps.
- **Questions:** each user's questions, including archived ones.
- **Applications:** applicant, recipient, message, answers, response, timestamps.
- **Date requests:** sender, recipient, time, info, response, timestamps.
- Nothing is ever hard-deleted.

## 9. Privacy & Safety
- Only logged-in users can see profiles and pictures. Search engines are blocked (`noindex`, `robots.txt`).
- Emails are only revealed between matched users.
- Application contents are visible only to the two people involved.
- Passwords are hashed with bcrypt.
- A public **Privacy Policy** at `/privacy` (`views/privacy.ejs`) covers what's collected, who sees what, emails, the one cookie, service providers (Railway, Gmail, jsDelivr), deactivation, and deletion on request through `CONTACT_EMAIL`. **Keep it in sync** when data collection, visibility, or providers change, and bump the effective date in `routes/pages.js`.
- Deletion on request is a manual job for the team: remove or anonymize the user's row and profile data. The app itself still only deactivates.
- Email ownership is verified before an account can do anything (F1). The earlier v1 risk, registering with another student's address, is closed: the inbox owner can always take the account over through signup or password reset.

## 10. Open Questions
- None currently.

## 11. Decision Log
| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-12-04 | Docs live in `docs/` | Keep design next to code |
| 2026-12-04 | Only `@trinity.edu` emails, format check only (no verification) | Trinity-only; speed over ownership proof |
| 2026-12-04 | All pages server-rendered (EJS) | SSR requirement; one app to build in 24h |
| 2026-12-04 | Host on Railway with a persistent volume | SQLite + uploads need durable disk |
| 2026-12-04 | Email via Gmail SMTP (Nodemailer) | Free, fast to set up |
| 2026-12-04 | No matching algorithm; match = accepted application | Fits the schema; scope |
| 2026-12-04 | Date requests only between matched users | Prevent unsolicited requests |
| 2026-12-04 | Private = hidden from browse, can still apply | Lets people browse without being listed |
| 2026-12-04 | Added bio, gender, interested in, pronouns | Richer profiles |
| 2026-12-04 | Gender is display + manual filter only (no auto-filtering) | User choice |
| 2026-12-04 | Gender options: Man / Woman / Non-binary / Other | Fixed list, clean filtering |
| 2026-12-04 | On accept: emails revealed to both + notification | Lets matches communicate without in-app chat |
| 2026-12-04 | One application per directed pair, ever | Simple constraint; prevents spam |
| 2026-12-04 | Year = graduation year | Doesn't go stale |
| 2026-12-04 | Questions archived, never hard-deleted; max 5, all required | Preserve old answers' context |
| 2026-12-04 | Email on all 6 request/response events | Full notification coverage |
| 2026-12-04 | Filters: gender, grad year, major, name search | Requested |
| 2026-12-04 | Deactivation instead of deletion; hide only; reactivate on login | Keep data in DB |
| 2026-12-04 | Dates: future only, one pending per direction, cancellable | Prevent spam; allow corrections |
| 2026-12-04 | Picture required, JPG/PNG/WebP, ≤ 5 MB | Real profiles |
| 2026-12-04 | Profiles only visible to logged-in users | Keep student photos off the open web |
| 2026-12-04 | Majors from a fixed Trinity list, up to 2 | Clean filtering; normalization |
| 2026-12-04 | Must have a complete profile to apply | Recipients always see a real profile |
| 2026-12-04 | No password reset in v1 | Scope (superseded 2026-12-06) |
| 2026-12-04 | Date request = time + info (no separate location) | Keep proposal schema |
| 2026-12-04 | Application/date responses are final; no withdrawing applications | Simplicity |
| 2026-12-06 | Add a public Privacy Policy; offer manual deletion on request | Students should know who sees their data; deactivation alone never removes it |
| 2026-12-06 | Require email verification; add password reset | Gmail sending works now; stops students registering with someone else's address |
| 2026-12-06 | Unverified accounts can be taken over by a new signup with the same email | Owner of the inbox wins; no waiting period or manual cleanup |
| 2026-12-06 | Request lists on the Dates page collapse by default | Keep history without showing accepted dates twice next to Upcoming |
