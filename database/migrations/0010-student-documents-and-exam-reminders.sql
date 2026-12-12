-- Also created lazily by the portal for existing deployments.
CREATE TABLE IF NOT EXISTS sfa_portal_student_document_nodes (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES sfa_portal_student_document_nodes(id) ON DELETE CASCADE,
  node_type TEXT NOT NULL CHECK(node_type IN ('category','link')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK((node_type='category' AND url IS NULL) OR (node_type='link' AND url IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS sfa_portal_student_document_tree
  ON sfa_portal_student_document_nodes(student_id,parent_id,position,title COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS sfa_portal_student_document_access (
  student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES sfa_teachers(id) ON DELETE CASCADE,
  granted_by TEXT NOT NULL,
  granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(student_id,teacher_id)
);
CREATE TABLE IF NOT EXISTS sfa_portal_student_document_audit (
  id INTEGER PRIMARY KEY,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  node_id TEXT,
  action TEXT NOT NULL,
  resource_title TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sfa_portal_student_document_audit_recent
  ON sfa_portal_student_document_audit(changed_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS sfa_portal_exam_reminders (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,
  exam_name TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sfa_portal_exam_reminders_student_dates
  ON sfa_portal_exam_reminders(student_id,start_date,end_date);
CREATE TABLE IF NOT EXISTS sfa_portal_exam_reminder_audit (
  id INTEGER PRIMARY KEY,
  reminder_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  exam_name TEXT NOT NULL,
  action TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sfa_portal_exam_reminder_audit_recent
  ON sfa_portal_exam_reminder_audit(changed_at DESC,id DESC);
