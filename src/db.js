import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export function openDatabase(path = process.env.DATABASE_PATH || './data/campushub.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL, color TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL, password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('student','member','manager','admin')),
      department_id INTEGER REFERENCES departments(id), created_at TEXT NOT NULL,
      CHECK ((role IN ('member','manager') AND department_id IS NOT NULL) OR role IN ('student','admin'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY, department_id INTEGER NOT NULL REFERENCES departments(id),
      title TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL,
      location TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 10000),
      deadline TEXT NOT NULL, starts_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('draft','open','closed','completed','cancelled')),
      created_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id),
      user_id INTEGER NOT NULL REFERENCES users(id), note TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','cancelled','attended')),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
      UNIQUE(event_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY, department_id INTEGER NOT NULL REFERENCES departments(id),
      assignee_id INTEGER REFERENCES users(id), title TEXT NOT NULL, description TEXT NOT NULL,
      priority TEXT NOT NULL CHECK(priority IN ('normal','high','urgent')),
      status TEXT NOT NULL CHECK(status IN ('todo','progress','review','done')),
      due_date TEXT NOT NULL, created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY, actor_id INTEGER NOT NULL REFERENCES users(id),
      department_id INTEGER REFERENCES departments(id), action TEXT NOT NULL,
      entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_app_event_status ON applications(event_id,status);
    CREATE INDEX IF NOT EXISTS idx_tasks_department ON tasks(department_id,status);
    CREATE INDEX IF NOT EXISTS idx_audit_department ON audit_logs(department_id,id);
    CREATE TABLE IF NOT EXISTS executive_offices (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      office TEXT UNIQUE NOT NULL CHECK (office IN ('president','vice','chair'))
    );
    CREATE TABLE IF NOT EXISTS member_requests (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL COLLATE NOCASE,
      name TEXT NOT NULL,
      department_id INTEGER NOT NULL REFERENCES departments(id),
      existing_user_id INTEGER REFERENCES users(id),
      password_hash TEXT,
      status TEXT NOT NULL DEFAULT 'manager_pending'
        CHECK(status IN ('manager_pending','executive_pending','approved','rejected')),
      manager_id INTEGER REFERENCES users(id),
      executive_id INTEGER REFERENCES users(id),
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_member_request_open_email ON member_requests(email)
      WHERE status IN ('manager_pending','executive_pending');
    CREATE INDEX IF NOT EXISTS idx_member_request_department ON member_requests(department_id,status,id);
    CREATE TABLE IF NOT EXISTS council_records (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL,
      department_id INTEGER NOT NULL REFERENCES departments(id),
      title TEXT NOT NULL,
      data TEXT NOT NULL CHECK (json_valid(data)),
      status TEXT NOT NULL CHECK (status IN ('draft','review','done','new','assigned','resolved')),
      created_by INTEGER REFERENCES users(id),
      reviewed_by INTEGER REFERENCES users(id),
      source_key TEXT UNIQUE,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_council_department ON council_records(department_id, kind, id);
    CREATE TABLE IF NOT EXISTS council_review_notes (
      record_id INTEGER PRIMARY KEY REFERENCES council_records(id) ON DELETE CASCADE,
      note TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notion_deliveries (
      record_id INTEGER PRIMARY KEY REFERENCES council_records(id) ON DELETE CASCADE,
      destination TEXT NOT NULL,
      title TEXT NOT NULL, summary TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('queued','sending','sent','failed','uncertain')),
      attempts INTEGER NOT NULL DEFAULT 0,
      next_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_notion_deliveries_due ON notion_deliveries(destination,state,next_at);
  `);
  return db;
}

// Synchronous work only: a transaction never spans an await or another request.
export function transaction(db, operation) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
