-- Add the academy's default test subjects without changing existing subjects
-- or student-to-subject assignments. The Worker also applies this seed
-- idempotently when it initializes the academic portal schema.
INSERT OR IGNORE INTO sfa_portal_subjects(id,name) VALUES
  ('subject-english','English'),
  ('subject-urdu','Urdu'),
  ('subject-islamiat-lazmi','Islamiat Lazmi'),
  ('subject-tarjama-tul-quran','Tarjama tul Quran'),
  ('subject-physics','Physics'),
  ('subject-chemistry','Chemistry'),
  ('subject-computer','Computer'),
  ('subject-biology','Biology'),
  ('subject-mathematics','Mathematics'),
  ('subject-poultry','Poultry'),
  ('subject-health-and-physical-sciences','Health and Physical Sciences'),
  ('subject-pak-studies','Pak Studies'),
  ('subject-islamiat-elective','Islamiat Elective'),
  ('subject-education','Education'),
  ('subject-general-science','General Science'),
  ('subject-banking','Banking'),
  ('subject-geography','Geography'),
  ('subject-business-statistics','Business Statistics'),
  ('subject-ics-statistics','ICS Statistics'),
  ('subject-accounting','Accounting'),
  ('subject-economics','Economics'),
  ('subject-business-math','Business Math'),
  ('subject-commerce','Commerce');
