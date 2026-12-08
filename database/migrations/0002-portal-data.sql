CREATE TABLE IF NOT EXISTS sfa_portal_roster_snapshot (
  day TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  PRIMARY KEY (day, teacher_id, student_id)
);

CREATE TRIGGER IF NOT EXISTS sfa_portal_snapshot_after_intake
AFTER INSERT ON sfa_submissions
BEGIN
  INSERT OR IGNORE INTO sfa_portal_roster_snapshot
    (day, teacher_id, student_id, student_name, class_name, teacher_name)
  SELECT NEW.day, NEW.teacher_id, s.id, s.name, s.class_name, t.name
  FROM json_each(NEW.marks_json) AS mark
  JOIN sfa_students AS s ON s.id = json_extract(mark.value, '$[0]')
  JOIN sfa_teachers AS t ON t.id = NEW.teacher_id;
END;

CREATE TABLE IF NOT EXISTS sfa_portal_attendance_audit (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  username TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('submit','correct')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE IF NOT EXISTS sfa_portal_student_profiles (
  student_id TEXT PRIMARY KEY REFERENCES sfa_students(id),
  student_phone TEXT,
  guardian_name TEXT
);


INSERT OR IGNORE INTO sfa_portal_roster_snapshot
  (day, teacher_id, student_id, student_name, class_name, teacher_name)
SELECT a.day, a.teacher_id, s.id, s.name, s.class_name, t.name
FROM sfa_submissions AS a
CROSS JOIN json_each(a.marks_json) AS mark
JOIN sfa_students AS s ON s.id = json_extract(mark.value, '$[0]')
JOIN sfa_teachers AS t ON t.id = a.teacher_id;

