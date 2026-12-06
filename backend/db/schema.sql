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
  pictureUrl    TEXT,
  year          INTEGER,
  gender        TEXT CHECK (gender IN ('man','woman','nonbinary','other')),
  pronouns      TEXT CHECK (pronouns IS NULL OR length(pronouns) <= 30),
  bio           TEXT CHECK (bio IS NULL OR length(bio) <= 500),
  isPublic      INTEGER NOT NULL DEFAULT 0 CHECK (isPublic IN (0,1)),
  isActive      INTEGER NOT NULL DEFAULT 1 CHECK (isActive IN (0,1)),
  deactivatedAt TEXT,
  createdAt     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updatedAt     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  -- Added 2026-12-06; db/index.js migrate() adds these to older databases.
  emailVerifiedAt   TEXT,  -- NULL until the user clicks the emailed link
  passwordChangedAt TEXT   -- sessions that logged in before this are signed out
);

CREATE TABLE IF NOT EXISTS UserMajor (
  user_id   INTEGER NOT NULL REFERENCES User(id),
  major_id  INTEGER NOT NULL REFERENCES Major(id),
  PRIMARY KEY (user_id, major_id)
);

CREATE TABLE IF NOT EXISTS UserInterest (
  user_id  INTEGER NOT NULL REFERENCES User(id),
  gender   TEXT NOT NULL CHECK (gender IN ('man','woman','nonbinary','other')),
  PRIMARY KEY (user_id, gender)
);

CREATE TABLE IF NOT EXISTS Question (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES User(id),
  question    TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 200),
  position    INTEGER NOT NULL DEFAULT 0,
  archivedAt  TEXT,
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
  UNIQUE (submitter_id, recipient_id),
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
  time          TEXT NOT NULL,
  info          TEXT NOT NULL CHECK (length(info) BETWEEN 1 AND 500),
  response      TEXT NOT NULL DEFAULT 'not responded'
                CHECK (response IN ('accepted','denied','not responded','cancelled')),
  createdAt     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  respondedAt   TEXT,
  CHECK (submitter_id <> recipient_id)
);

-- One-time links for email verification and password reset. Only a SHA-256
-- hash of the token is stored. usedAt is set when the link is used or when a
-- newer link of the same purpose replaces it.
CREATE TABLE IF NOT EXISTS EmailToken (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES User(id),
  purpose    TEXT NOT NULL CHECK (purpose IN ('verify','reset')),
  tokenHash  TEXT NOT NULL UNIQUE,
  expiresAt  TEXT NOT NULL,
  usedAt     TEXT,
  createdAt  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_emailtoken_user ON EmailToken(user_id, purpose, usedAt);
CREATE INDEX IF NOT EXISTS idx_user_browse     ON User(isActive, isPublic, updatedAt DESC);
CREATE INDEX IF NOT EXISTS idx_usermajor_major ON UserMajor(major_id);
CREATE INDEX IF NOT EXISTS idx_question_user   ON Question(user_id, archivedAt, position);
CREATE INDEX IF NOT EXISTS idx_app_recipient   ON Application(recipient_id, response);
CREATE INDEX IF NOT EXISTS idx_answer_app      ON Answer(application_id);
CREATE INDEX IF NOT EXISTS idx_date_recipient  ON "Date"(recipient_id, response);
CREATE INDEX IF NOT EXISTS idx_date_submitter  ON "Date"(submitter_id, response);
CREATE UNIQUE INDEX IF NOT EXISTS uq_date_pending
  ON "Date"(submitter_id, recipient_id) WHERE response = 'not responded';
