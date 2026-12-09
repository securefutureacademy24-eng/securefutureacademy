CREATE TABLE IF NOT EXISTS sfa_portal_subjects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sfa_portal_student_subjects (
  student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,
  subject_id TEXT NOT NULL REFERENCES sfa_portal_subjects(id) ON DELETE CASCADE,
  PRIMARY KEY(student_id,subject_id)
);

CREATE TABLE IF NOT EXISTS sfa_portal_teacher_permissions (
  teacher_id TEXT NOT NULL REFERENCES sfa_teachers(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  granted_by TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(teacher_id,permission)
);

CREATE TABLE IF NOT EXISTS sfa_portal_tab_settings (
  role TEXT NOT NULL CHECK(role IN ('teacher','helper','student')),
  tab_id TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(role,tab_id)
);

INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES
  ('teacher','attendance',1,'system'),
  ('helper','attendance',1,'system'),
  ('teacher','students',1,'system'),
  ('teacher','tests',1,'system'),
  ('student','results',1,'system')
ON CONFLICT(role,tab_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS sfa_portal_tests (
  id TEXT PRIMARY KEY,
  test_date TEXT NOT NULL,
  class_name TEXT NOT NULL,
  subject_id TEXT NOT NULL REFERENCES sfa_portal_subjects(id),
  total_marks REAL NOT NULL CHECK(total_marks > 0),
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(test_date,class_name,subject_id)
);

CREATE TABLE IF NOT EXISTS sfa_portal_test_marks (
  test_id TEXT NOT NULL REFERENCES sfa_portal_tests(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES sfa_students(id),
  obtained REAL NOT NULL CHECK(obtained >= 0),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(test_id,student_id)
);

CREATE TABLE IF NOT EXISTS sfa_portal_test_audit (
  id INTEGER PRIMARY KEY,
  test_id TEXT NOT NULL,
  test_date TEXT NOT NULL,
  class_name TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  previous_marks REAL,
  new_marks REAL NOT NULL,
  total_marks REAL NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sfa_portal_owner_credentials (
  username TEXT PRIMARY KEY CHECK(username='owner'),
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
