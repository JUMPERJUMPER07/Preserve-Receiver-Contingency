import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AuditEntry, DicomStudy, SessionUser, WorklistItem } from '../shared/types.js';

export interface UserRow extends SessionUser { passwordHash: string; createdAt: string }
export interface SessionRow {
  tokenHash: string; userId: string; csrfToken: string;
  createdAt: string; expiresAt: string; lastSeenAt: string;
}

const MIGRATIONS: string[] = [`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  drt TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','tech')),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS studies (
  id TEXT PRIMARY KEY,
  patient_name TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  birth_date TEXT NOT NULL DEFAULT '',
  modality TEXT NOT NULL,
  study_date TEXT NOT NULL DEFAULT '',
  accession_number TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  study_instance_uid TEXT NOT NULL UNIQUE,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','processing','archived')),
  linked_worklist_id TEXT REFERENCES worklist(id),
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS worklist (
  id TEXT PRIMARY KEY,
  external_id TEXT UNIQUE,
  patient_name TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  birth_date TEXT NOT NULL DEFAULT '',
  modality TEXT NOT NULL,
  scheduled_time TEXT NOT NULL DEFAULT '',
  accession_number TEXT NOT NULL DEFAULT '',
  procedure TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled','arrived','in-progress','completed')),
  study_instance_uid TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_studies_status ON studies(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_worklist_status ON worklist(status, scheduled_time);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
`];

export class Db {
  readonly raw: DatabaseSync;
  constructor(databasePath: string) {
    if (databasePath !== ':memory:') {
      mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
    }
    this.raw = new DatabaseSync(databasePath);
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  private migrate(): void {
    this.raw.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`);
    const applied = new Set(
      (this.raw.prepare('SELECT version FROM schema_migrations').all() as { version: number }[])
        .map((r) => r.version),
    );
    MIGRATIONS.forEach((sql, index) => {
      const version = index + 1;
      if (applied.has(version)) return;
      this.raw.exec('BEGIN');
      try {
        this.raw.exec(sql);
        this.raw.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
          .run(version, new Date().toISOString());
        this.raw.exec('COMMIT');
      } catch (err) {
        this.raw.exec('ROLLBACK');
        throw err;
      }
    });
  }

  close(): void { this.raw.close(); }

  countUsers(): number {
    return (this.raw.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  }

  createUser(input: { username: string; drt: string; role: 'admin' | 'tech'; passwordHash: string }): UserRow {
    const user: UserRow = {
      id: randomUUID(), username: input.username, drt: input.drt, role: input.role,
      passwordHash: input.passwordHash, createdAt: new Date().toISOString(),
    };
    this.raw.prepare(`INSERT INTO users (id, username, drt, role, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run(user.id, user.username, user.drt, user.role, user.passwordHash, user.createdAt);
    return user;
  }

  findUserByUsername(username: string): UserRow | null {
    const row = this.raw.prepare('SELECT * FROM users WHERE username = ?').get(username) as any;
    return row ? mapUser(row) : null;
  }

  listUsers(): SessionUser[] {
    return (this.raw.prepare('SELECT id, username, drt, role FROM users ORDER BY created_at').all() as any[])
      .map((r) => ({ id: r.id, username: r.username, drt: r.drt, role: r.role }));
  }

  createSession(session: SessionRow): void {
    this.raw.prepare(`INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run(session.tokenHash, session.userId, session.csrfToken, session.createdAt, session.expiresAt, session.lastSeenAt);
  }

  findSession(tokenHash: string): (SessionRow & { user: SessionUser }) | null {
    const row = this.raw.prepare(`
      SELECT s.*, u.id AS uid, u.username, u.drt, u.role
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(tokenHash) as any;
    if (!row) return null;
    return {
      tokenHash: row.token_hash, userId: row.user_id, csrfToken: row.csrf_token,
      createdAt: row.created_at, expiresAt: row.expires_at, lastSeenAt: row.last_seen_at,
      user: { id: row.uid, username: row.username, drt: row.drt, role: row.role },
    };
  }

  touchSession(tokenHash: string): void {
    this.raw.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?')
      .run(new Date().toISOString(), tokenHash);
  }

  deleteSession(tokenHash: string): void {
    this.raw.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteExpiredSessions(): void {
    this.raw.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
  }

  listStudies(limit = 500): DicomStudy[] {
    return (this.raw.prepare('SELECT * FROM studies ORDER BY created_at DESC LIMIT ?').all(limit) as any[])
      .map(mapStudy);
  }

  findStudy(id: string): DicomStudy | null {
    const row = this.raw.prepare('SELECT * FROM studies WHERE id = ?').get(id) as any;
    return row ? mapStudy(row) : null;
  }

  findStudyByUid(uid: string): DicomStudy | null {
    const row = this.raw.prepare('SELECT * FROM studies WHERE study_instance_uid = ?').get(uid) as any;
    return row ? mapStudy(row) : null;
  }

  insertStudy(study: DicomStudy): DicomStudy {
    this.raw.prepare(`INSERT INTO studies (id, patient_name, patient_id, birth_date, modality,
      study_date, accession_number, description, study_instance_uid, received_at, status,
      linked_worklist_id, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(study.id, study.patientName, study.patientId, study.birthDate, study.modality,
        study.studyDate, study.accessionNumber, study.description, study.studyInstanceUID,
        study.receivedAt, study.status, study.linkedWorklistId ?? null, study.source ?? 'manual',
        new Date().toISOString());
    return study;
  }

  listWorklist(limit = 500): WorklistItem[] {
    return (this.raw.prepare('SELECT * FROM worklist ORDER BY scheduled_time, created_at LIMIT ?').all(limit) as any[])
      .map(mapWorklist);
  }

  findWorklist(id: string): WorklistItem | null {
    const row = this.raw.prepare('SELECT * FROM worklist WHERE id = ?').get(id) as any;
    return row ? mapWorklist(row) : null;
  }

  upsertWorklist(item: WorklistItem & { externalId?: string }): WorklistItem {
    const now = new Date().toISOString();
    const existing = item.externalId
      ? this.raw.prepare('SELECT * FROM worklist WHERE external_id = ?').get(item.externalId) as any
      : null;
    if (existing) {
      if (existing.status === 'completed') return mapWorklist(existing);
      this.raw.prepare(`UPDATE worklist SET patient_name=?, patient_id=?, birth_date=?, modality=?,
        scheduled_time=?, accession_number=?, procedure=?, status=?, source=?, updated_at=? WHERE id=?`)
        .run(item.patientName, item.patientId, item.birthDate, item.modality, item.scheduledTime,
          item.accessionNumber, item.procedure, item.status, item.source ?? 'ris-import', now, existing.id);
      return this.findWorklist(existing.id)!;
    }
    this.raw.prepare(`INSERT INTO worklist (id, external_id, patient_name, patient_id, birth_date,
      modality, scheduled_time, accession_number, procedure, status, study_instance_uid, source,
      created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(item.id, item.externalId ?? null, item.patientName, item.patientId, item.birthDate,
        item.modality, item.scheduledTime, item.accessionNumber, item.procedure, item.status,
        item.studyInstanceUID ?? null, item.source ?? 'manual', now, now);
    return item;
  }

  linkStudyToWorklist(studyId: string, worklistId: string, studyUid: string): void {
    this.raw.exec('BEGIN');
    try {
      this.raw.prepare(`UPDATE worklist SET status='completed', study_instance_uid=?, updated_at=? WHERE id=?`)
        .run(studyUid, new Date().toISOString(), worklistId);
      this.raw.prepare(`UPDATE studies SET status='processing', linked_worklist_id=? WHERE id=?`)
        .run(worklistId, studyId);
      this.raw.exec('COMMIT');
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    }
  }

  audit(actor: string, action: string, details = ''): AuditEntry {
    const entry: AuditEntry = {
      id: randomUUID(), createdAt: new Date().toISOString(), actor, action, details,
    };
    this.raw.prepare('INSERT INTO audit_log (id, actor, action, details, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(entry.id, entry.actor, entry.action, entry.details, entry.createdAt);
    return entry;
  }

  listAudit(limit = 100): AuditEntry[] {
    return (this.raw.prepare('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?').all(limit) as any[])
      .map((r) => ({ id: r.id, createdAt: r.created_at, actor: r.actor, action: r.action, details: r.details }));
  }

  counts(): { studies: number; worklist: number; pendingStudies: number } {
    const n = (sql: string) => (this.raw.prepare(sql).get() as { n: number }).n;
    return {
      studies: n('SELECT COUNT(*) AS n FROM studies'),
      worklist: n('SELECT COUNT(*) AS n FROM worklist'),
      pendingStudies: n("SELECT COUNT(*) AS n FROM studies WHERE status = 'received'"),
    };
  }
}

function mapUser(row: any): UserRow {
  return {
    id: row.id, username: row.username, drt: row.drt, role: row.role,
    passwordHash: row.password_hash, createdAt: row.created_at,
  };
}

function mapStudy(row: any): DicomStudy {
  return {
    id: row.id, patientName: row.patient_name, patientId: row.patient_id, birthDate: row.birth_date,
    modality: row.modality, studyDate: row.study_date, accessionNumber: row.accession_number,
    description: row.description, studyInstanceUID: row.study_instance_uid,
    receivedAt: row.received_at, status: row.status,
    linkedWorklistId: row.linked_worklist_id, source: row.source,
  };
}

function mapWorklist(row: any): WorklistItem {
  return {
    id: row.id, patientName: row.patient_name, patientId: row.patient_id, birthDate: row.birth_date,
    modality: row.modality, scheduledTime: row.scheduled_time, accessionNumber: row.accession_number,
    procedure: row.procedure, status: row.status, studyInstanceUID: row.study_instance_uid,
    source: row.source,
  };
}
