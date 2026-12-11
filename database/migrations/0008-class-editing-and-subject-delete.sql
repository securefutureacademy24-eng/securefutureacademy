ALTER TABLE sfa_portal_classes ADD COLUMN test_session_enabled INTEGER NOT NULL DEFAULT 0 CHECK(test_session_enabled IN (0,1));
ALTER TABLE sfa_portal_classes ADD COLUMN subject_assignable INTEGER NOT NULL DEFAULT 0 CHECK(subject_assignable IN (0,1));

UPDATE sfa_portal_classes
SET test_session_enabled = 1, subject_assignable = 1
WHERE class_name IN ('Pre 9th','9th','10th','11th','12th');

UPDATE sfa_portal_classes
SET subject_assignable = 1
WHERE class_name = 'Extra';
