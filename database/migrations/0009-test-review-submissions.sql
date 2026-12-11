CREATE TABLE IF NOT EXISTS sfa_portal_test_submissions (
  id TEXT PRIMARY KEY,
  test_id TEXT NOT NULL REFERENCES sfa_portal_tests(id) ON DELETE CASCADE,
  submitted_by TEXT NOT NULL,
  submitted_name TEXT NOT NULL,
  submitted_teacher_id TEXT,
  submitted_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'live' CHECK(source IN ('live','legacy')),
  entries_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS sfa_portal_test_submissions_by_date
  ON sfa_portal_test_submissions(submitted_at,test_id);
CREATE INDEX IF NOT EXISTS sfa_portal_test_submissions_by_teacher
  ON sfa_portal_test_submissions(submitted_teacher_id,submitted_at,test_id);

WITH actors AS (
  SELECT id AS test_id,created_by AS submitted_by,COALESCE(updated_at,CURRENT_TIMESTAMP) AS submitted_at
  FROM sfa_portal_tests
  UNION ALL
  SELECT t.id,m.updated_by,m.updated_at FROM sfa_portal_tests t
  JOIN sfa_portal_test_marks m ON m.test_id=t.id
  UNION ALL
  SELECT t.id,a.marked_by,a.updated_at FROM sfa_portal_tests t
  JOIN sfa_portal_test_absences a ON a.test_id=t.id
), actor_times AS (
  SELECT test_id,submitted_by,MAX(submitted_at) AS submitted_at
  FROM actors GROUP BY test_id,submitted_by
), roster AS (
  SELECT t.id AS test_id,s.id AS student_id,s.name AS student_name
  FROM sfa_portal_tests t
  JOIN sfa_students s ON s.active=1 AND s.class_name=t.class_name COLLATE NOCASE
  JOIN sfa_portal_student_subjects ss ON ss.student_id=s.id AND ss.subject_id=t.subject_id
  UNION
  SELECT m.test_id,s.id,s.name FROM sfa_portal_test_marks m
  JOIN sfa_students s ON s.id=m.student_id
)
INSERT OR IGNORE INTO sfa_portal_test_submissions
  (id,test_id,submitted_by,submitted_name,submitted_teacher_id,submitted_at,source,entries_json)
SELECT 'legacy-submission-'||lower(hex(randomblob(16))),t.id,a.submitted_by,
  COALESCE(u.name,a.submitted_by),CASE WHEN u.role='teacher' THEN u.teacher_id END,a.submitted_at,'legacy',
  json_group_array(json_object(
    'studentId',r.student_id,
    'studentName',r.student_name,
    'status',CASE WHEN absent.student_id IS NOT NULL THEN 'absent' WHEN m.student_id IS NOT NULL THEN 'marks' ELSE 'blank' END,
    'obtained',CASE WHEN absent.student_id IS NOT NULL THEN NULL ELSE m.obtained END,
    'enteredBy',COALESCE(absent.marked_by,m.updated_by),
    'enteredAt',COALESCE(absent.updated_at,m.updated_at)
  ))
FROM actor_times a
JOIN sfa_portal_tests t ON t.id=a.test_id
JOIN roster r ON r.test_id=t.id
LEFT JOIN sfa_portal_users u ON u.username=a.submitted_by
LEFT JOIN sfa_portal_test_marks m ON m.test_id=t.id AND m.student_id=r.student_id
LEFT JOIN sfa_portal_test_absences absent ON absent.test_id=t.id AND absent.student_id=r.student_id
GROUP BY t.id,a.submitted_by,a.submitted_at,u.name,u.role,u.teacher_id;
