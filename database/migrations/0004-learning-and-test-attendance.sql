CREATE TABLE IF NOT EXISTS sfa_portal_test_absences (
  test_id TEXT NOT NULL REFERENCES sfa_portal_tests(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES sfa_students(id),
  marked_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(test_id,student_id)
);

CREATE TABLE IF NOT EXISTS sfa_portal_test_status_audit (
  id INTEGER PRIMARY KEY,
  test_id TEXT NOT NULL,
  test_date TEXT NOT NULL,
  class_name TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  total_marks REAL NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sfa_portal_learning_tabs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  class_name TEXT NOT NULL DEFAULT '*',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  parent_id TEXT REFERENCES sfa_portal_learning_tabs(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sfa_portal_learning_items (
  id TEXT PRIMARY KEY,
  tab_id TEXT NOT NULL REFERENCES sfa_portal_learning_tabs(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT,
  file_name TEXT,
  file_type TEXT,
  file_size INTEGER,
  file_data BLOB,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS sfa_portal_learning_items_tab
  ON sfa_portal_learning_items(tab_id,active,title COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS sfa_portal_messages (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK(sender_role IN ('owner','student')),
  sender_username TEXT NOT NULL,
  message_text TEXT NOT NULL DEFAULT '',
  file_name TEXT,
  file_type TEXT,
  file_size INTEGER,
  file_data BLOB,
  owner_read_at TEXT,
  student_read_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS sfa_portal_messages_thread
  ON sfa_portal_messages(student_id,id DESC);
