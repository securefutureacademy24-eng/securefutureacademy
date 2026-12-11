CREATE TABLE IF NOT EXISTS sfa_portal_classes (
  class_name TEXT PRIMARY KEY COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO sfa_portal_classes(class_name,active,position,updated_by) VALUES
  ('Nursery',1,0,'system'),('Prep',1,1,'system'),('Extra',1,2,'system'),
  ('1',1,3,'system'),('2',1,4,'system'),('3',1,5,'system'),('4',1,6,'system'),
  ('5',1,7,'system'),('6',1,8,'system'),('7',1,9,'system'),('8',1,10,'system'),
  ('Pre 9th',1,11,'system'),('9th',1,12,'system'),('10th',1,13,'system'),
  ('11th',1,14,'system'),('12th',1,15,'system')
ON CONFLICT(class_name) DO NOTHING;
