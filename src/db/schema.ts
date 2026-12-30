import { pgTable, text, timestamp, jsonb, date, uniqueIndex, index } from "drizzle-orm/pg-core";
import type { Daily } from "@/lib/daily";
import type { WeekContent, Role } from "@/lib/report";

export const departments = pgTable("departments", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  sections: jsonb("sections").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    name: text("name").notNull().default(""),
    jobTitle: text("job_title").notNull().default(""),
    departmentId: text("department_id").references(() => departments.id, { onDelete: "set null" }),
    section: text("section").notNull().default(""),
    role: text("role").$type<Role>().notNull().default("employee"),
    remind: text("remind").notNull().default("yes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  },
  (t) => [index("users_department_idx").on(t.departmentId)],
);

export const uploads = pgTable("uploads", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  storageKey: text("storage_key").notNull(),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  size: text("size").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const reports = pgTable(
  "reports",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    week: date("week", { mode: "string" }).notNull(), // Monday of the week reported on
    content: jsonb("content").$type<WeekContent>().notNull(),
    source: text("source").notNull().default(""),
    uploadId: text("upload_id").references(() => uploads.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reports_user_week_idx").on(t.userId, t.week), index("reports_week_idx").on(t.week)],
);

/** One report per team and day, for the CEO's page. */
export const dailyReports = pgTable(
  "daily_reports",
  {
    id: text("id").primaryKey(),
    team: text("team").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    content: jsonb("content").$type<Daily>().notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("daily_reports_team_day_idx").on(t.team, t.day)],
);

export const auditLog = pgTable("audit_log", {
  id: text("id").primaryKey(),
  actorId: text("actor_id"),
  action: text("action").notNull(),
  target: text("target").notNull().default(""),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

/** Idempotent DDL, run once per server process. Mirrors the tables above. */
export const INIT_SQL = `
CREATE TABLE IF NOT EXISTS departments (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  sections jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL DEFAULT '',
  job_title text NOT NULL DEFAULT '',
  department_id text REFERENCES departments(id) ON DELETE SET NULL,
  section text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'employee',
  remind text NOT NULL DEFAULT 'yes',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz
);
CREATE INDEX IF NOT EXISTS users_department_idx ON users(department_id);
CREATE TABLE IF NOT EXISTS uploads (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_key text NOT NULL,
  filename text NOT NULL,
  content_type text NOT NULL,
  size text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS reports (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week date NOT NULL,
  content jsonb NOT NULL,
  source text NOT NULL DEFAULT '',
  upload_id text REFERENCES uploads(id) ON DELETE SET NULL,
  submitted_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS reports_user_week_idx ON reports(user_id, week);
CREATE INDEX IF NOT EXISTS reports_week_idx ON reports(week);
CREATE TABLE IF NOT EXISTS daily_reports (
  id text PRIMARY KEY,
  team text NOT NULL,
  day date NOT NULL,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS daily_reports_team_day_idx ON daily_reports(team, day);
CREATE TABLE IF NOT EXISTS audit_log (
  id text PRIMARY KEY,
  actor_id text,
  action text NOT NULL,
  target text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now()
);
`;
