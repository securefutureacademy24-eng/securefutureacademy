const classes = ["Nursery", "Prep", "Extra", "1", "2", "3", "4", "5", "6", "7", "8", "Pre 9th", "9th", "10th", "11th", "12th"];
export let portalClasses = [...classes];
let schemaReady = false;

class AcademicError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const academicFail = (message, status) => { throw new AcademicError(message, status); };
const academicBind = (db, sql, ...args) => db.prepare(sql).bind(...args);
const academicJson = (value, status = 200) => Response.json(value, {status, headers:{"Cache-Control":"no-store"}});
const owner = user => user.role === "owner";
const roleFeatures = {teacher:["attendance","attendance_insights","tests","test_results","results","learning","student_documents","profile","announcements"],helper:["attendance","tests","test_results","student_documents","announcements"],student:["results","learning","student_documents","conversation","profile","announcements","student_class_results","fees"]};
const validDate = value => {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d$/.test(value)) academicFail("Enter a valid test date.");
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0,10) !== value) academicFail("Enter a valid test date.");
  if (value > new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())) academicFail("Test date cannot be in the future.");
  return value;
};
const schema = `
CREATE TABLE IF NOT EXISTS sfa_portal_classes (
  class_name TEXT PRIMARY KEY COLLATE NOCASE, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0, updated_by TEXT NOT NULL DEFAULT 'system', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  test_session_enabled INTEGER NOT NULL DEFAULT 0 CHECK(test_session_enabled IN (0,1)),
  subject_assignable INTEGER NOT NULL DEFAULT 0 CHECK(subject_assignable IN (0,1)),
  parent_class_name TEXT, section_name TEXT
);
CREATE TABLE IF NOT EXISTS sfa_portal_subjects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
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
CREATE TABLE IF NOT EXISTS sfa_portal_teacher_work_rules (
  teacher_id TEXT NOT NULL REFERENCES sfa_teachers(id) ON DELETE CASCADE,
  rule_key TEXT NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(teacher_id,rule_key)
);
CREATE TABLE IF NOT EXISTS sfa_portal_tests (
  id TEXT PRIMARY KEY, test_date TEXT NOT NULL, class_name TEXT NOT NULL, subject_id TEXT NOT NULL REFERENCES sfa_portal_subjects(id),
  total_marks REAL NOT NULL CHECK(total_marks > 0), created_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT,
  UNIQUE(test_date,class_name,subject_id)
);
CREATE TABLE IF NOT EXISTS sfa_portal_test_submissions (
  id TEXT PRIMARY KEY, test_id TEXT NOT NULL REFERENCES sfa_portal_tests(id) ON DELETE CASCADE,
  submitted_by TEXT NOT NULL, submitted_name TEXT NOT NULL, submitted_teacher_id TEXT,
  submitted_at TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'live' CHECK(source IN ('live','legacy')),
  entries_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sfa_portal_test_submissions_by_date ON sfa_portal_test_submissions(submitted_at,test_id);
CREATE INDEX IF NOT EXISTS sfa_portal_test_submissions_by_teacher ON sfa_portal_test_submissions(submitted_teacher_id,submitted_at,test_id);
CREATE TABLE IF NOT EXISTS sfa_portal_test_marks (
  test_id TEXT NOT NULL REFERENCES sfa_portal_tests(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES sfa_students(id), obtained REAL NOT NULL CHECK(obtained >= 0),
  updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(test_id,student_id)
);
CREATE TABLE IF NOT EXISTS sfa_portal_test_absences (
  test_id TEXT NOT NULL REFERENCES sfa_portal_tests(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES sfa_students(id), marked_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(test_id,student_id)
);
CREATE TABLE IF NOT EXISTS sfa_portal_test_blanks (
  test_id TEXT NOT NULL REFERENCES sfa_portal_tests(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES sfa_students(id), updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(test_id,student_id)
);
CREATE TABLE IF NOT EXISTS sfa_portal_test_deletions (
  test_id TEXT NOT NULL REFERENCES sfa_portal_tests(id) ON DELETE CASCADE, student_id TEXT NOT NULL,
  PRIMARY KEY(test_id,student_id)
);
CREATE TABLE IF NOT EXISTS sfa_portal_test_deletion_audit (
  id TEXT PRIMARY KEY, deleted_by TEXT NOT NULL, deleted_at TEXT NOT NULL, scope_json TEXT NOT NULL, snapshot_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sfa_portal_test_status_audit (
  id INTEGER PRIMARY KEY,test_id TEXT NOT NULL,test_date TEXT NOT NULL,class_name TEXT NOT NULL,subject_name TEXT NOT NULL,
  student_id TEXT NOT NULL,student_name TEXT NOT NULL,changed_by TEXT NOT NULL,previous_status TEXT,new_status TEXT NOT NULL,
  total_marks REAL NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sfa_portal_test_audit (
  id INTEGER PRIMARY KEY, test_id TEXT NOT NULL, test_date TEXT NOT NULL, class_name TEXT NOT NULL, subject_name TEXT NOT NULL,
  student_id TEXT NOT NULL, student_name TEXT NOT NULL, changed_by TEXT NOT NULL, previous_marks REAL, new_marks REAL NOT NULL,
  total_marks REAL NOT NULL, changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sfa_portal_test_correction_requests (
  id TEXT PRIMARY KEY, test_id TEXT NOT NULL REFERENCES sfa_portal_tests(id) ON DELETE CASCADE,
  test_date TEXT NOT NULL, class_name TEXT NOT NULL, subject_id TEXT NOT NULL, subject_name TEXT NOT NULL,
  requester_username TEXT NOT NULL, requester_name TEXT NOT NULL, request_note TEXT NOT NULL DEFAULT '',
  old_total REAL NOT NULL, new_total REAL NOT NULL, changes_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','stale')),
  reviewed_by TEXT, reviewed_at TEXT, review_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS sfa_portal_one_pending_test_correction
  ON sfa_portal_test_correction_requests(test_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS sfa_portal_tab_settings (
  role TEXT NOT NULL CHECK(role IN ('teacher','helper','student')), tab_id TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(role,tab_id)
);
CREATE TABLE IF NOT EXISTS sfa_portal_individual_permissions (
  role TEXT NOT NULL CHECK(role IN ('teacher','helper','student')), user_key TEXT NOT NULL, permission TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(role,user_key,permission)
);
CREATE INDEX IF NOT EXISTS sfa_portal_individual_permissions_user ON sfa_portal_individual_permissions(role,user_key,permission);
CREATE TABLE IF NOT EXISTS sfa_portal_student_users (
  username TEXT PRIMARY KEY, student_id TEXT NOT NULL UNIQUE REFERENCES sfa_students(id) ON DELETE CASCADE,
  salt TEXT NOT NULL, password_hash TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sfa_portal_academic_settings (
  setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sfa_portal_policy_settings (
  setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL CHECK(setting_value IN ('0','1')),
  updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO sfa_portal_academic_settings(setting_key,setting_value,updated_by) VALUES('pass_percent','50','system')
  ON CONFLICT(setting_key) DO NOTHING;
INSERT INTO sfa_portal_policy_settings(setting_key,setting_value,updated_by) VALUES
  ('teacher_today_attendance_edit','1','system'),('teacher_previous_attendance','0','system'),('teacher_previous_tests','1','system'),('teacher_edit_test_marks','1','system'),('student_class_results','0','system')
  ON CONFLICT(setting_key) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('student','results',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','attendance',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','attendance_insights',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','results',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','learning',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('helper','attendance',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('helper','tests',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','student_documents',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('helper','student_documents',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','students',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','tests',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','profile',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('student','profile',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','announcements',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('helper','announcements',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('student','announcements',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
`;
async function ensureSchema(db) {
  if (schemaReady) return;
  // Seed defaults once. Repeating seeds on each Worker start would recreate
  // subjects and classes that the owner has renamed or deleted.
  await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_catalog_seed (catalog TEXT PRIMARY KEY)").run();
  const existingTables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('sfa_portal_classes','sfa_portal_subjects')").all()).results.map(row=>row.name));
  const seeded=new Set((await db.prepare("SELECT catalog FROM sfa_portal_catalog_seed").all()).results.map(row=>row.catalog));
  const schemaStatements=schema.split(";").map(value=>value.trim()).filter(Boolean)
    .filter(statement=>!statement.startsWith("INSERT OR IGNORE INTO sfa_portal_subjects"));
  for(let i=0;i<schemaStatements.length;i+=40)
    await db.batch(schemaStatements.slice(i,i+40).map(statement=>db.prepare(statement)));
  const testColumns=(await db.prepare("PRAGMA table_info(sfa_portal_tests)").all()).results;
  if(!testColumns.some(column=>column.name==="completed_at")){
    await db.prepare("ALTER TABLE sfa_portal_tests ADD COLUMN completed_at TEXT").run();
    // Before partial submissions existed, every saved test was required to be complete.
    await db.prepare("UPDATE sfa_portal_tests SET completed_at=COALESCE(updated_at,CURRENT_TIMESTAMP) WHERE completed_at IS NULL").run();
  }
  const classColumns=(await db.prepare("PRAGMA table_info(sfa_portal_classes)").all()).results.map(column=>column.name);
  if(!classColumns.includes("test_session_enabled")){
    await db.prepare("ALTER TABLE sfa_portal_classes ADD COLUMN test_session_enabled INTEGER NOT NULL DEFAULT 0 CHECK(test_session_enabled IN (0,1))").run();
    await db.prepare("UPDATE sfa_portal_classes SET test_session_enabled=1 WHERE class_name IN ('Pre 9th','9th','10th','11th','12th')").run();
  }
  if(!classColumns.includes("subject_assignable")){
    await db.prepare("ALTER TABLE sfa_portal_classes ADD COLUMN subject_assignable INTEGER NOT NULL DEFAULT 0 CHECK(subject_assignable IN (0,1))").run();
    await db.prepare("UPDATE sfa_portal_classes SET subject_assignable=1 WHERE class_name IN ('Extra','Pre 9th','9th','10th','11th','12th')").run();
  }
  if(!classColumns.includes("parent_class_name"))await db.prepare("ALTER TABLE sfa_portal_classes ADD COLUMN parent_class_name TEXT").run();
  if(!classColumns.includes("section_name"))await db.prepare("ALTER TABLE sfa_portal_classes ADD COLUMN section_name TEXT").run();
  if(!seeded.has("classes")){
    const statements=existingTables.has("sfa_portal_classes")?[]:classes.map((className,position)=>{
      const testEligible=["Pre 9th","9th","10th","11th","12th"].includes(className),subjectAssignable=testEligible||className==="Extra";
      return academicBind(db,"INSERT OR IGNORE INTO sfa_portal_classes(class_name,position,updated_by,test_session_enabled,subject_assignable) VALUES(?,?,'system',?,?)",className,position,Number(testEligible),Number(subjectAssignable));
    });
    await db.batch([...statements,db.prepare("INSERT OR IGNORE INTO sfa_portal_catalog_seed(catalog) VALUES('classes')")]);
  }
  if(!seeded.has("subjects")){
    const seedStatement=schema.split(";").map(value=>value.trim()).find(value=>value.startsWith("INSERT OR IGNORE INTO sfa_portal_subjects"));
    await db.batch([...(existingTables.has("sfa_portal_subjects")?[]:[db.prepare(seedStatement)]),
      db.prepare("INSERT OR IGNORE INTO sfa_portal_catalog_seed(catalog) VALUES('subjects')")]);
  }
  portalClasses=(await academicBind(db,"SELECT class_name FROM sfa_portal_classes WHERE active=1 ORDER BY position,class_name COLLATE NOCASE").all()).results.map(row=>row.class_name);
  schemaReady = true;
}
export async function getPortalClasses(db,includeInactive=false){
  await ensureSchema(db);
  const result=await academicBind(db,`SELECT c.class_name AS className,c.class_name AS classLabel,c.parent_class_name AS parentClassName,c.section_name AS sectionName,
    CASE WHEN c.parent_class_name IS NULL THEN 0 ELSE 1 END AS isSection,c.active,c.position,c.test_session_enabled AS testSession,c.subject_assignable AS subjectAssignable,
    CASE WHEN EXISTS(SELECT 1 FROM sfa_portal_classes child WHERE child.parent_class_name=c.class_name COLLATE NOCASE AND child.active=1) THEN 1 ELSE 0 END AS hasSections,
    (SELECT COUNT(*) FROM sfa_students s WHERE s.class_name=c.class_name COLLATE NOCASE AND s.active=1) AS activeStudents
    FROM sfa_portal_classes c ${includeInactive?"":"WHERE c.active=1"} ORDER BY c.position,c.class_name COLLATE NOCASE`).all();
  portalClasses=result.results.filter(row=>Boolean(row.active)).map(row=>row.className);
  return result.results;
}
export async function getSelectablePortalClasses(db){return (await getPortalClasses(db)).filter(item=>!item.hasSections);}
async function classDeletionReference(db,className){
  if(await academicBind(db,"SELECT 1 FROM sfa_portal_classes WHERE parent_class_name=? COLLATE NOCASE LIMIT 1",className).first())return "class sections";
  const references=[
    ["sfa_students","class_name","saved student records"],
    ["sfa_portal_tests","class_name","test records"],
    ["sfa_portal_test_audit","class_name","test history"],
    ["sfa_portal_test_status_audit","class_name","test history"],
    ["sfa_portal_test_correction_requests","class_name","test correction requests"],
    ["sfa_portal_roster_snapshot","class_name","attendance history"],
    ["sfa_portal_announcements","class_name","class-targeted announcements"]
  ];
  for(const [table,column,label] of references){
    try{if(await academicBind(db,"SELECT 1 FROM "+table+" WHERE "+column+"=? COLLATE NOCASE LIMIT 1",className).first())return label;}
    catch(error){if(!/no such table|no such column/i.test(String(error?.message||error)))throw error;}
  }
  try{
    const tabs=(await academicBind(db,"SELECT class_name,class_names_json FROM sfa_portal_learning_tabs").all()).results||[];
    for(const tab of tabs){
      if(String(tab.class_name||"").toLocaleLowerCase()===className.toLocaleLowerCase())return "learning-material access settings";
      let scopes=[];try{scopes=JSON.parse(tab.class_names_json||"[]");}catch{}
      if(Array.isArray(scopes)&&scopes.some(value=>String(value).toLocaleLowerCase()===className.toLocaleLowerCase()))return "learning-material access settings";
    }
  }catch(error){if(!/no such table|no such column/i.test(String(error?.message||error)))throw error;}
  return "";
}
async function getTestSessionClasses(db){await ensureSchema(db);return (await academicBind(db,`SELECT c.class_name FROM sfa_portal_classes c WHERE c.active=1 AND c.test_session_enabled=1
  AND NOT EXISTS(SELECT 1 FROM sfa_portal_classes child WHERE child.parent_class_name=c.class_name COLLATE NOCASE AND child.active=1)
  ORDER BY c.position,c.class_name COLLATE NOCASE`).all()).results.map(row=>row.class_name);}
async function getSubjectAssignableClasses(db){await ensureSchema(db);return (await academicBind(db,`SELECT c.class_name FROM sfa_portal_classes c WHERE c.active=1 AND c.subject_assignable=1
  AND NOT EXISTS(SELECT 1 FROM sfa_portal_classes child WHERE child.parent_class_name=c.class_name COLLATE NOCASE AND child.active=1)
  ORDER BY c.position,c.class_name COLLATE NOCASE`).all()).results.map(row=>row.class_name);}
async function optionalTable(db,name){return Boolean(await academicBind(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",name).first());}
export async function portalClassExists(db,className,includeInactive=false){
  await ensureSchema(db);
  const availability=includeInactive?"":"AND c.active=1 AND NOT EXISTS(SELECT 1 FROM sfa_portal_classes child WHERE child.parent_class_name=c.class_name COLLATE NOCASE AND child.active=1)";
  return Boolean(await academicBind(db,`SELECT 1 FROM sfa_portal_classes c WHERE c.class_name=? COLLATE NOCASE ${availability}`,className).first());
}
const cleanClassPart=(value,label,max)=>{
  const clean=typeof value==="string"?value.trim().replace(/\s+/g," "):"";
  if(!clean||clean.length>max||clean==="*"||/[\x00-\x1f\x7f]/.test(clean))academicFail(label+" is required and must be "+max+" characters or fewer.");
  return clean;
};
const classSectionLabel=(parent,section)=>parent+" · "+section;
async function renameClassSet(db,changes,actor){
  const oldNames=changes.map(change=>change.oldName),newNames=changes.map(change=>change.name);
  const oldKeys=new Set(oldNames.map(name=>name.toLocaleLowerCase()));
  if(newNames.some(name=>name.length>60)||new Set(newNames.map(name=>name.toLocaleLowerCase())).size!==newNames.length)academicFail("The class and section names would be too long or would collide.",409);
  for(const change of changes){
    const conflict=await academicBind(db,"SELECT class_name FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE",change.name).first();
    if(conflict&&!oldKeys.has(String(conflict.class_name).toLocaleLowerCase()))academicFail("Another active or archived class already uses that name.",409);
    if(change.oldName.toLocaleLowerCase()!==change.name.toLocaleLowerCase()&&!oldKeys.has(change.name.toLocaleLowerCase())){
      const testCollision=await academicBind(db,`SELECT 1 FROM sfa_portal_tests old JOIN sfa_portal_tests renamed
        ON renamed.test_date=old.test_date AND renamed.subject_id=old.subject_id
        WHERE old.class_name=? COLLATE NOCASE AND renamed.class_name=? COLLATE NOCASE LIMIT 1`,change.oldName,change.name).first();
      if(testCollision)academicFail("That name would combine two test records for the same date and subject. Resolve those records before renaming.",409);
    }
  }
  const statements=[];
  for(const change of changes)statements.push(academicBind(db,`UPDATE sfa_portal_classes SET class_name=?,parent_class_name=?,section_name=?,test_session_enabled=?,subject_assignable=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE class_name=? COLLATE NOCASE`,
    change.name,change.parentClassName||null,change.sectionName||null,Number(change.testSession),Number(change.subjectAssignable),actor,change.oldName));
  const updateReferences=async(table,column)=>{
    if(!(await optionalTable(db,table)))return;
    for(let start=0;start<changes.length;start+=20){
      const group=changes.slice(start,start+20),cases=group.map(()=>`WHEN ${column}=? COLLATE NOCASE THEN ?`).join(" "),where=group.map(()=>`${column}=? COLLATE NOCASE`).join(" OR ");
      statements.push(academicBind(db,`UPDATE ${table} SET ${column}=CASE ${cases} ELSE ${column} END WHERE ${where}`,
        ...group.flatMap(change=>[change.oldName,change.name]),...group.map(change=>change.oldName)));
    }
  };
  for(const [table,column] of [["sfa_students","class_name"],["sfa_portal_tests","class_name"],["sfa_portal_test_audit","class_name"],
    ["sfa_portal_test_status_audit","class_name"],["sfa_portal_test_correction_requests","class_name"],["sfa_portal_roster_snapshot","class_name"],["sfa_portal_announcements","class_name"]])
    await updateReferences(table,column);
  if(await optionalTable(db,"sfa_portal_learning_tabs")){
    const tabs=await academicBind(db,"SELECT id,class_name,class_names_json FROM sfa_portal_learning_tabs").all();
    const names=new Map(changes.map(change=>[change.oldName.toLocaleLowerCase(),change.name]));
    for(const tab of tabs.results){
      const updatedClass=names.get(String(tab.class_name||"").toLocaleLowerCase())||tab.class_name;
      let scopes=null;try{if(tab.class_names_json)scopes=JSON.parse(tab.class_names_json);}catch{}
      const updatedScopes=Array.isArray(scopes)?scopes.map(name=>names.get(String(name).toLocaleLowerCase())||name):null;
      if(updatedClass!==tab.class_name||updatedScopes&&JSON.stringify(updatedScopes)!==JSON.stringify(scopes))
        statements.push(academicBind(db,"UPDATE sfa_portal_learning_tabs SET class_name=?,class_names_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",updatedClass,updatedScopes?JSON.stringify(updatedScopes):tab.class_names_json,tab.id));
    }
  }
  await db.batch(statements);
}
const permitted = async (db, user) => {
  if(owner(user))return true;
  if(user.role==="helper")return portalFeatureAllowed(db,user,"tests");
  if(user.role!=="teacher"||!(await portalFeatureAllowed(db,user,"tests")))return false;
  return Boolean(await academicBind(db,"SELECT 1 FROM sfa_portal_teacher_permissions WHERE teacher_id=? AND permission='test_marks'",user.teacherId).first());
};
export async function portalFeatureAllowed(db,user,tabId){
  await ensureSchema(db);
  if(user.role==="owner")return true;
  if(!roleFeatures[user.role]?.includes(tabId))return false;
  const userKey=user.role==="teacher"?user.teacherId:user.role==="student"?user.studentId:user.username;
  if(userKey){
    const individual=await academicBind(db,"SELECT enabled FROM sfa_portal_individual_permissions WHERE role=? AND user_key=? AND permission=?",user.role,String(userKey),tabId).first();
    if(individual)return Boolean(individual.enabled);
  }
  const row=await academicBind(db,"SELECT enabled FROM sfa_portal_tab_settings WHERE role=? AND tab_id=?",user.role,tabId).first();
  if(!row&&tabId==="student_class_results")return await policyEnabled(db,tabId,false);
  return row?Boolean(row.enabled):Boolean(roleFeatures[user.role]?.includes(tabId));
}
async function policyEnabled(db,key,fallback){
  const row=await academicBind(db,"SELECT setting_value FROM sfa_portal_policy_settings WHERE setting_key=?",key).first();
  return row?row.setting_value==="1":fallback;
}
const teacherRuleKeys=new Set(["teacher_today_attendance_edit","teacher_previous_attendance","teacher_previous_tests","teacher_edit_test_marks"]);
async function teacherRuleEnabled(db,teacherId,key,fallback){
  if(!teacherId||!teacherRuleKeys.has(key))return fallback;
  const row=await academicBind(db,"SELECT enabled FROM sfa_portal_teacher_work_rules WHERE teacher_id=? AND rule_key=?",teacherId,key).first();
  return row?Boolean(row.enabled):fallback;
}
const pakistanToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
async function roleAccess(db,user){
  const features=roleFeatures[user.role]||[];
  if(!features.length)return {};
  const key=user.role==="teacher"?user.teacherId:user.role==="student"?user.studentId:user.username;
  const [groups,individuals]=await Promise.all([
    academicBind(db,"SELECT tab_id,enabled FROM sfa_portal_tab_settings WHERE role=?",user.role).all(),
    key?academicBind(db,"SELECT permission,enabled FROM sfa_portal_individual_permissions WHERE role=? AND user_key=?",user.role,String(key)).all():Promise.resolve({results:[]})
  ]);
  const group=new Map(groups.results.map(row=>[row.tab_id,Boolean(row.enabled)]));
  const individual=new Map(individuals.results.map(row=>[row.permission,Boolean(row.enabled)]));
  const result=Object.fromEntries(features.map(feature=>[feature,individual.has(feature)?individual.get(feature):group.has(feature)?group.get(feature):feature!=="student_class_results"]));
  if(features.includes("student_class_results")&&!individual.has("student_class_results")&&!group.has("student_class_results"))
    result.student_class_results=await policyEnabled(db,"student_class_results",false);
  return result;
}

async function testRoster(db, className, subjectId) {
  return (await academicBind(db, `SELECT s.id,s.name,s.class_name,s.teacher_id AS assignedTeacherId FROM sfa_students s
    JOIN sfa_portal_student_subjects ss ON ss.student_id=s.id
    JOIN sfa_portal_subjects p ON p.id=ss.subject_id AND p.active=1
    WHERE s.class_name=? COLLATE NOCASE AND s.active=1 AND p.id=? ORDER BY s.name COLLATE NOCASE`, className, subjectId).all()).results;
}
async function attendanceAbsencesForTest(db,date,className,subjectId){
  const leaveJoin=await optionalTable(db,"sfa_portal_student_leaves")
    ? "LEFT JOIN sfa_portal_student_leaves leave_status ON leave_status.day=? AND leave_status.student_id=s.id"
    : "";
  const leaveBinding=leaveJoin?[date]:[];
  const rows=await academicBind(db,`SELECT s.id AS studentId,MAX(CASE WHEN json_extract(mark.value,'$[1]') IN ('A','L') THEN 1 ELSE 0 END) AS submittedAbsent,
      MAX(CASE WHEN leave_status.student_id IS NULL THEN 0 ELSE 1 END) AS ownerLeave
    FROM sfa_students s JOIN sfa_portal_student_subjects ss ON ss.student_id=s.id
    JOIN sfa_portal_subjects p ON p.id=ss.subject_id AND p.active=1
    LEFT JOIN sfa_submissions sub ON sub.day=?
    LEFT JOIN json_each(sub.marks_json) mark ON json_extract(mark.value,'$[0]')=s.id
    ${leaveJoin}
    WHERE s.class_name=? COLLATE NOCASE AND s.active=1 AND p.id=?
    GROUP BY s.id`,date,...leaveBinding,className,subjectId).all();
  return new Set(rows.results.filter(row=>Boolean(row.submittedAbsent)||Boolean(row.ownerLeave)).map(row=>row.studentId));
}

async function getTests(db, url, user) {
  const date = url.searchParams.get("date") || "";
  const className = url.searchParams.get("className") || "";
  const subjectId = url.searchParams.get("subjectId") || "";
  const subjects = (await academicBind(db, "SELECT id,name FROM sfa_portal_subjects WHERE active=1 ORDER BY name COLLATE NOCASE").all()).results;
  const eligibleClasses=await getTestSessionClasses(db);
  let students = [];
  let test = null;
  let marks = {};
  let absences = {};
  let lockedStudents = {};
  let complete=false;
  if (date) validDate(date);
  if (date && className && subjectId) {
    validDate(date);
    if(user.role==="teacher"&&date<pakistanToday()&&!(await teacherRuleEnabled(db,user.teacherId,"teacher_previous_tests",await policyEnabled(db,"teacher_previous_tests",true)))) academicFail("The owner has disabled entering marks for previous dates.",403);
    if (!eligibleClasses.includes(className)) academicFail("Tests are limited to Pre 9th, 9th, 10th, 11th and 12th.");
    students = await testRoster(db, className, subjectId);
    const attendanceAbsent=await attendanceAbsencesForTest(db,date,className,subjectId);
    const priorByStudent=new Map();
    const explicitBlanks=new Set();
    test = await academicBind(db, `SELECT t.*,s.name AS subject_name FROM sfa_portal_tests t
      JOIN sfa_portal_subjects s ON s.id=t.subject_id WHERE t.test_date=? AND t.class_name=? AND t.subject_id=?`, date,className,subjectId).first();
    if (test) {
      const prior = await academicBind(db, `SELECT m.student_id,m.obtained,m.updated_by,CASE WHEN a.student_id IS NULL THEN 0 ELSE 1 END AS absent,a.marked_by,
          assigned.teacher_id AS assignedTeacherId,main_user.username AS mainTeacherUsername
        FROM sfa_portal_test_marks m LEFT JOIN sfa_portal_test_absences a ON a.test_id=m.test_id AND a.student_id=m.student_id
        JOIN sfa_students assigned ON assigned.id=m.student_id
        LEFT JOIN sfa_portal_users main_user ON main_user.teacher_id=assigned.teacher_id AND main_user.role='teacher'
        WHERE m.test_id=?`, test.id).all();
      for(const row of prior.results)priorByStudent.set(row.student_id,row);
      const blankRows=await academicBind(db,"SELECT student_id FROM sfa_portal_test_blanks WHERE test_id=?",test.id).all();
      for(const row of blankRows.results)explicitBlanks.add(row.student_id);
      const removed=(await academicBind(db,"SELECT student_id FROM sfa_portal_test_deletions WHERE test_id=?",test.id).all()).results;
      const removedIds=new Set(removed.map(row=>row.student_id));
      students=students.filter(student=>!removedIds.has(student.id));
    }
    for(const student of students){
      const row=priorByStudent.get(student.id);
      if(row){
        absences[student.id]=Boolean(row.absent);
        const actor=user.username||user.name;
        const mainTeacher=student.assignedTeacherId===user.teacherId;
        const entryAuthor=row.absent?row.marked_by:row.updated_by;
        if(user.role==="teacher"&&!mainTeacher&&entryAuthor!==actor){
          lockedStudents[student.id]=row.mainTeacherUsername===entryAuthor?"The assigned main teacher entered this result. Only that teacher, a helper or the owner can change it.":"Another teacher entered this result. Only its author, the student's assigned main teacher, a helper or the owner can change it.";
        }else{
          marks[student.id]=Number(row.obtained);
        }
      }else{
        if(explicitBlanks.has(student.id)){marks[student.id]="";absences[student.id]=false;continue;}
        const absent=attendanceAbsent.has(student.id);
        marks[student.id]=absent?0:"";absences[student.id]=absent;
        if(absent&&user.role==="teacher"&&student.assignedTeacherId!==user.teacherId){
          lockedStudents[student.id]="Marked absent or on leave in attendance. Only the assigned main teacher, a helper or the owner can replace this with obtained marks.";
        }
      }
    }
    complete=Boolean(test?.completed_at)||(students.length>0&&students.every(student=>priorByStudent.has(student.id)));
  }
  const auditOffsetRaw=Number(url.searchParams.get("auditOffset")||0);
  if(!Number.isInteger(auditOffsetRaw)||auditOffsetRaw<0||auditOffsetRaw>1000000) academicFail("Invalid change-history page.");
  let audit = [];
  let auditHasMore=false;
  if (owner(user)) {
    const history = await academicBind(db, `SELECT id,test_date AS date,class_name AS className,subject_name AS subjectName,
      student_name AS studentName,changed_by AS changedBy,previous_marks AS previousMarks,new_marks AS newMarks,
      total_marks AS totalMarks,changed_at AS changedAt,'marks' AS changeType FROM sfa_portal_test_audit
      UNION ALL SELECT id,test_date AS date,class_name AS className,subject_name AS subjectName,
      student_name AS studentName,changed_by AS changedBy,previous_status AS previousMarks,new_status AS newMarks,
      total_marks AS totalMarks,changed_at AS changedAt,'attendance' AS changeType FROM sfa_portal_test_status_audit
      ORDER BY changedAt DESC,changeType DESC LIMIT 11 OFFSET ?`,auditOffsetRaw).all();
    audit=history.results.slice(0,10);
    auditHasMore=history.results.length>10;
  }
  let pendingCorrection=null;
  if(test&&user.role==="teacher"){
    const pending=await academicBind(db,"SELECT id,requester_username,created_at AS createdAt FROM sfa_portal_test_correction_requests WHERE test_id=? AND status='pending'",test.id).first();
    if(pending)pendingCorrection={id:pending.id,createdAt:pending.createdAt,submittedBySelf:pending.requester_username===(user.username||user.name)};
  }
  const editAllowed=!test||user.role!=="teacher"||await teacherRuleEnabled(db,user.teacherId,"teacher_edit_test_marks",await policyEnabled(db,"teacher_edit_test_marks",true));
  return {classes:eligibleClasses,subjects,students,test:test && {id:test.id,totalMarks:test.total_marks,complete},marks,absences,lockedStudents,audit,auditOffset:auditOffsetRaw,auditHasMore,pendingCorrection,canEdit:editAllowed&&!pendingCorrection&&await permitted(db,user)};
}

async function getOwnerTestReview(db,url,user){
  if(!owner(user)&&!["teacher","helper"].includes(user.role))academicFail("This account cannot review test-mark lists.",403);
  if(!owner(user)&&!(await portalFeatureAllowed(db,user,"test_results")))academicFail("The owner has disabled test-mark review for this account.",403);
  const date=validDate(url.searchParams.get("date")||"");
  const eligibleAll=await getTestSessionClasses(db);
  const assignedRows=user.role==="teacher"?await academicBind(db,`SELECT s.id AS studentId,s.class_name AS className FROM sfa_students s
    WHERE s.active=1 AND s.teacher_id=? ORDER BY s.class_name COLLATE NOCASE`,user.teacherId).all():null;
  const assignedStudentIds=user.role==="teacher"?new Set(assignedRows.results.map(row=>String(row.studentId))):null;
  const assignedClassNames=user.role==="teacher"?[...new Set(assignedRows.results.map(row=>row.className.toLocaleLowerCase()))]:null;
  const eligible=user.role==="teacher"?eligibleAll.filter(name=>assignedClassNames.includes(name.toLocaleLowerCase())):eligibleAll;
  const requestedClasses=url.searchParams.getAll("className").filter(Boolean);
  const selectedClasses=user.role==="teacher"?requestedClasses.filter(name=>eligible.some(item=>item.toLocaleLowerCase()===name.toLocaleLowerCase())):requestedClasses;
  if(user.role==="teacher"&&requestedClasses.some(name=>!eligible.some(item=>item.toLocaleLowerCase()===name.toLocaleLowerCase())))academicFail("Choose a class that contains your assigned students.",403);
  if(selectedClasses.length>40||selectedClasses.some(name=>!eligible.includes(name)))academicFail("Choose valid test-session classes.");
  const teacherId=user.role==="teacher"?String(user.teacherId||""):url.searchParams.get("teacherId")||"";
  if(teacherId&&!(await academicBind(db,"SELECT id FROM sfa_teachers WHERE id=?",teacherId).first()))academicFail("Choose an existing teacher.");
  const scopeNames=selectedClasses.length?selectedClasses:eligible;
  const subjects=(await academicBind(db,"SELECT id,name FROM sfa_portal_subjects WHERE active=1 ORDER BY name COLLATE NOCASE").all()).results;
  let availableLists=[];
  if(scopeNames.length){
    const rosterRows=await academicBind(db,`SELECT s.class_name AS className,ss.subject_id AS subjectId,p.name AS subjectName,
      COUNT(DISTINCT s.id) AS studentCount,json_group_array(json_object('id',s.id,'name',s.name)) AS studentsJson,
      t.id AS testId,CASE WHEN t.id IS NULL THEN 0 ELSE 1 END AS hasSavedTest,
      COALESCE(latest.submitted_name,t.created_by) AS submittedBy,latest.submitted_teacher_id AS submittedTeacherId,
      CASE WHEN EXISTS(SELECT 1 FROM sfa_portal_test_submissions own WHERE own.test_id=t.id AND own.submitted_teacher_id=?) THEN 1 ELSE 0 END AS selectedTeacherHasList
      FROM sfa_students s JOIN sfa_portal_student_subjects ss ON ss.student_id=s.id
      JOIN sfa_portal_subjects p ON p.id=ss.subject_id AND p.active=1
      LEFT JOIN sfa_portal_tests t ON t.test_date=? AND t.class_name=s.class_name COLLATE NOCASE AND t.subject_id=ss.subject_id
      LEFT JOIN sfa_portal_test_submissions latest ON latest.id=(SELECT newest.id FROM sfa_portal_test_submissions newest
        WHERE newest.test_id=t.id ORDER BY newest.submitted_at DESC LIMIT 1)
      WHERE s.active=1 AND s.class_name IN (SELECT value FROM json_each(?))${user.role==="teacher"?" AND s.teacher_id=?":""}
      GROUP BY s.class_name,ss.subject_id,p.name,t.id,latest.submitted_name,t.created_by,latest.submitted_teacher_id
      ORDER BY s.class_name COLLATE NOCASE,p.name COLLATE NOCASE`,teacherId,date,JSON.stringify(scopeNames),...(user.role==="teacher"?[user.teacherId]:[])).all();
    availableLists=rosterRows.results.map(row=>{let students=[];try{students=JSON.parse(row.studentsJson)||[];}catch{}
      return {...row,studentCount:Number(row.studentCount||0),hasSavedTest:Boolean(row.hasSavedTest),selectedTeacherHasList:Boolean(row.selectedTeacherHasList),students};});
  }
  if(teacherId){
    const params=[teacherId,date,...selectedClasses];
    const classFilter=selectedClasses.length?` AND t.class_name IN (${selectedClasses.map(()=>"?").join(",")})`:"";
    const rows=await academicBind(db,`SELECT sub.id,sub.test_id AS testId,sub.submitted_name AS submittedBy,
      sub.submitted_at AS submittedAt,sub.entries_json AS entriesJson,sub.source,
      t.test_date AS date,t.class_name AS className,t.subject_id AS subjectId,p.name AS subjectName,
      t.total_marks AS totalMarks,(SELECT json_group_array(d.student_id) FROM sfa_portal_test_deletions d WHERE d.test_id=t.id) AS removedJson
      FROM sfa_portal_test_submissions sub JOIN sfa_portal_tests t ON t.id=sub.test_id
      JOIN sfa_portal_subjects p ON p.id=t.subject_id
      WHERE sub.submitted_teacher_id=? AND t.test_date=?${classFilter}
      ORDER BY sub.submitted_at DESC,t.class_name COLLATE NOCASE,p.name COLLATE NOCASE LIMIT 1001`,...params).all();
    if(rows.results.length>1000)academicFail("More than 1,000 teacher test lists match. Select one or more classes.",413);
    const latest=new Map();
    for(const row of rows.results){
      if(latest.has(row.testId))continue;
      let entries=[];try{entries=JSON.parse(row.entriesJson)||[];}catch{}
      let removed=[];try{removed=JSON.parse(row.removedJson)||[];}catch{}
      const removedIds=new Set(removed);
      entries=entries.filter(entry=>!removedIds.has(String(entry.studentId)));
      if(assignedStudentIds)entries=entries.filter(entry=>assignedStudentIds.has(String(entry.studentId)));
      latest.set(row.testId,{id:row.id,testId:row.testId,date:row.date,className:row.className,subjectId:row.subjectId,
        subjectName:row.subjectName,totalMarks:Number(row.totalMarks),submittedBy:row.submittedBy,submittedAt:row.submittedAt,
        historicalSnapshot:row.source==="legacy",entries});
    }
    return {mode:"teacher",date,classes:eligible,subjects,availableLists,lists:[...latest.values()]};
  }
  const params=[date,...selectedClasses];
  const classFilter=selectedClasses.length?` AND t.class_name IN (${selectedClasses.map(()=>"?").join(",")})`:"";
  const rows=await academicBind(db,`SELECT t.id AS testId,t.test_date AS date,t.class_name AS className,t.subject_id AS subjectId,
    p.name AS subjectName,t.total_marks AS totalMarks,t.created_by AS listCreatedBy,t.updated_at AS listUpdatedAt,
    s.id AS studentId,s.name AS studentName,s.teacher_id AS assignedTeacherId,
    m.obtained,CASE WHEN a.student_id IS NULL THEN 0 ELSE 1 END AS absent,
    COALESCE(a.marked_by,m.updated_by) AS enteredBy,
    COALESCE(a.updated_at,m.updated_at) AS enteredAt,
    COALESCE(entry_user.name,COALESCE(a.marked_by,m.updated_by)) AS enteredByName,
    COALESCE(latest.submitted_name,t.created_by) AS lastListSubmittedBy,
    COALESCE(latest.submitted_at,t.updated_at) AS lastListSubmittedAt,latest.source AS latestSource,
    CASE WHEN latest.id IS NULL THEN 1 ELSE 0 END AS legacyList
    FROM sfa_portal_tests t JOIN sfa_portal_subjects p ON p.id=t.subject_id
    JOIN sfa_students s ON ((s.active=1 AND s.class_name=t.class_name COLLATE NOCASE AND EXISTS(
      SELECT 1 FROM sfa_portal_student_subjects ss WHERE ss.student_id=s.id AND ss.subject_id=t.subject_id)) OR EXISTS(
      SELECT 1 FROM sfa_portal_test_marks saved WHERE saved.test_id=t.id AND saved.student_id=s.id))
    LEFT JOIN sfa_portal_test_marks m ON m.test_id=t.id AND m.student_id=s.id
    LEFT JOIN sfa_portal_test_absences a ON a.test_id=t.id AND a.student_id=s.id
    LEFT JOIN sfa_portal_users entry_user ON entry_user.username=COALESCE(a.marked_by,m.updated_by)
    LEFT JOIN sfa_portal_test_submissions latest ON latest.id=(SELECT newest.id FROM sfa_portal_test_submissions newest
      WHERE newest.test_id=t.id ORDER BY newest.submitted_at DESC LIMIT 1)
    WHERE t.test_date=? AND NOT EXISTS(SELECT 1 FROM sfa_portal_test_deletions d WHERE d.test_id=t.id AND d.student_id=s.id)${classFilter}
    ORDER BY t.class_name COLLATE NOCASE,p.name COLLATE NOCASE,s.name COLLATE NOCASE LIMIT 5001`,...params).all();
  if(rows.results.length>5000)academicFail("More than 5,000 student-subject rows match. Select one or more classes.",413);
  return {mode:"class",date,classes:eligible,subjects,availableLists,records:rows.results.map(row=>({...row,totalMarks:Number(row.totalMarks),
    obtained:row.obtained==null?null:Number(row.obtained),absent:Boolean(row.absent),status:row.absent?"absent":row.obtained==null?"blank":"marks",
    legacyList:row.latestSource==="legacy"||Boolean(row.legacyList)}))};
}

async function listCorrectionRequests(db,url,user){
  const mine=url.searchParams.get("mine")==="1";
  if(mine&&user.role!=="teacher")academicFail("Only a teacher can view their own correction history.",403);
  if(!mine&&!owner(user))academicFail("Only the owner can review test correction requests.",403);
  const rawPage=Number(url.searchParams.get("page")||1),page=Number.isSafeInteger(rawPage)&&rawPage>0?rawPage:1;
  if(page>100000)academicFail("Choose a lower correction-request page.");
  const where=mine?"requester_username=?":"status='pending'", values=mine?[user.username||user.name]:[];
  const [count,result]=await Promise.all([
    academicBind(db,`SELECT COUNT(*) AS total FROM sfa_portal_test_correction_requests WHERE ${where}`,...values).first(),
    academicBind(db,`SELECT id,test_id AS testId,test_date AS date,class_name AS className,subject_id AS subjectId,
      subject_name AS subjectName,requester_username AS requesterUsername,requester_name AS requesterName,
      request_note AS note,old_total AS oldTotal,new_total AS newTotal,changes_json AS changesJson,created_at AS createdAt,
      status,reviewed_by AS reviewedBy,reviewed_at AS reviewedAt,review_note AS reviewNote
      FROM sfa_portal_test_correction_requests WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT 10 OFFSET ?`,...values,(page-1)*10).all()
  ]);
  return {requests:result.results.map(row=>{let data={changes:[],initialEntries:[]};try{data=JSON.parse(row.changesJson)||data;}catch{}
    const {changesJson,...request}=row;return {...request,changes:data.changes||[],initialEntries:data.initialEntries||[]};}),page,pageSize:10,total:Number(count?.total||0),pages:Math.max(1,Math.ceil(Number(count?.total||0)/10))};
}

async function reviewCorrectionRequest(db,user,body){
  if(!owner(user))academicFail("Only the owner can review test correction requests.",403);
  const id=typeof body.requestId==="string"?body.requestId:"",decision=body.decision;
  if(!id||id.length>160||!['approve','reject'].includes(decision))academicFail("Choose a valid correction request and decision.");
  const request=await academicBind(db,"SELECT * FROM sfa_portal_test_correction_requests WHERE id=? AND status='pending'",id).first();
  if(!request)academicFail("This correction request is no longer pending. Refresh the owner review list.",404);
  const reviewer=user.username||user.name||"owner",reviewNote=typeof body.note==="string"?body.note.trim().replace(/\s+/g," ").slice(0,500):"",now=new Date().toISOString();
  if(decision==="reject"){
    await academicBind(db,"UPDATE sfa_portal_test_correction_requests SET status='rejected',reviewed_by=?,reviewed_at=?,review_note=? WHERE id=? AND status='pending'",reviewer,now,reviewNote,id).run();
    return {reviewed:true,status:"rejected",requestId:id};
  }
  const test=await academicBind(db,"SELECT total_marks AS totalMarks FROM sfa_portal_tests WHERE id=?",request.test_id).first();
  let data;try{data=JSON.parse(request.changes_json)||{};}catch{data={};}
  const changes=Array.isArray(data.changes)?data.changes:[],initialEntries=Array.isArray(data.initialEntries)?data.initialEntries:[];
  let stale=!test||Number(test.totalMarks)!==Number(request.old_total);
  const priorRows=await academicBind(db,`SELECT m.student_id AS studentId,m.obtained,m.updated_by AS enteredBy,m.updated_at AS enteredAt,
      CASE WHEN a.student_id IS NULL THEN 0 ELSE 1 END AS absent,a.marked_by AS absentBy,a.updated_at AS absentAt
    FROM sfa_portal_test_marks m LEFT JOIN sfa_portal_test_absences a ON a.test_id=m.test_id AND a.student_id=m.student_id WHERE m.test_id=?`,request.test_id).all();
  const priorMap=new Map(priorRows.results.map(row=>[row.studentId,{obtained:Number(row.obtained),absent:Boolean(row.absent),enteredBy:row.enteredBy,enteredAt:row.enteredAt,absentBy:row.absentBy,absentAt:row.absentAt}]));
  for(const change of changes){const prior=priorMap.get(change.studentId);if(!prior||prior.obtained!==Number(change.oldObtained)||prior.absent!==Boolean(change.oldAbsent))stale=true;}
  const enrolled=await testRoster(db,request.class_name,request.subject_id),enrolledIds=new Set(enrolled.map(student=>student.id));
  for(const entry of initialEntries)if(priorMap.has(entry.studentId)||!enrolledIds.has(entry.studentId))stale=true;
  if(Number(request.new_total)<=0||Number(request.new_total)>100000||[...changes.map(item=>item.newObtained),...initialEntries.map(item=>item.obtained)].some(value=>!Number.isFinite(Number(value))||Number(value)<0||Number(value)>Number(request.new_total)))stale=true;
  if(stale){
    await academicBind(db,"UPDATE sfa_portal_test_correction_requests SET status='stale',reviewed_by=?,reviewed_at=?,review_note='Saved test data changed after this request was submitted.' WHERE id=? AND status='pending'",reviewer,now,id).run();
    return {reviewed:false,stale:true,requestId:id};
  }
  const statements=[],entryAuthor=request.requester_username;
  if(Number(request.old_total)!==Number(request.new_total)){
    statements.push(academicBind(db,"UPDATE sfa_portal_tests SET total_marks=?,updated_at=? WHERE id=?",Number(request.new_total),now,request.test_id));
    statements.push(academicBind(db,`INSERT INTO sfa_portal_test_audit(test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_marks,new_marks,total_marks,changed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,request.test_id,request.test_date,request.class_name,request.subject_name,"","Test total marks",entryAuthor,Number(request.old_total),Number(request.new_total),Number(request.new_total),now));
  }
  for(const change of changes){
    const clearsEntry=!Boolean(change.newAbsent)&&change.newObtained===null;
    if(clearsEntry){
      statements.push(academicBind(db,"DELETE FROM sfa_portal_test_marks WHERE test_id=? AND student_id=?",request.test_id,change.studentId));
      statements.push(academicBind(db,"INSERT INTO sfa_portal_test_blanks(test_id,student_id,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(test_id,student_id) DO UPDATE SET updated_by=excluded.updated_by,updated_at=excluded.updated_at",request.test_id,change.studentId,entryAuthor,now));
    }else{
      statements.push(academicBind(db,"DELETE FROM sfa_portal_test_blanks WHERE test_id=? AND student_id=?",request.test_id,change.studentId));
      statements.push(academicBind(db,"UPDATE sfa_portal_test_marks SET obtained=?,updated_by=?,updated_at=? WHERE test_id=? AND student_id=?",Number(change.newObtained),entryAuthor,now,request.test_id,change.studentId));
    }
    if(change.oldObtained!==change.newObtained)statements.push(academicBind(db,`INSERT INTO sfa_portal_test_audit
      (test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_marks,new_marks,total_marks,changed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,request.test_id,request.test_date,request.class_name,request.subject_name,change.studentId,change.studentName,entryAuthor,Number(change.oldObtained),clearsEntry?"Blank":Number(change.newObtained),Number(request.new_total),now));
    if(Boolean(change.newAbsent))statements.push(academicBind(db,`INSERT INTO sfa_portal_test_absences(test_id,student_id,marked_by,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(test_id,student_id) DO UPDATE SET marked_by=excluded.marked_by,updated_at=excluded.updated_at`,request.test_id,change.studentId,entryAuthor,now));
    else statements.push(academicBind(db,"DELETE FROM sfa_portal_test_absences WHERE test_id=? AND student_id=?",request.test_id,change.studentId));
    if(Boolean(change.oldAbsent)!==Boolean(change.newAbsent))statements.push(academicBind(db,`INSERT INTO sfa_portal_test_status_audit
      (test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_status,new_status,total_marks,changed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,request.test_id,request.test_date,request.class_name,request.subject_name,change.studentId,change.studentName,entryAuthor,change.oldAbsent?"Absent":change.oldObtained===null?"Blank":"Present",change.newAbsent?"Absent":clearsEntry?"Blank":"Present",Number(request.new_total),now));
  }
  for(const entry of initialEntries){
    statements.push(academicBind(db,"DELETE FROM sfa_portal_test_blanks WHERE test_id=? AND student_id=?",request.test_id,entry.studentId));
    statements.push(academicBind(db,"INSERT INTO sfa_portal_test_marks(test_id,student_id,obtained,updated_by,updated_at) VALUES(?,?,?,?,?)",request.test_id,entry.studentId,Number(entry.obtained),entryAuthor,now));
    statements.push(academicBind(db,`INSERT INTO sfa_portal_test_audit(test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_marks,new_marks,total_marks,changed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,request.test_id,request.test_date,request.class_name,request.subject_name,entry.studentId,entry.studentName,entryAuthor,null,Number(entry.obtained),Number(request.new_total),now));
    if(entry.absent){
      statements.push(academicBind(db,"INSERT INTO sfa_portal_test_absences(test_id,student_id,marked_by,updated_at) VALUES(?,?,?,?)",request.test_id,entry.studentId,entryAuthor,now));
      statements.push(academicBind(db,`INSERT INTO sfa_portal_test_status_audit(test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_status,new_status,total_marks,changed_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`,request.test_id,request.test_date,request.class_name,request.subject_name,entry.studentId,entry.studentName,entryAuthor,null,"Absent",Number(request.new_total),now));
    }
  }
  statements.push(academicBind(db,"UPDATE sfa_portal_test_correction_requests SET status='approved',reviewed_by=?,reviewed_at=?,review_note=? WHERE id=? AND status='pending'",reviewer,now,reviewNote,id));
  const approvedMap=new Map(priorMap);
  for(const change of changes){
    if(!Boolean(change.newAbsent)&&change.newObtained===null)approvedMap.delete(change.studentId);
    else approvedMap.set(change.studentId,{obtained:Number(change.newObtained),absent:Boolean(change.newAbsent),enteredBy:entryAuthor,enteredAt:now,absentBy:change.newAbsent?entryAuthor:null,absentAt:change.newAbsent?now:null});
  }
  for(const entry of initialEntries)approvedMap.set(entry.studentId,{obtained:Number(entry.obtained),absent:Boolean(entry.absent),enteredBy:entryAuthor,enteredAt:now,absentBy:entry.absent?entryAuthor:null,absentAt:entry.absent?now:null});
  const approvalEntries=enrolled.map(student=>{
    const entry=approvedMap.get(student.id);
    if(!entry)return {studentId:student.id,studentName:student.name,status:"blank",obtained:null,enteredBy:null,enteredAt:null};
    const absent=Boolean(entry.absent);
    return {studentId:student.id,studentName:student.name,status:absent?"absent":"marks",obtained:absent?null:Number(entry.obtained),
      enteredBy:absent?entry.absentBy:entry.enteredBy,enteredAt:absent?entry.absentAt:entry.enteredAt};
  });
  const requester=await academicBind(db,"SELECT teacher_id FROM sfa_portal_users WHERE username=? AND role='teacher'",request.requester_username).first();
  statements.push(academicBind(db,`INSERT INTO sfa_portal_test_submissions(id,test_id,submitted_by,submitted_name,submitted_teacher_id,submitted_at,source,entries_json)
    VALUES(?,?,?,?,?,?,'live',?)`,"test-submission-"+crypto.randomUUID(),request.test_id,entryAuthor,request.requester_name,requester?.teacher_id||null,now,JSON.stringify(approvalEntries)));
  await db.batch(statements);
  return {reviewed:true,status:"approved",requestId:id};
}

async function getTestReport(db, url, user) {
  if (!owner(user) && !["student","teacher"].includes(user.role)) academicFail("This account cannot view test-session reports.", 403);
  if (user.role !== "owner" && !(await portalFeatureAllowed(db,user,"results"))) academicFail("The owner has disabled results access for this account.",403);
  const today=pakistanToday();
  const requestedFrom=url.searchParams.get("from")||"",requestedTo=url.searchParams.get("to")||"";
  const defaultFrom=new Date(Date.parse(today+"T00:00:00Z")-29*86400000).toISOString().slice(0,10);
  if(Boolean(requestedFrom)!==Boolean(requestedTo))academicFail("Choose both start and end dates, or leave both empty for the latest 30 days.");
  const from=requestedFrom?validDate(requestedFrom):defaultFrom;
  const to=requestedTo?validDate(requestedTo):today;
  if (from > to) academicFail("The start date must be on or before the end date.");
  const span = (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000;
  if (span > 29) academicFail("Test reports are limited to 30 days. Choose a shorter date range.");
  const className = url.searchParams.get("className") || "";
  const requestedTeacherId=url.searchParams.get("teacherId")||"";
  if(requestedTeacherId&&user.role!=="owner"&&user.role!=="teacher")academicFail("This account cannot filter reports by teacher.",403);
  const teacherId=user.role==="owner"?requestedTeacherId:user.role==="teacher"?String(user.teacherId||""):"";
  if(teacherId&&!(await academicBind(db,"SELECT id FROM sfa_teachers WHERE id=?",teacherId).first()))academicFail("Choose an existing teacher.");
  const eligibleClasses=await getTestSessionClasses(db);
  let reportClasses=className&&eligibleClasses.includes(className)?[className]:[];
  if(className&&!eligibleClasses.includes(className)){
    const group=(await academicBind(db,`SELECT child.class_name FROM sfa_portal_classes c
      JOIN sfa_portal_classes child ON child.parent_class_name=c.class_name COLLATE NOCASE AND child.active=1 AND child.test_session_enabled=1
      WHERE c.class_name=? COLLATE NOCASE AND c.active=1 AND c.test_session_enabled=1 ORDER BY child.position,child.class_name COLLATE NOCASE`,className).all()).results;
    if(group.length)reportClasses=group.map(row=>row.class_name);
  }
  const studentClassReport=user.role==="student"&&url.searchParams.get("reportMode")==="class";
  const requestedStudent = url.searchParams.get("studentId") || "";
  if (user.role === "student" && requestedStudent && requestedStudent !== user.studentId) academicFail("You can only view your own marks.",403);
  const studentId = user.role === "student"&&!studentClassReport ? user.studentId : requestedStudent;
  const subjectId = url.searchParams.get("subjectId") || "";
  if (className && !reportClasses.length) academicFail("Choose an eligible test-session class.");
  if (studentId.length > 160 || subjectId.length > 160) academicFail("The report filter is invalid.");
  let selectedStudent=null;
  if(studentId){
    selectedStudent=await academicBind(db,"SELECT id,class_name AS className,teacher_id AS teacherId FROM sfa_students WHERE id=? AND active=1",studentId).first();
    if(!selectedStudent)academicFail("Choose an active student.",404);
    if(!eligibleClasses.includes(selectedStudent.className))academicFail("This student is not enrolled in an active test-session class.",403);
    if(className&&!reportClasses.some(name=>name.toLocaleLowerCase()===String(selectedStudent.className).toLocaleLowerCase()))academicFail("The selected student is not in the filtered class.",403);
    if(teacherId&&String(selectedStudent.teacherId||"")!==teacherId)academicFail("The selected student is not assigned to the filtered teacher.",403);
  }
  if(studentClassReport){
    const own=await academicBind(db,"SELECT class_name AS className FROM sfa_students WHERE id=? AND active=1",user.studentId).first();
    if(!own?.className||!eligibleClasses.includes(own.className)||className!==own.className)academicFail("You can only request the anonymous report for your own class.",403);
    if(!(await portalFeatureAllowed(db,user,"student_class_results")))academicFail("The owner has not enabled anonymous class result reports for this account.",403);
  }
  const teacherClass=className&&user.role==="teacher"?await academicBind(db,"SELECT 1 FROM sfa_students WHERE active=1 AND class_name IN (SELECT value FROM json_each(?)) AND teacher_id=? LIMIT 1",JSON.stringify(reportClasses),user.teacherId).first():null;
  if(user.role==="teacher"&&className&&!teacherClass)academicFail("Choose a class containing your assigned students.",403);
  if(user.role==="teacher"&&studentId){
    const assigned=await academicBind(db,"SELECT 1 FROM sfa_students WHERE id=? AND active=1 AND teacher_id=?",studentId,user.teacherId).first();
    if(!assigned)academicFail("You can only view reports for your assigned students.",403);
  }

  const filters = ["t.test_date BETWEEN ? AND ?"];
  const values = [from, to];
  if (className) { filters.push("t.class_name IN (SELECT value FROM json_each(?))"); values.push(JSON.stringify(reportClasses)); }
  if (studentId) { filters.push("s.id=?"); values.push(studentId); }
  if (subjectId) { filters.push("t.subject_id=?"); values.push(subjectId); }
  if(teacherId) { filters.push("s.teacher_id=?"); values.push(teacherId); }
  filters.push("EXISTS(SELECT 1 FROM sfa_portal_test_submissions submitted WHERE submitted.test_id=t.id)");
  const result = await academicBind(db, `SELECT t.id AS testId,t.test_date AS date,t.class_name AS className,
    t.total_marks AS totalMarks,t.subject_id AS subjectId,p.name AS subjectName,
    s.id AS studentId,s.name AS studentName,m.obtained AS obtained,
    CASE WHEN absent.student_id IS NULL THEN 0 ELSE 1 END AS absent,
    CASE WHEN blank.student_id IS NULL THEN 0 ELSE 1 END AS blank
    FROM sfa_portal_tests t JOIN sfa_portal_subjects p ON p.id=t.subject_id
    JOIN sfa_students s ON s.active=1 AND s.class_name=t.class_name COLLATE NOCASE
      AND EXISTS(SELECT 1 FROM sfa_portal_student_subjects ss WHERE ss.student_id=s.id AND ss.subject_id=t.subject_id)
    LEFT JOIN sfa_portal_test_marks m ON m.test_id=t.id AND m.student_id=s.id
    LEFT JOIN sfa_portal_test_absences absent ON absent.test_id=t.id AND absent.student_id=s.id
    LEFT JOIN sfa_portal_test_blanks blank ON blank.test_id=t.id AND blank.student_id=s.id
    WHERE NOT EXISTS(SELECT 1 FROM sfa_portal_test_deletions d WHERE d.test_id=t.id AND d.student_id=s.id) AND ${filters.join(" AND ")}
    ORDER BY t.test_date DESC,t.class_name COLLATE NOCASE,p.name COLLATE NOCASE,s.name COLLATE NOCASE LIMIT 10001`, ...values).all();
  if (result.results.length > 10000) academicFail("This report has more than 10,000 mark rows. Narrow the date range or select a class or student.", 413);
  const students = studentClassReport?[]:className&&(owner(user)||user.role==="teacher")
    ? (await academicBind(db,`SELECT id,name,class_name AS sectionName FROM sfa_students WHERE active=1 AND class_name IN (SELECT value FROM json_each(?)) ${teacherId?"AND teacher_id=?":""} ORDER BY class_name COLLATE NOCASE,name COLLATE NOCASE`,JSON.stringify(reportClasses),...(teacherId?[teacherId]:[])).all()).results.map(row=>({...row,className}))
    : [...new Map(result.results.map(row => [row.studentId, {id:row.studentId,name:row.studentName,className:row.className}])).values()]
      .sort((a,b)=>a.className.localeCompare(b.className)||a.name.localeCompare(b.name));
  const tests = [...new Map(result.results.map(row => [row.testId, {id:row.testId,date:row.date,className:className||row.className,
    subjectId:row.subjectId,subjectName:row.subjectName,totalMarks:Number(row.totalMarks)}])).values()]
    .sort((a,b)=>a.date.localeCompare(b.date)||a.subjectName.localeCompare(b.subjectName));
  let attendance=[];
  if(tests.length){
    attendance=(await academicBind(db,`SELECT s.id AS studentId,sub.day AS date,
      MAX(CASE WHEN EXISTS(SELECT 1 FROM sfa_portal_student_leaves l WHERE l.student_id=s.id AND l.day=sub.day) THEN 2
        ELSE CASE json_extract(mark.value,'$[1]') WHEN 'A' THEN 3 WHEN 'L' THEN 2 WHEN 'P' THEN 1 ELSE 0 END END) AS statusCode
      FROM sfa_students s JOIN sfa_submissions sub ON sub.day BETWEEN ? AND ?
      JOIN json_each(sub.marks_json) mark ON json_extract(mark.value,'$[0]')=s.id
      WHERE s.active=1 ${reportClasses.length?"AND s.class_name IN (SELECT value FROM json_each(?))":""} ${studentId?"AND s.id=?":""} ${teacherId?"AND s.teacher_id=? AND sub.teacher_id=?":""}
      GROUP BY s.id,sub.day HAVING statusCode>0 LIMIT 20001`,from,to,...(reportClasses.length?[JSON.stringify(reportClasses)]:[]),...(studentId?[studentId]:[]),...(teacherId?[teacherId,teacherId]:[])).all()).results
      .filter(row=>tests.some(test=>test.date===row.date))
      .map(row=>({studentId:row.studentId,date:row.date,status:Number(row.statusCode)===3?"Absent":Number(row.statusCode)===2?"Leave":"Present"}));
    if(attendance.length>20000)academicFail("This class report has too many attendance statuses. Narrow the date range.",413);
  }
  const attendanceByStudentDate=new Map(attendance.map(row=>[row.studentId+"/"+row.date,row.status]));
  if(tests.length){
    const leaveClasses=reportClasses.length?"AND s.class_name IN (SELECT value FROM json_each(?))":"";
    const leaves=(await academicBind(db,`SELECT DISTINCT s.id AS studentId,l.day AS date FROM sfa_portal_student_leaves l
      JOIN sfa_students s ON s.id=l.student_id AND s.active=1
      WHERE l.day BETWEEN ? AND ? ${leaveClasses} ${studentId?"AND s.id=?":""} ${teacherId?"AND s.teacher_id=?":""}
        AND EXISTS(SELECT 1 FROM sfa_portal_tests t WHERE t.test_date=l.day AND t.class_name=s.class_name COLLATE NOCASE
          AND EXISTS(SELECT 1 FROM sfa_portal_test_submissions submitted WHERE submitted.test_id=t.id))`,from,to,...(reportClasses.length?[JSON.stringify(reportClasses)]:[]),...(studentId?[studentId]:[]),...(teacherId?[teacherId]:[])).all()).results;
    for(const row of leaves)attendanceByStudentDate.set(row.studentId+"/"+row.date,"Leave");
  }
  const subjects=user.role==="student"
    ? (await academicBind(db,`SELECT DISTINCT p.id,p.name,p.active FROM sfa_portal_subjects p
        JOIN sfa_portal_student_subjects ss ON ss.subject_id=p.id WHERE ss.student_id=? ORDER BY p.name COLLATE NOCASE`,user.studentId).all()).results
    : (await academicBind(db,"SELECT id,name,active FROM sfa_portal_subjects ORDER BY name COLLATE NOCASE").all()).results;
  const setting=await academicBind(db,"SELECT setting_value FROM sfa_portal_academic_settings WHERE setting_key='pass_percent'").first();
  const passPercent=Number(setting?.setting_value||50);
  const classReportSummaries=studentClassReport?tests.map(test=>{
    const entries=result.results.filter(row=>row.testId===test.id),participants=new Set(entries.map(row=>row.studentId)).size;
    if(participants<5)return null;
    const scored=entries.filter(row=>!row.absent&&row.obtained!==null&&Number(row.totalMarks)>0);
    return {id:test.id,date:test.date,subjectName:test.subjectName,totalMarks:test.totalMarks,participants,
      averagePercent:scored.length?Number((scored.reduce((sum,row)=>sum+Number(row.obtained)/Number(row.totalMarks)*100,0)/scored.length).toFixed(1)):null,
      passed:scored.filter(row=>Number(row.obtained)/Number(row.totalMarks)*100>=passPercent).length,
      belowThreshold:scored.filter(row=>Number(row.obtained)/Number(row.totalMarks)*100<passPercent).length,
      absent:entries.filter(row=>row.absent||["Absent","Leave"].includes(attendanceByStudentDate.get(row.studentId+"/"+row.date))).length};
  }).filter(Boolean):[];
  const classAttendanceSummary=studentClassReport?Object.values(attendance.reduce((groups,row)=>{
    const item=groups[row.date]||{date:row.date,absent:0,leave:0,present:0};item[row.status.toLocaleLowerCase()]++;groups[row.date]=item;return groups;
  },{})).filter(item=>item.absent+item.leave+item.present>=5):[];
  let classSummary=null;
  if(user.role==="student"&&await portalFeatureAllowed(db,user,"student_class_results")){
    const own=await academicBind(db,"SELECT class_name AS className FROM sfa_students WHERE id=? AND active=1",user.studentId).first();
    if(own?.className&&eligibleClasses.includes(own.className)){
      const classFilters=["t.test_date BETWEEN ? AND ?","t.class_name=? COLLATE NOCASE"];
      const classValues=[from,to,own.className];
      if(subjectId){classFilters.push("t.subject_id=?");classValues.push(subjectId);}
      const aggregate=await academicBind(db,`SELECT COUNT(DISTINCT s.id) AS participants,COUNT(*) AS testRecords,
        ROUND(AVG(CASE WHEN absent.student_id IS NULL THEN 100.0*m.obtained/t.total_marks END),1) AS averagePercent,
        ROUND(100.0*SUM(CASE WHEN absent.student_id IS NULL AND 100.0*m.obtained/t.total_marks>=? THEN 1 ELSE 0 END)/
          NULLIF(SUM(CASE WHEN absent.student_id IS NULL THEN 1 ELSE 0 END),0),1) AS passRate
        FROM sfa_portal_tests t JOIN sfa_portal_test_marks m ON m.test_id=t.id
        JOIN sfa_students s ON s.id=m.student_id
        LEFT JOIN sfa_portal_test_absences absent ON absent.test_id=m.test_id AND absent.student_id=m.student_id
        WHERE ${classFilters.join(" AND ")} AND EXISTS(SELECT 1 FROM sfa_portal_test_submissions submitted WHERE submitted.test_id=t.id)`,Number(setting?.setting_value||50),...classValues).first();
      if(Number(aggregate?.participants)>=5)classSummary={participants:Number(aggregate.participants),testRecords:Number(aggregate.testRecords),
        averagePercent:aggregate.averagePercent===null?null:Number(aggregate.averagePercent),passRate:aggregate.passRate===null?null:Number(aggregate.passRate)};
    }
  }
  const rows=result.results.map(row=>{
    const attendanceStatus=attendanceByStudentDate.get(row.studentId+"/"+row.date);
    const absent=Boolean(row.absent)||["Absent","Leave"].includes(attendanceStatus);
    return {...row,className:className||row.className,totalMarks:Number(row.totalMarks),obtained:row.obtained==null?null:Number(row.obtained),absent,attendanceStatus,
      status:absent?"absent":row.blank?"blank":row.obtained==null?"blank":"marks"};
  });
  return {rows:studentClassReport?[]:rows,students,tests:studentClassReport?[]:tests,attendance:studentClassReport?[]:attendance,
    classReportSummaries,classAttendanceSummary,subjects,passPercent,showEditors:false,classSummary};
}

async function deleteTestRecords(db,user,body){
  if(!owner(user))academicFail("Only the owner can delete test records.",403);
  if(!body||!["student","class"].includes(body.scope)||!["all","date","range"].includes(body.period))academicFail("Choose a valid deletion scope and period.");
  let from="2000-01-01",to="2099-12-31";
  if(body.period==="date"){from=validDate(body.from);to=from;}
  if(body.period==="range"){from=validDate(body.from);to=validDate(body.to);if(from>to)academicFail("The end date must follow the start date.");}
  const studentId=body.scope==="student"?String(body.studentId||""):"";
  const className=body.scope==="class"?String(body.className||""):"";
  if(studentId&&!(await academicBind(db,"SELECT id FROM sfa_students WHERE id=?",studentId).first()))academicFail("Student not found.",404);
  if(body.scope==="student"&&!studentId)academicFail("Choose a student.");
  if(body.scope==="class"&&(!className||!(await getPortalClasses(db,true)).some(item=>item.className===className)))academicFail("Choose an exact class or section.");
  const subjectId=String(body.subjectId||"");
  if(subjectId&&!(await academicBind(db,"SELECT id FROM sfa_portal_subjects WHERE id=?",subjectId).first()))academicFail("Choose an existing subject.");
  const scope={scope:body.scope,studentId,className,subjectId,period:body.period,from,to};
  const tests=(await academicBind(db,`SELECT t.*,p.name AS subject_name FROM sfa_portal_tests t
    JOIN sfa_portal_subjects p ON p.id=t.subject_id WHERE t.test_date BETWEEN ? AND ?
    ${className?"AND t.class_name=? COLLATE NOCASE":""} ${subjectId?"AND t.subject_id=?":""}
    ${studentId?"AND (EXISTS(SELECT 1 FROM sfa_portal_test_marks m WHERE m.test_id=t.id AND m.student_id=?) OR EXISTS(SELECT 1 FROM sfa_portal_test_blanks b WHERE b.test_id=t.id AND b.student_id=?))":""}
    ORDER BY t.test_date,t.id LIMIT 1001`,from,to,...(className?[className]:[]),...(subjectId?[subjectId]:[]),...(studentId?[studentId,studentId]:[])).all()).results;
  if(tests.length>1000)academicFail("Too many test lists. Narrow the date range or subject.",413);
  const ids=JSON.stringify(tests.map(test=>test.id)),related={};
  for(const table of ["marks","absences","blanks","deletions",...(!studentId?["submissions","correction_requests"]:[])]){
    const rows=(await academicBind(db,`SELECT * FROM sfa_portal_test_${table} WHERE test_id IN (SELECT value FROM json_each(?))
      ${studentId?"AND student_id=?":""} ORDER BY test_id,${["submissions","correction_requests"].includes(table)?"id":"student_id"}`,ids,...(studentId?[studentId]:[])).all()).results;
    related[table]=new Map();
    for(const row of rows){if(!related[table].has(row.test_id))related[table].set(row.test_id,[]);related[table].get(row.test_id).push(row);}
  }
  const snapshots=tests.map(test=>({test,tables:Object.fromEntries(Object.entries(related).map(([key,groups])=>[key,groups.get(test.id)||[]]))}))
    .filter(item=>!studentId||!item.tables.deletions.length);
  const snapshot=JSON.stringify(snapshots);
  if(snapshot.length>1500000)academicFail("This selection is too large. Narrow the date range.",413);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(scope)+snapshot))),byte=>byte.toString(16).padStart(2,"0")).join("");
  const summary={lists:snapshots.length,marks:snapshots.reduce((n,s)=>n+s.tables.marks.length,0),absences:snapshots.reduce((n,s)=>n+s.tables.absences.length,0),blanks:snapshots.reduce((n,s)=>n+s.tables.blanks.length,0)};
  if(body.confirm!==true)return {preview:true,scope,summary,token:digest};
  if(!snapshots.length)academicFail("No matching records to delete.");
  if(body.token!==digest)academicFail("Records changed since the preview. Review the selection again.",409);
  const now=new Date().toISOString(),statements=[academicBind(db,"INSERT INTO sfa_portal_test_deletion_audit(id,deleted_by,deleted_at,scope_json,snapshot_json) VALUES(?,?,?,?,?)","delete-"+crypto.randomUUID(),user.username||"owner",now,JSON.stringify(scope),snapshot)];
  const selected=JSON.stringify(snapshots.map(item=>item.test.id));
  if(studentId){
    statements.push(academicBind(db,"INSERT OR IGNORE INTO sfa_portal_test_deletions(test_id,student_id) SELECT value,? FROM json_each(?)",studentId,selected));
    for(const table of ["marks","absences","blanks"])statements.push(academicBind(db,`DELETE FROM sfa_portal_test_${table} WHERE test_id IN (SELECT value FROM json_each(?)) AND student_id=?`,selected,studentId));
    statements.push(academicBind(db,"UPDATE sfa_portal_test_correction_requests SET status='stale',reviewed_by=?,reviewed_at=?,review_note='A result was deleted by the owner.' WHERE test_id IN (SELECT value FROM json_each(?)) AND status='pending'",user.username||"owner",now,selected));
  }else{
    for(const table of ["marks","absences","blanks","deletions","submissions","correction_requests"])
      statements.push(academicBind(db,`DELETE FROM sfa_portal_test_${table} WHERE test_id IN (SELECT value FROM json_each(?))`,selected));
    statements.push(academicBind(db,"DELETE FROM sfa_portal_tests WHERE id IN (SELECT value FROM json_each(?))",selected));
  }
  await db.batch(statements);
  return {deleted:true,summary};
}

async function saveTest(db,user,body) {
  if (!(await permitted(db,user))) academicFail("The owner has not granted test-mark access to this teacher.",403);
  const testDate=validDate(body.date);
  if(user.role==="teacher"&&testDate<pakistanToday()&&!(await teacherRuleEnabled(db,user.teacherId,"teacher_previous_tests",await policyEnabled(db,"teacher_previous_tests",true)))) academicFail("The owner has disabled entering marks for previous dates.",403);
  const className=body.className;
  const eligibleClasses=await getTestSessionClasses(db);
  if (!eligibleClasses.includes(className)) academicFail("Tests are limited to Pre 9th, 9th, 10th, 11th and 12th.");
  const subject=await academicBind(db,"SELECT id,name FROM sfa_portal_subjects WHERE id=? AND active=1",body.subjectId).first();
  if(!subject) academicFail("Choose an active subject.");
  const total=Number(body.totalMarks);
  if(!Number.isFinite(total)||total<=0||total>100000) academicFail("Total marks must be greater than zero and no more than 100,000.");
  let students=await testRoster(db,className,subject.id);
  if(!students.length) academicFail("No active students in this class are enrolled in this subject.");
  if(!Array.isArray(body.marks)||body.marks.length>students.length) academicFail("The marks list is invalid. Reload and try again.");
  const previousTest=await academicBind(db,"SELECT id,created_by,total_marks,completed_at FROM sfa_portal_tests WHERE test_date=? AND class_name=? COLLATE NOCASE AND subject_id=?",testDate,className,subject.id).first();
  const testId=previousTest?.id||"test-"+crypto.randomUUID();
  if(previousTest){
    const removed=(await academicBind(db,"SELECT student_id FROM sfa_portal_test_deletions WHERE test_id=?",testId).all()).results;
    const removedIds=new Set(removed.map(row=>row.student_id));
    students=students.filter(student=>!removedIds.has(student.id));
  }
  const oldRows=previousTest?await academicBind(db,`SELECT m.student_id,m.obtained,m.updated_by,m.updated_at,CASE WHEN a.student_id IS NULL THEN 0 ELSE 1 END AS absent,a.marked_by,a.updated_at AS absence_updated_at
    FROM sfa_portal_test_marks m LEFT JOIN sfa_portal_test_absences a ON a.test_id=m.test_id AND a.student_id=m.student_id WHERE m.test_id=?`,testId).all():{results:[]};
  const oldBlankRows=previousTest?await academicBind(db,"SELECT student_id FROM sfa_portal_test_blanks WHERE test_id=?",testId).all():{results:[]};
  const oldBlankIds=new Set(oldBlankRows.results.map(row=>row.student_id));
  const oldMap=new Map(oldRows.results.map(row=>[row.student_id,{obtained:Number(row.obtained),absent:Boolean(row.absent),updatedBy:row.updated_by,updatedAt:row.updated_at,markedBy:row.marked_by,absenceUpdatedAt:row.absence_updated_at}]));
  if(previousTest&&Number(previousTest.total_marks)!==total&&[...oldMap.values()].some(row=>!row.absent&&row.obtained>total))academicFail("Maximum marks cannot be lower than a student's already saved obtained marks.");
  const attendanceAbsent=await attendanceAbsencesForTest(db,testDate,className,subject.id);
  const map=new Map();
  for(const row of body.marks){
    if(!Array.isArray(row)||![2,3].includes(row.length)||typeof row[0]!=="string"||map.has(row[0])||(row.length===3&&typeof row[2]!=="boolean")) academicFail("The marks list is invalid. Reload and try again.");
    if(!students.some(student=>student.id===row[0]))academicFail("This student is not enrolled in the selected class and subject.",409);
    const absent=row.length===3&&row[2]===true;
    const blank=!absent&&(row[1]===null||row[1]==="");
    const obtained=absent?0:blank?null:Number(row[1]);
    if(!blank&&!absent&&(!Number.isFinite(obtained)||obtained<0||obtained>total)) academicFail("Obtained marks must be between 0 and total marks.");
    map.set(row[0],blank?null:{obtained,absent});
  }
  if(previousTest&&user.role==="teacher"&&!(await teacherRuleEnabled(db,user.teacherId,"teacher_edit_test_marks",await policyEnabled(db,"teacher_edit_test_marks",true)))) academicFail("The owner has disabled editing and resubmitting saved test marks.",403);
  if(previousTest&&user.role==="teacher"&&Number(previousTest.total_marks)!==total&&previousTest.created_by!==(user.username||user.name))academicFail("Only the Owner or the teacher who created this test can change its maximum marks.",403);
  const previousTotal=previousTest?await academicBind(db,"SELECT total_marks FROM sfa_portal_tests WHERE id=?",testId).first():null;
  const actor=user.username||user.name;
  const assignedTeacherByStudent=new Map(students.map(student=>[student.id,student.assignedTeacherId]));
  const finalMap=new Map(),lockedExisting=new Set();
  for(const student of students){
    const prior=oldMap.get(student.id),attendedAbsent=!prior&&attendanceAbsent.has(student.id);
    const baseline=prior||{obtained:0,absent:attendedAbsent,updatedBy:null,markedBy:null};
    const mainTeacher=assignedTeacherByStudent.get(student.id)===user.teacherId;
    const priorAuthor=baseline.absent?baseline.markedBy:baseline.updatedBy;
    const locked=user.role==="teacher"&&(prior?!mainTeacher&&priorAuthor!==actor:attendedAbsent&&!mainTeacher);
    const hasSubmitted=map.has(student.id),submitted=map.get(student.id);
    if(locked){
      if(hasSubmitted&&(submitted===null?Boolean(prior||attendedAbsent):submitted.absent!==baseline.absent||!baseline.absent&&submitted.obtained!==baseline.obtained))academicFail("Only the student's assigned main teacher, the entering teacher, a helper or the owner can change this test row.",403);
      if(prior)lockedExisting.add(student.id);
      if(prior||attendedAbsent)finalMap.set(student.id,{obtained:baseline.obtained,absent:baseline.absent});
    }else{
      if(hasSubmitted){if(submitted===null)finalMap.delete(student.id);else finalMap.set(student.id,submitted);}
      else if(prior)finalMap.set(student.id,{obtained:prior.obtained,absent:prior.absent});
    }
  }
  const now=new Date().toISOString();
  const submissionEntries=students.map(student=>{
    const entry=finalMap.get(student.id),prior=oldMap.get(student.id);
    if(!entry)return {studentId:student.id,studentName:student.name,status:"blank",obtained:null,enteredBy:null,enteredAt:null};
    const changed=!prior||prior.absent!==entry.absent||!entry.absent&&prior.obtained!==entry.obtained;
    const absent=Boolean(entry.absent);
    return {studentId:student.id,studentName:student.name,status:absent?"absent":"marks",obtained:absent?null:Number(entry.obtained),
      enteredBy:changed?actor:(absent?prior?.markedBy:prior?.updatedBy)||actor,
      enteredAt:changed?now:(absent?prior?.absenceUpdatedAt:prior?.updatedAt)||now};
  });
  const testWasComplete=Boolean(previousTest?.completed_at)||(students.length>0&&students.every(student=>oldMap.has(student.id)));
  const listComplete=students.length>0&&students.every(student=>finalMap.has(student.id));
  if(previousTest&&testWasComplete&&user.role==="teacher"){
    const correctionChanges=[],initialEntries=[];
    for(const student of students){
      if(lockedExisting.has(student.id))continue;
      const prior=oldMap.get(student.id),next=finalMap.get(student.id);
      if(!prior){if(next)initialEntries.push({studentId:student.id,studentName:student.name,obtained:next.obtained,absent:next.absent});continue;}
      const nextObtained=next?next.obtained:null,nextAbsent=Boolean(next?.absent);
      if(prior.obtained!==nextObtained||prior.absent!==nextAbsent)correctionChanges.push({
        studentId:student.id,studentName:student.name,oldObtained:prior.obtained,newObtained:nextObtained,
        oldAbsent:prior.absent,newAbsent:nextAbsent
      });
    }
    const totalChanged=Number(previousTest.total_marks)!==total;
    if(totalChanged||correctionChanges.length||initialEntries.length){
      const pending=await academicBind(db,"SELECT id FROM sfa_portal_test_correction_requests WHERE test_id=? AND status='pending'",testId).first();
      if(pending)academicFail("A correction request for this test is already waiting for the owner. Wait for a decision before submitting another one.",409);
      const requestId="correction-"+crypto.randomUUID(),actor=user.username||user.name;
      const requestNote=typeof body.correctionNote==="string"?body.correctionNote.trim().replace(/\s+/g," ").slice(0,500):"";
      if(!requestNote)academicFail("Enter a short reason for this correction request.");
      await academicBind(db,`INSERT INTO sfa_portal_test_correction_requests
        (id,test_id,test_date,class_name,subject_id,subject_name,requester_username,requester_name,request_note,old_total,new_total,changes_json,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,requestId,testId,testDate,className,subject.id,subject.name,actor,user.name||actor,
        requestNote,Number(previousTest.total_marks),total,
        JSON.stringify({changes:correctionChanges,initialEntries}),now).run();
      return {saved:false,requestPending:true,requestId,changed:correctionChanges.length,totalChanged};
    }
  }
  const statements=[academicBind(db,`INSERT INTO sfa_portal_tests(id,test_date,class_name,subject_id,total_marks,created_by,updated_at,completed_at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(test_date,class_name,subject_id) DO UPDATE SET total_marks=excluded.total_marks,updated_at=excluded.updated_at,completed_at=COALESCE(sfa_portal_tests.completed_at,excluded.completed_at)`,testId,testDate,className,subject.id,total,actor,now,(listComplete||testWasComplete)?(previousTest?.completed_at||now):null)];
  if(previousTotal&&Number(previousTotal.total_marks)!==total) statements.push(academicBind(db,`INSERT INTO sfa_portal_test_audit
    (test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_marks,new_marks,total_marks,changed_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`,testId,testDate,className,subject.name,"","Test total marks",actor,Number(previousTotal.total_marks),total,total,now));
  for(const student of students){
    if(lockedExisting.has(student.id))continue;
    const entry=finalMap.get(student.id);
    if(entry&&map.has(student.id))statements.push(academicBind(db,"DELETE FROM sfa_portal_test_deletions WHERE test_id=? AND student_id=?",testId,student.id));
    if(!entry){
      const previous=oldMap.get(student.id);
      statements.push(academicBind(db,"INSERT INTO sfa_portal_test_blanks(test_id,student_id,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(test_id,student_id) DO NOTHING",testId,student.id,actor,now));
      if(previous){
        statements.push(academicBind(db,"DELETE FROM sfa_portal_test_marks WHERE test_id=? AND student_id=?",testId,student.id));
        statements.push(academicBind(db,"DELETE FROM sfa_portal_test_absences WHERE test_id=? AND student_id=?",testId,student.id));
        if(previous.obtained!==null)statements.push(academicBind(db,`INSERT INTO sfa_portal_test_audit
          (test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_marks,new_marks,total_marks,changed_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`,testId,testDate,className,subject.name,student.id,student.name,actor,previous.obtained,"Blank",total,now));
        if(previous.absent)statements.push(academicBind(db,`INSERT INTO sfa_portal_test_status_audit
          (test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_status,new_status,total_marks,changed_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`,testId,testDate,className,subject.name,student.id,student.name,actor,"Absent","Blank",total,now));
      }else if(attendanceAbsent.has(student.id)&&!oldBlankIds.has(student.id)){
        statements.push(academicBind(db,`INSERT INTO sfa_portal_test_status_audit
          (test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_status,new_status,total_marks,changed_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`,testId,testDate,className,subject.name,student.id,student.name,actor,"Absent","Blank",total,now));
      }
      continue;
    }
    const {obtained,absent}=entry;
    const previous=oldMap.get(student.id);
    statements.push(academicBind(db,"DELETE FROM sfa_portal_test_blanks WHERE test_id=? AND student_id=?",testId,student.id));
    statements.push(academicBind(db,`INSERT INTO sfa_portal_test_marks(test_id,student_id,obtained,updated_by,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(test_id,student_id) DO UPDATE SET obtained=excluded.obtained,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,testId,student.id,obtained,actor,now));
    if(previous===undefined||previous.obtained!==obtained) statements.push(academicBind(db,`INSERT INTO sfa_portal_test_audit
      (test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_marks,new_marks,total_marks,changed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,testId,testDate,className,subject.name,student.id,student.name,actor,previous?.obtained??null,obtained,total,now));
    if(absent)statements.push(academicBind(db,`INSERT INTO sfa_portal_test_absences(test_id,student_id,marked_by,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(test_id,student_id) DO UPDATE SET marked_by=excluded.marked_by,updated_at=excluded.updated_at`,testId,student.id,actor,now));
    else statements.push(academicBind(db,"DELETE FROM sfa_portal_test_absences WHERE test_id=? AND student_id=?",testId,student.id));
    if((previous?.absent||false)!==absent)statements.push(academicBind(db,`INSERT INTO sfa_portal_test_status_audit
      (test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_status,new_status,total_marks,changed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,testId,testDate,className,subject.name,student.id,student.name,actor,previous?(previous.absent?"Absent":"Present"):null,absent?"Absent":"Present",total,now));
  }
  statements.push(academicBind(db,`INSERT INTO sfa_portal_test_submissions(id,test_id,submitted_by,submitted_name,submitted_teacher_id,submitted_at,source,entries_json)
    VALUES(?,?,?,?,?,?,'live',?)`,"test-submission-"+crypto.randomUUID(),testId,actor,user.name||actor,user.role==="teacher"?user.teacherId:null,now,JSON.stringify(submissionEntries)));
  await db.batch(statements);
  return {saved:true,testId,changed:statements.length-2,complete:listComplete||testWasComplete};
}

export async function ensurePortalAcademicSchema(db){return ensureSchema(db);}

async function saveStudentLogin(db,body) {
  const studentId=typeof body.studentId==="string"?body.studentId:"";
  const username=typeof body.username==="string"?body.username.trim().toLowerCase():"";
  const active=body.active!==false;
  if(!studentId||! /^[a-z0-9][a-z0-9._-]{2,39}$/.test(username)||username==="owner") academicFail("Enter a student username with 3–40 lowercase letters, numbers, dots, hyphens or underscores.");
  const student=await academicBind(db,"SELECT id,active FROM sfa_students WHERE id=?",studentId).first();
  if(!student||!student.active) academicFail("Student login can only be set for an active student.");
  const existing=await academicBind(db,"SELECT username FROM sfa_portal_student_users WHERE student_id=?",studentId).first();
  const staff=await academicBind(db,"SELECT username FROM sfa_portal_users WHERE username=?",username).first();
  const other=await academicBind(db,"SELECT student_id FROM sfa_portal_student_users WHERE username=?",username).first();
  if(staff||(other&&other.student_id!==studentId)) academicFail("That username is already assigned.",409);
  const password=body.password;
  if((!existing||typeof password==="string"&&password.length>0)&&
    (typeof password!=="string"||password.length<7||password.length>160)) academicFail("Use a student password with 7–160 characters.");
  if(!existing&&!active) academicFail("Create the student login before disabling it.");
  if(!password){
    await db.batch([
      academicBind(db,"UPDATE sfa_portal_student_users SET username=?,active=?,updated_at=CURRENT_TIMESTAMP WHERE student_id=?",username,Number(active),studentId),
      ...(existing&&(existing.username!==username||!active)?[academicBind(db,"DELETE FROM sfa_portal_sessions WHERE username=?",existing.username)]:[])
    ]);
    return {saved:true};
  }
  const salt=Array.from(crypto.getRandomValues(new Uint8Array(24)),byte=>byte.toString(16).padStart(2,"0")).join("");
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
  const hash=Array.from(new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:new TextEncoder().encode(salt),iterations:100000},key,256)),byte=>byte.toString(16).padStart(2,"0")).join("");
  await academicBind(db,`INSERT INTO sfa_portal_student_users(username,student_id,salt,password_hash,active) VALUES(?,?,?,?,?)
    ON CONFLICT(student_id) DO UPDATE SET username=excluded.username,salt=excluded.salt,password_hash=excluded.password_hash,active=excluded.active,updated_at=CURRENT_TIMESTAMP`,username,studentId,salt,hash,Number(active)).run();
  await academicBind(db,"DELETE FROM sfa_portal_sessions WHERE username=?",existing?.username||username).run();
  return {saved:true};
}

async function ownerSettings(db, method, body, user) {
  if(method==="GET"){
    const classes=await getPortalClasses(db,true);
    const [subjects,permissions,tabs,students,studentLogins,passSetting,policyRows,teacherWorkRules,individualPermissions]=await Promise.all([
      academicBind(db,"SELECT id,name,active FROM sfa_portal_subjects ORDER BY active DESC,name COLLATE NOCASE").all(),
      academicBind(db,"SELECT teacher_id AS teacherId,permission FROM sfa_portal_teacher_permissions").all(),
      academicBind(db,"SELECT role,tab_id AS tabId,enabled FROM sfa_portal_tab_settings ORDER BY role,tab_id").all(),
      academicBind(db,`SELECT s.id,s.name,s.class_name AS className,group_concat(ss.subject_id) AS subjectIds
        FROM sfa_students s LEFT JOIN sfa_portal_student_subjects ss ON ss.student_id=s.id
        WHERE s.active=1
        GROUP BY s.id ORDER BY s.class_name COLLATE NOCASE,s.name COLLATE NOCASE`).all(),
      academicBind(db,"SELECT student_id AS studentId,username,active FROM sfa_portal_student_users").all(),
      academicBind(db,"SELECT setting_value FROM sfa_portal_academic_settings WHERE setting_key='pass_percent'").first(),
      academicBind(db,"SELECT setting_key AS key,setting_value AS value FROM sfa_portal_policy_settings").all(),
      academicBind(db,"SELECT teacher_id AS teacherId,rule_key AS key,enabled FROM sfa_portal_teacher_work_rules").all(),
      academicBind(db,"SELECT role,user_key AS userKey,permission,enabled FROM sfa_portal_individual_permissions ORDER BY role,user_key,permission").all()
    ]);
    const loginMap=new Map(studentLogins.results.map(login=>[login.studentId,login]));
    const policies={teacher_today_attendance_edit:true,teacher_previous_attendance:false,teacher_previous_tests:true,teacher_edit_test_marks:true,student_class_results:false};
    for(const policy of policyRows.results)policies[policy.key]=policy.value==="1";
    const teacherRules={};for(const row of teacherWorkRules.results){if(!teacherRules[row.teacherId])teacherRules[row.teacherId]={};teacherRules[row.teacherId][row.key]=Boolean(row.enabled);}
    return {subjects:subjects.results,permissions:permissions.results,tabs:tabs.results,individualPermissions:individualPermissions.results.map(row=>({...row,enabled:Boolean(row.enabled)})),policies,teacherWorkRules:teacherRules,passPercent:Number(passSetting?.setting_value||50),students:students.results.map(student=>({...student,subjectIds:student.subjectIds?student.subjectIds.split(","):[],login:loginMap.get(student.id)||null})),classes};
  }
  const action=body.action;
  if(action==="classAdd"){
    const name=typeof body.name==="string"?body.name.trim().replace(/\s+/g," "):"";
    if(!name||name.length>60||/[\x00-\x1f\x7f]/.test(name)||name==="*")academicFail("Class name is required and must be 60 characters or fewer.");
    const existing=await academicBind(db,"SELECT active,parent_class_name FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE",name).first();
    if(existing?.active)academicFail("That class is already active.",409);
    if(existing?.parent_class_name)academicFail("That class name already belongs to a section. Use the section controls to restore or rename it.",409);
    if(existing)await academicBind(db,"UPDATE sfa_portal_classes SET active=1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE class_name=? COLLATE NOCASE",user.username||user.name||"owner",name).run();
    else await academicBind(db,"INSERT INTO sfa_portal_classes(class_name,active,position,updated_by,parent_class_name,section_name) VALUES(?,1,(SELECT COALESCE(MAX(position),-1)+1 FROM sfa_portal_classes),?,NULL,NULL)",name,user.username||user.name||"owner").run();
    return {saved:true,classes:await getPortalClasses(db,true)};
  }
  if(action==="classSectionAdd"){
    const parentName=cleanClassPart(body.parentClassName,"Parent class",60),sectionName=cleanClassPart(body.sectionName,"Section name",40);
    const parent=await academicBind(db,"SELECT class_name,test_session_enabled,subject_assignable FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE AND active=1 AND parent_class_name IS NULL",parentName).first();
    if(!parent)academicFail("Choose an active parent class, not another section.");
    const name=classSectionLabel(parent.class_name,sectionName);
    if(name.length>60)academicFail("The combined class and section name must be 60 characters or fewer.");
    const existing=await academicBind(db,"SELECT active,parent_class_name,section_name FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE",name).first();
    if(existing&&String(existing.parent_class_name||"").toLocaleLowerCase()!==String(parent.class_name).toLocaleLowerCase())academicFail("That combined class name already belongs to a different class.",409);
    if(existing?.active)academicFail("That section already exists for this class.",409);
    if(existing)await academicBind(db,"UPDATE sfa_portal_classes SET active=1,position=(SELECT position FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE),test_session_enabled=?,subject_assignable=?,section_name=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE class_name=? COLLATE NOCASE",
      parent.class_name,Number(parent.test_session_enabled),Number(parent.subject_assignable),sectionName,user.username||user.name||"owner",name).run();
    else await academicBind(db,`INSERT INTO sfa_portal_classes(class_name,active,position,updated_by,test_session_enabled,subject_assignable,parent_class_name,section_name)
      VALUES(?,1,(SELECT position FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE),?,?,?,?,?)`,name,parent.class_name,user.username||user.name||"owner",Number(parent.test_session_enabled),Number(parent.subject_assignable),parent.class_name,sectionName).run();
    return {saved:true,classes:await getPortalClasses(db,true)};
  }
  if(action==="classSectionUpdate"){
    const oldName=cleanClassPart(body.oldName,"Current section",60),sectionName=cleanClassPart(body.sectionName,"Section name",40);
    const existing=await academicBind(db,"SELECT class_name,parent_class_name,section_name,test_session_enabled,subject_assignable FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE AND parent_class_name IS NOT NULL",oldName).first();
    if(!existing)academicFail("That section no longer exists. Refresh the class list.",404);
    const parent=await academicBind(db,"SELECT class_name FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE",existing.parent_class_name).first();
    if(!parent)academicFail("The parent class for this section no longer exists.",409);
    const name=classSectionLabel(parent.class_name,sectionName);
    await renameClassSet(db,[{oldName:existing.class_name,name,parentClassName:parent.class_name,sectionName,testSession:body.testSession===undefined?existing.test_session_enabled:body.testSession,subjectAssignable:body.subjectAssignable===undefined?existing.subject_assignable:body.subjectAssignable}],user.username||user.name||"owner");
    return {saved:true,classes:await getPortalClasses(db,true)};
  }
  if(action==="classUpdate"){
    const oldName=typeof body.oldName==="string"?body.oldName.trim():"",name=typeof body.name==="string"?body.name.trim().replace(/\s+/g," "):"";
    if(!oldName||!name||name.length>60||/[\x00-\x1f\x7f]/.test(name)||name==="*")academicFail("Enter a class name with 1–60 characters.");
    const existing=await academicBind(db,"SELECT class_name,parent_class_name,section_name,test_session_enabled,subject_assignable FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE",oldName).first();
    if(!existing)academicFail("That class no longer exists. Refresh the class list.",404);
    if(existing.parent_class_name)academicFail("Rename a section through its section controls so its parent and history stay linked.");
    const testSession=typeof body.testSession==="boolean"?Number(body.testSession):Number(existing.test_session_enabled);
    const subjectAssignable=typeof body.subjectAssignable==="boolean"?Number(body.subjectAssignable):Number(existing.subject_assignable);
    const children=(await academicBind(db,"SELECT class_name,section_name,test_session_enabled,subject_assignable FROM sfa_portal_classes WHERE parent_class_name=? COLLATE NOCASE",existing.class_name).all()).results;
    const changes=[{oldName:existing.class_name,name,parentClassName:null,sectionName:null,testSession,subjectAssignable},...children.map(child=>({
      oldName:child.class_name,name:classSectionLabel(name,child.section_name),parentClassName:name,sectionName:child.section_name,
      testSession,subjectAssignable
    }))];
    await renameClassSet(db,changes,user.username||user.name||"owner");
    return {saved:true,classes:await getPortalClasses(db,true)};
  }
  if(action==="classRemove"){
    const name=typeof body.name==="string"?body.name.trim():"";
    const existing=await academicBind(db,"SELECT class_name FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE AND active=1",name).first();
    if(!existing)academicFail("Choose an active class.",404);
    const activeStudents=await academicBind(db,"SELECT COUNT(*) AS total FROM sfa_students WHERE class_name=? COLLATE NOCASE AND active=1",existing.class_name).first();
    if(Number(activeStudents?.total||0)>0)academicFail("Move or archive all active students from this class before removing it.",409);
    if(await academicBind(db,"SELECT 1 FROM sfa_portal_classes WHERE parent_class_name=? COLLATE NOCASE AND active=1 LIMIT 1",existing.class_name).first())academicFail("Archive the class sections before removing the parent class.",409);
    await academicBind(db,"UPDATE sfa_portal_classes SET active=0,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE class_name=? COLLATE NOCASE",user.username||user.name||"owner",existing.class_name).run();
    return {saved:true,classes:await getPortalClasses(db,true)};
  }
  if(action==="classRestore"){
    const name=typeof body.name==="string"?body.name.trim():"";
    const existing=await academicBind(db,"SELECT class_name,parent_class_name FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE",name).first();
    if(!existing)academicFail("That class is not in the archived class list.",404);
    if(existing.parent_class_name&&!await academicBind(db,"SELECT 1 FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE AND active=1",existing.parent_class_name).first())academicFail("Restore the parent class before restoring this section.",409);
    await academicBind(db,"UPDATE sfa_portal_classes SET active=1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE class_name=? COLLATE NOCASE",user.username||user.name||"owner",existing.class_name).run();
    return {saved:true,classes:await getPortalClasses(db,true)};
  }
  if(action==="classDelete"){
    const name=typeof body.name==="string"?body.name.trim():"";
    const existing=await academicBind(db,"SELECT class_name,active FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE",name).first();
    if(!existing)academicFail("That class or section no longer exists. Refresh the class list.",404);
    if(Number(existing.active))academicFail("Archive the class or section before deleting it permanently.",409);
    const reference=await classDeletionReference(db,existing.class_name);
    if(reference)academicFail("This archived entry is still used by "+reference+". It must stay archived so those records remain intact.",409);
    await academicBind(db,"DELETE FROM sfa_portal_classes WHERE class_name=? COLLATE NOCASE AND active=0",existing.class_name).run();
    return {saved:true,classes:await getPortalClasses(db,true)};
  }
  if(action==="subject"){
    const name=typeof body.name==="string"?body.name.trim().replace(/\s+/g," "):"";
    if(!name||name.length>60||/[\x00-\x1f\x7f]/.test(name)) academicFail("Subject name is required and must be 60 characters or fewer.");
    if(typeof body.id==="string"){
      const existing=await academicBind(db,"SELECT id,name FROM sfa_portal_subjects WHERE id=?",body.id).first();if(!existing)academicFail("That subject no longer exists.",404);
      const duplicate=await academicBind(db,"SELECT id FROM sfa_portal_subjects WHERE name=? COLLATE NOCASE AND id<>?",name,body.id).first();if(duplicate)academicFail("Another subject already uses that name.",409);
      const statements=[academicBind(db,"UPDATE sfa_portal_subjects SET name=?,active=? WHERE id=?",name,body.active===false?0:1,body.id)];
      if(name!==existing.name){
        statements.push(academicBind(db,"UPDATE sfa_portal_test_audit SET subject_name=? WHERE subject_name=?",name,existing.name));
        statements.push(academicBind(db,"UPDATE sfa_portal_test_status_audit SET subject_name=? WHERE subject_name=?",name,existing.name));
        statements.push(academicBind(db,"UPDATE sfa_portal_test_correction_requests SET subject_name=? WHERE subject_id=?",name,body.id));
      }
      await db.batch(statements);
      return {saved:true};
    }
    const id="subject-"+crypto.randomUUID();
    await academicBind(db,"INSERT INTO sfa_portal_subjects(id,name) VALUES(?,?)",id,name).run();
    return {saved:true,id};
  }
  if(action==="subjectDelete"){
    const id=typeof body.id==="string"?body.id:"";const subject=await academicBind(db,"SELECT id,name FROM sfa_portal_subjects WHERE id=?",id).first();
    if(!subject)academicFail("That subject no longer exists.",404);
    const [enrollment,tests]=await Promise.all([
      academicBind(db,"SELECT COUNT(*) AS total FROM sfa_portal_student_subjects WHERE subject_id=?",id).first(),
      academicBind(db,"SELECT COUNT(*) AS total FROM sfa_portal_tests WHERE subject_id=?",id).first()
    ]);
    if(Number(enrollment?.total||0)||Number(tests?.total||0))academicFail("This subject has student assignments or test history. Deactivate it to retain those records.",409);
    await academicBind(db,"DELETE FROM sfa_portal_subjects WHERE id=?",id).run();return {saved:true};
  }
  if(action==="testPermission"){
    const teacher=await academicBind(db,"SELECT id FROM sfa_teachers WHERE id=?",body.teacherId).first();
    if(!teacher) academicFail("Choose an existing teacher.");
    if(body.enabled===true) await academicBind(db,"INSERT INTO sfa_portal_teacher_permissions(teacher_id,permission,granted_by) VALUES(?,'test_marks',?) ON CONFLICT(teacher_id,permission) DO UPDATE SET granted_by=excluded.granted_by,changed_at=CURRENT_TIMESTAMP",teacher.id,user.username||user.name).run();
    else await academicBind(db,"DELETE FROM sfa_portal_teacher_permissions WHERE teacher_id=? AND permission='test_marks'",teacher.id).run();
    return {saved:true};
  }
  if(action==="tab"){
    if(!["teacher","helper","student"].includes(body.role)||typeof body.tabId!=="string"||! /^[a-z][a-z0-9_-]{1,40}$/.test(body.tabId)||!roleFeatures[body.role]?.includes(body.tabId)||typeof body.enabled!=="boolean") academicFail("Choose a valid role, tab and access setting.");
    await academicBind(db,"INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES(?,?,?,?) ON CONFLICT(role,tab_id) DO UPDATE SET enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",body.role,body.tabId,Number(body.enabled),user.username||user.name).run();
    return {saved:true};
  }
  if(action==="rolePermissions"){
    const {role,permissions,policies}=body;
    if(!["teacher","helper","student"].includes(role)||!Array.isArray(permissions)||permissions.length>20||!Array.isArray(policies)||policies.length>10)academicFail("Choose a role and valid group permissions.");
    const seenPermissions=new Set(),seenPolicies=new Set(),actor=user.username||user.name||"owner",statements=[];
    const allowedPolicies=role==="teacher"?new Set(["teacher_today_attendance_edit","teacher_previous_attendance","teacher_previous_tests","teacher_edit_test_marks"]):role==="student"?new Set(["student_class_results"]):new Set();
    for(const row of permissions){
      if(!row||typeof row.tabId!=="string"||!roleFeatures[role]?.includes(row.tabId)||seenPermissions.has(row.tabId)||typeof row.enabled!=="boolean")academicFail("One or more group permissions are invalid.");
      seenPermissions.add(row.tabId);
      statements.push(academicBind(db,"INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES(?,?,?,?) ON CONFLICT(role,tab_id) DO UPDATE SET enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",role,row.tabId,Number(row.enabled),actor));
      if(role==="student"&&row.tabId==="student_class_results")statements.push(academicBind(db,"INSERT INTO sfa_portal_policy_settings(setting_key,setting_value,updated_by) VALUES('student_class_results',?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",row.enabled?"1":"0",actor));
    }
    for(const row of policies){
      if(!row||!allowedPolicies.has(row.key)||seenPolicies.has(row.key)||typeof row.enabled!=="boolean")academicFail("One or more group work rules are invalid.");
      seenPolicies.add(row.key);
      statements.push(academicBind(db,"INSERT INTO sfa_portal_policy_settings(setting_key,setting_value,updated_by) VALUES(?,?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",row.key,row.enabled?"1":"0",actor));
    }
    if(!statements.length)academicFail("Choose at least one group permission to save.");
    await db.batch(statements);
    return {saved:true,role,count:permissions.length+policies.length};
  }
  if(action==="individualPermission"){
    const {role,userKey,permission,enabled,inherit}=body;
    if(!["teacher","helper","student"].includes(role)||typeof userKey!=="string"||!userKey.trim()||userKey.length>160||!roleFeatures[role]?.includes(permission)||typeof inherit!=="boolean"||(!inherit&&typeof enabled!=="boolean"))academicFail("Choose a valid individual portal permission.");
    const key=userKey.trim();
    const exists=role==="teacher"
      ? await academicBind(db,"SELECT 1 FROM sfa_portal_users WHERE role='teacher' AND teacher_id=? AND active=1 LIMIT 1",key).first()
      : role==="student"
        ? await academicBind(db,"SELECT 1 FROM sfa_portal_student_users WHERE student_id=? AND active=1 LIMIT 1",key).first()
        : await academicBind(db,"SELECT 1 FROM sfa_portal_users WHERE role='helper' AND username=? AND active=1 LIMIT 1",key).first();
    if(!exists)academicFail("Choose a person with an active portal account.",404);
    if(inherit)await academicBind(db,"DELETE FROM sfa_portal_individual_permissions WHERE role=? AND user_key=? AND permission=?",role,key,permission).run();
    else await academicBind(db,"INSERT INTO sfa_portal_individual_permissions(role,user_key,permission,enabled,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(role,user_key,permission) DO UPDATE SET enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",role,key,permission,Number(enabled),user.username||user.name).run();
    return {saved:true,role,userKey:key,permission,inherit};
  }
  if(action==="individualPermissions"){
    const {role,userKey,permissions}=body;
    if(!["teacher","helper","student"].includes(role)||typeof userKey!=="string"||!userKey.trim()||userKey.length>160||!Array.isArray(permissions)||!permissions.length||permissions.length>40)academicFail("Choose a person and a valid set of permissions.");
    const key=userKey.trim(),seen=new Set();
    for(const row of permissions){
      if(!row||!roleFeatures[role]?.includes(row.permission)||seen.has(row.permission)||typeof row.inherit!=="boolean"||(!row.inherit&&typeof row.enabled!=="boolean"))academicFail("One or more individual permissions are invalid.");
      seen.add(row.permission);
    }
    const exists=role==="teacher"
      ? await academicBind(db,"SELECT 1 FROM sfa_portal_users WHERE role='teacher' AND teacher_id=? AND active=1 LIMIT 1",key).first()
      : role==="student"
        ? await academicBind(db,"SELECT 1 FROM sfa_portal_student_users WHERE student_id=? AND active=1 LIMIT 1",key).first()
        : await academicBind(db,"SELECT 1 FROM sfa_portal_users WHERE role='helper' AND username=? AND active=1 LIMIT 1",key).first();
    if(!exists)academicFail("Choose a person with an active portal account.",404);
    const statements=permissions.map(row=>row.inherit
      ? academicBind(db,"DELETE FROM sfa_portal_individual_permissions WHERE role=? AND user_key=? AND permission=?",role,key,row.permission)
      : academicBind(db,"INSERT INTO sfa_portal_individual_permissions(role,user_key,permission,enabled,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(role,user_key,permission) DO UPDATE SET enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",role,key,row.permission,Number(row.enabled),user.username||user.name));
    await db.batch(statements);
    return {saved:true,role,userKey:key,count:permissions.length};
  }
  if(action==="policy"){
    const allowed=new Set(["teacher_today_attendance_edit","teacher_previous_attendance","teacher_previous_tests","teacher_edit_test_marks","student_class_results"]);
    if(!allowed.has(body.key)||typeof body.enabled!=="boolean")academicFail("Choose a valid teacher work setting.");
    await academicBind(db,"INSERT INTO sfa_portal_policy_settings(setting_key,setting_value,updated_by) VALUES(?,?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",body.key,body.enabled?"1":"0",user.username||user.name).run();
    if(body.key==="student_class_results")await academicBind(db,"INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('student','student_class_results',?,?) ON CONFLICT(role,tab_id) DO UPDATE SET enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",Number(body.enabled),user.username||user.name).run();
    return {saved:true,key:body.key,enabled:body.enabled};
  }
  if(action==="teacherRule"){
    if(!teacherRuleKeys.has(body.key)||(body.inherit!==true&&typeof body.enabled!=="boolean"))academicFail("Choose a valid per-teacher work permission.");
    const teacher=await academicBind(db,"SELECT id FROM sfa_teachers WHERE id=?",body.teacherId).first();if(!teacher)academicFail("Choose an existing teacher.");
    if(body.inherit===true){await academicBind(db,"DELETE FROM sfa_portal_teacher_work_rules WHERE teacher_id=? AND rule_key=?",teacher.id,body.key).run();return {saved:true,teacherId:teacher.id,key:body.key,inherit:true};}
    await academicBind(db,`INSERT INTO sfa_portal_teacher_work_rules(teacher_id,rule_key,enabled,updated_by) VALUES(?,?,?,?)
      ON CONFLICT(teacher_id,rule_key) DO UPDATE SET enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`,teacher.id,body.key,Number(body.enabled),user.username||user.name).run();
    return {saved:true,teacherId:teacher.id,key:body.key,enabled:body.enabled};
  }
  if(action==="studentSubjects"){
    if(typeof body.studentId!=="string"||!Array.isArray(body.subjectIds)||body.subjectIds.length>100) academicFail("Student subject selection is invalid.");
    const student=await academicBind(db,"SELECT id,class_name AS className FROM sfa_students WHERE id=?",body.studentId).first();
    if(!student) academicFail("Student not found.",404);
    if(!(await getSubjectAssignableClasses(db)).includes(student.className)) academicFail("Test subjects can only be assigned to classes enabled for test subject enrollment.");
    const ids=[...new Set(body.subjectIds)];
    if(ids.some(id=>typeof id!=="string")) academicFail("Select valid subjects.");
    const allowed=await academicBind(db,`SELECT id FROM sfa_portal_subjects WHERE active=1 AND id IN (${ids.map(()=>"?").join(",")||"NULL"})`,...ids).all();
    if(allowed.results.length!==ids.length) academicFail("One or more selected subjects are unavailable.");
    await db.batch([
      academicBind(db,"DELETE FROM sfa_portal_student_subjects WHERE student_id=?",student.id),
      ...ids.map(id=>academicBind(db,"INSERT INTO sfa_portal_student_subjects(student_id,subject_id) VALUES(?,?)",student.id,id))
    ]);
    return {saved:true};
  }
  if(action==="studentLogin") return saveStudentLogin(db,body);
  if(action==="removeStudentLogin"){
    if(typeof body.studentId!=="string"||!body.studentId)academicFail("Choose a student.");
    const existing=await academicBind(db,"SELECT username FROM sfa_portal_student_users WHERE student_id=?",body.studentId).first();
    if(!existing)academicFail("This student has no sign-in to remove.",404);
    await db.batch([
      academicBind(db,"DELETE FROM sfa_portal_sessions WHERE username=?",existing.username),
      academicBind(db,"DELETE FROM sfa_portal_student_users WHERE student_id=?",body.studentId)
    ]);
    return {removed:true,studentId:body.studentId};
  }
  if(action==="passPercent"){
    const value=Number(body.value);
    if(!Number.isFinite(value)||value<1||value>100) academicFail("Passing threshold must be between 1% and 100%.");
    await academicBind(db,"UPDATE sfa_portal_academic_settings SET setting_value=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE setting_key='pass_percent'",String(value),user.username||user.name).run();
    return {saved:true,passPercent:value};
  }
  academicFail("Unknown owner setting.");
}

export async function handlePortalAcademics(request,env,user,body){
  const url=new URL(request.url);
  if(url.pathname!=="/portal/api/tests"&&url.pathname!=="/portal/api/tests/review"&&url.pathname!=="/portal/api/tests/requests"&&url.pathname!=="/portal/api/tests/delete"&&url.pathname!=="/portal/api/owner"&&url.pathname!=="/portal/api/tests/report"&&url.pathname!=="/portal/api/access") return null;
  try{
    await ensureSchema(env.DB);
    if(url.pathname==="/portal/api/access"){
      if(request.method!=="GET")return academicJson({error:"Method unavailable."},405);
      const defaults={teacher_today_attendance_edit:true,teacher_previous_attendance:false,teacher_previous_tests:true,teacher_edit_test_marks:true,student_class_results:false};
      const [features,settings,rules]=await Promise.all([
        owner(user)?Promise.resolve({}):roleAccess(env.DB,user),
        env.DB.prepare("SELECT setting_key,setting_value FROM sfa_portal_policy_settings").all(),
        user.role==="teacher"&&user.teacherId?academicBind(env.DB,"SELECT rule_key,enabled FROM sfa_portal_teacher_work_rules WHERE teacher_id=?",user.teacherId).all():Promise.resolve({results:[]})
      ]);
      const settingMap=new Map(settings.results.map(row=>[row.setting_key,row.setting_value==="1"]));
      const ruleMap=new Map(rules.results.map(row=>[row.rule_key,Boolean(row.enabled)]));
      const policies=Object.fromEntries(Object.entries(defaults).map(([key,fallback])=>[key,key==="student_class_results"?
        (owner(user)||Boolean(features[key])):user.role==="teacher"&&ruleMap.has(key)?ruleMap.get(key):settingMap.has(key)?settingMap.get(key):fallback]));
      return academicJson({features,owner:owner(user),policies});
    }else if(url.pathname==="/portal/api/tests/delete"){
      if(request.method!=="PUT")return academicJson({error:"Method unavailable."},405);
      return academicJson(await deleteTestRecords(env.DB,user,body));
    }else if(url.pathname==="/portal/api/tests/review"){
      if(request.method!=="GET")return academicJson({error:"Method unavailable."},405);
      return academicJson(await getOwnerTestReview(env.DB,url,user));
    }else if(url.pathname==="/portal/api/tests"){
      if(request.method==="GET"){
        if(!(await permitted(env.DB,user))) return academicJson({error:"The owner has not granted test-mark access to this teacher."},403);
        return academicJson(await getTests(env.DB,url,user));
      }
      if(request.method==="PUT") return academicJson(await saveTest(env.DB,user,body));
    }else if(url.pathname==="/portal/api/tests/requests"){
      if(request.method==="GET")return academicJson(await listCorrectionRequests(env.DB,url,user));
      if(request.method==="PUT"){
        const result=await reviewCorrectionRequest(env.DB,user,body);
        return academicJson(result.stale?{...result,error:"Saved test data changed after this request was submitted. The request was closed as stale; review the current result before submitting another."}:result,result.stale?409:200);
      }
    }else if(url.pathname==="/portal/api/tests/report"){
      if(request.method==="GET") return academicJson(await getTestReport(env.DB,url,user));
    }else{
      if(!owner(user)) return academicJson({error:"Only the owner can control portal permissions and settings."},403);
      if(request.method==="GET") return academicJson(await ownerSettings(env.DB,request.method,body,user));
      if(request.method==="PUT") return academicJson(await ownerSettings(env.DB,request.method,body,user));
    }
    return academicJson({error:"Method unavailable."},405);
  }catch(error){
    if(error instanceof AcademicError) return academicJson({error:error.message},error.status);
    if(error?.message?.includes("UNIQUE constraint failed")) return academicJson({error:"That subject already exists."},409);
    const detail=String(error?.message||error||"Unknown database error").replace(/[\r\n\t]+/g," ").slice(0,240);
    console.error("SFA portal academic operation failed",url.pathname,error?.name||"Error",detail);
    return academicJson({error:"The portal could not complete this request. Check the database setup and try again."},500);
  }
}

export const portalTestClasses = ["Pre 9th","9th","10th","11th","12th"];
