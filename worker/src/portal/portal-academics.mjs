const eligibleClasses = ["Pre 9th", "9th", "10th", "11th", "12th"];
const subjectClasses = [...eligibleClasses, "Extra"];
const classes = ["Nursery", "Prep", "Extra", "1", "2", "3", "4", "5", "6", "7", "8", "Pre 9th", "9th", "10th", "11th", "12th"];
let schemaPromise;

class AcademicError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const academicFail = (message, status) => { throw new AcademicError(message, status); };
const academicBind = (db, sql, ...args) => db.prepare(sql).bind(...args);
const academicJson = (value, status = 200) => Response.json(value, {status, headers:{"Cache-Control":"no-store"}});
const owner = user => user.role === "owner";
const roleFeatures = {teacher:["attendance","attendance_insights","tests","profile","announcements"],helper:["attendance","tests","announcements"],student:["results","learning","conversation","profile","announcements"]};
const validDate = value => {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d$/.test(value)) academicFail("Enter a valid test date.");
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0,10) !== value) academicFail("Enter a valid test date.");
  if (value > new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())) academicFail("Test date cannot be in the future.");
  return value;
};
const schema = `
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
  UNIQUE(test_date,class_name,subject_id)
);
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
CREATE TABLE IF NOT EXISTS sfa_portal_tab_settings (
  role TEXT NOT NULL CHECK(role IN ('teacher','helper','student')), tab_id TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(role,tab_id)
);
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
  ('teacher_previous_attendance','0','system'),('teacher_previous_tests','1','system'),('teacher_edit_test_marks','1','system'),('student_class_results','0','system')
  ON CONFLICT(setting_key) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('student','results',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','attendance',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('teacher','attendance_insights',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('helper','attendance',1,'system')
  ON CONFLICT(role,tab_id) DO NOTHING;
INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('helper','tests',1,'system')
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
  if (!schemaPromise) schemaPromise = Promise.resolve().then(async()=>{
    for (const statement of schema.split(";").map(value=>value.trim()).filter(Boolean)) {
      await db.prepare(statement).run();
    }
  }).catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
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
  const row=await academicBind(db,"SELECT enabled FROM sfa_portal_tab_settings WHERE role=? AND tab_id=?",user.role,tabId).first();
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
  return Object.fromEntries(await Promise.all(features.map(async feature=>[feature,await portalFeatureAllowed(db,user,feature)])));
}

async function testRoster(db, className, subjectId) {
  return (await academicBind(db, `SELECT s.id,s.name,s.class_name,s.teacher_id AS assignedTeacherId FROM sfa_students s
    JOIN sfa_portal_student_subjects ss ON ss.student_id=s.id
    JOIN sfa_portal_subjects p ON p.id=ss.subject_id AND p.active=1
    WHERE s.class_name=? COLLATE NOCASE AND s.active=1 AND p.id=? ORDER BY s.name COLLATE NOCASE`, className, subjectId).all()).results;
}
async function attendanceAbsencesForTest(db,date,className,subjectId){
  const rows=await academicBind(db,`SELECT s.id AS studentId,MAX(CASE WHEN json_extract(mark.value,'$[1]')='A' THEN 1 ELSE 0 END) AS absent
    FROM sfa_students s JOIN sfa_portal_student_subjects ss ON ss.student_id=s.id
    JOIN sfa_portal_subjects p ON p.id=ss.subject_id AND p.active=1
    JOIN sfa_submissions sub ON sub.day=?
    JOIN json_each(sub.marks_json) mark ON json_extract(mark.value,'$[0]')=s.id
    WHERE s.class_name=? COLLATE NOCASE AND s.active=1 AND p.id=?
    GROUP BY s.id`,date,className,subjectId).all();
  return new Set(rows.results.filter(row=>Boolean(row.absent)).map(row=>row.studentId));
}

async function getTests(db, url, user) {
  const date = url.searchParams.get("date") || "";
  const className = url.searchParams.get("className") || "";
  const subjectId = url.searchParams.get("subjectId") || "";
  const subjects = (await academicBind(db, "SELECT id,name FROM sfa_portal_subjects WHERE active=1 ORDER BY name COLLATE NOCASE").all()).results;
  let students = [];
  let test = null;
  let marks = {};
  let absences = {};
  let lockedStudents = {};
  let dailyMarks = [];
  if (date) {
    validDate(date);
    const actor=user.username||user.name;
    const visibility=owner(user)||user.role==="helper"?"":user.role==="teacher"?" AND (m.updated_by=? OR s.teacher_id=?)":" AND 1=0";
    const bindings=visibility? [date,actor,user.teacherId]:[date];
    const daily=await academicBind(db,`SELECT t.class_name AS className,t.subject_id AS subjectId,p.name AS subjectName,
      t.total_marks AS totalMarks,m.student_id AS studentId,s.name AS studentName,s.teacher_id AS assignedTeacherId,
      m.obtained,CASE WHEN a.student_id IS NULL THEN 0 ELSE 1 END AS absent,m.updated_by AS editor,
      CASE WHEN editor_user.role='teacher' THEN editor_user.name WHEN editor_user.role='helper' THEN editor_user.username ELSE m.updated_by END AS teacherName
      FROM sfa_portal_tests t JOIN sfa_portal_test_marks m ON m.test_id=t.id
      JOIN sfa_portal_subjects p ON p.id=t.subject_id JOIN sfa_students s ON s.id=m.student_id
      LEFT JOIN sfa_portal_test_absences a ON a.test_id=t.id AND a.student_id=m.student_id
      LEFT JOIN sfa_portal_users editor_user ON editor_user.username=m.updated_by
      WHERE t.test_date=?${visibility} ORDER BY t.class_name COLLATE NOCASE,s.name COLLATE NOCASE,p.name COLLATE NOCASE LIMIT 5001`,...bindings).all();
    if(daily.results.length>5000)academicFail("There are more than 5,000 test entries for this date. Select a class and subject to review marks.",413);
    dailyMarks=daily.results.map(row=>({...row,totalMarks:Number(row.totalMarks),obtained:Number(row.obtained),absent:Boolean(row.absent)}));
  }
  if (date && className && subjectId) {
    validDate(date);
    if(user.role==="teacher"&&date<pakistanToday()&&!(await teacherRuleEnabled(db,user.teacherId,"teacher_previous_tests",await policyEnabled(db,"teacher_previous_tests",true)))) academicFail("The owner has disabled entering marks for previous dates.",403);
    if (!eligibleClasses.includes(className)) academicFail("Tests are limited to Pre 9th, 9th, 10th, 11th and 12th.");
    students = await testRoster(db, className, subjectId);
    const attendanceAbsent=await attendanceAbsencesForTest(db,date,className,subjectId);
    const priorByStudent=new Map();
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
        const absent=attendanceAbsent.has(student.id);
        marks[student.id]=absent?0:"";absences[student.id]=absent;
        if(absent&&user.role==="teacher"&&student.assignedTeacherId!==user.teacherId){
          lockedStudents[student.id]="Marked absent in attendance. Only the assigned main teacher, a helper or the owner can replace this with obtained marks.";
        }
      }
    }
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
  const editAllowed=!test||user.role!=="teacher"||await teacherRuleEnabled(db,user.teacherId,"teacher_edit_test_marks",await policyEnabled(db,"teacher_edit_test_marks",true));
  return {classes:eligibleClasses,subjects,students,test:test && {id:test.id,totalMarks:test.total_marks},marks,absences,lockedStudents,dailyMarks,audit,auditOffset:auditOffsetRaw,auditHasMore,canEdit:editAllowed&&await permitted(db,user)};
}

async function getTestReport(db, url, user) {
  if (!owner(user) && user.role !== "student") academicFail("Only the owner or signed-in student can view test-session reports.", 403);
  if (user.role === "student" && !(await portalFeatureAllowed(db,user,"results"))) academicFail("The owner has disabled student results access.",403);
  const from = validDate(url.searchParams.get("from") || "");
  const to = validDate(url.searchParams.get("to") || "");
  if (from > to) academicFail("The start date must be on or before the end date.");
  const span = (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000;
  if (span > 3660) academicFail("Choose a date range of ten years or less.");
  const className = url.searchParams.get("className") || "";
  const requestedStudent = url.searchParams.get("studentId") || "";
  if (user.role === "student" && requestedStudent && requestedStudent !== user.studentId) academicFail("You can only view your own marks.",403);
  const studentId = user.role === "student" ? user.studentId : requestedStudent;
  const subjectId = url.searchParams.get("subjectId") || "";
  const markedBy = owner(user) ? (url.searchParams.get("markedBy") || "") : "";
  if (className && !eligibleClasses.includes(className)) academicFail("Choose an eligible test-session class.");
  if (studentId.length > 160 || subjectId.length > 160 || markedBy.length > 80) academicFail("The report filter is invalid.");

  const filters = ["t.test_date BETWEEN ? AND ?"];
  const values = [from, to];
  if (className) { filters.push("t.class_name=? COLLATE NOCASE"); values.push(className); }
  if (studentId) { filters.push("m.student_id=?"); values.push(studentId); }
  if (subjectId) { filters.push("t.subject_id=?"); values.push(subjectId); }
  if (markedBy) { filters.push("m.updated_by=?"); values.push(markedBy); }
  const result = await academicBind(db, `SELECT t.id AS testId,t.test_date AS date,t.class_name AS className,
    t.total_marks AS totalMarks,t.subject_id AS subjectId,p.name AS subjectName,
    m.student_id AS studentId,s.name AS studentName,m.obtained AS obtained,
    CASE WHEN absent.student_id IS NULL THEN 0 ELSE 1 END AS absent,
    CASE WHEN editor.role='teacher' THEN editor.name ELSE m.updated_by END AS markedBy
    FROM sfa_portal_tests t JOIN sfa_portal_subjects p ON p.id=t.subject_id
    JOIN sfa_portal_test_marks m ON m.test_id=t.id JOIN sfa_students s ON s.id=m.student_id
    LEFT JOIN sfa_portal_test_absences absent ON absent.test_id=m.test_id AND absent.student_id=m.student_id
    LEFT JOIN sfa_portal_users editor ON editor.username=m.updated_by AND editor.role='teacher'
    WHERE ${filters.join(" AND ")}
    ORDER BY t.test_date DESC,t.class_name COLLATE NOCASE,p.name COLLATE NOCASE,s.name COLLATE NOCASE LIMIT 10001`, ...values).all();
  if (result.results.length > 10000) academicFail("This report has more than 10,000 mark rows. Narrow the date range or select a class or student.", 413);
  const students = className&&owner(user)
    ? (await academicBind(db,"SELECT id,name,class_name AS className FROM sfa_students WHERE active=1 AND class_name=? COLLATE NOCASE ORDER BY name COLLATE NOCASE",className).all()).results
    : [...new Map(result.results.map(row => [row.studentId, {id:row.studentId,name:row.studentName,className:row.className}])).values()]
      .sort((a,b)=>a.className.localeCompare(b.className)||a.name.localeCompare(b.name));
  const tests = [...new Map(result.results.map(row => [row.testId, {id:row.testId,date:row.date,className:row.className,
    subjectId:row.subjectId,subjectName:row.subjectName,totalMarks:Number(row.totalMarks)}])).values()]
    .sort((a,b)=>a.date.localeCompare(b.date)||a.subjectName.localeCompare(b.subjectName));
  const subjects=user.role==="student"
    ? (await academicBind(db,`SELECT DISTINCT p.id,p.name,p.active FROM sfa_portal_subjects p
        JOIN sfa_portal_student_subjects ss ON ss.subject_id=p.id WHERE ss.student_id=? ORDER BY p.name COLLATE NOCASE`,studentId).all()).results
    : (await academicBind(db,"SELECT id,name,active FROM sfa_portal_subjects ORDER BY name COLLATE NOCASE").all()).results;
  const setting=await academicBind(db,"SELECT setting_value FROM sfa_portal_academic_settings WHERE setting_key='pass_percent'").first();
  let classSummary=null;
  if(user.role==="student"&&await policyEnabled(db,"student_class_results",false)){
    const own=await academicBind(db,"SELECT class_name AS className FROM sfa_students WHERE id=? AND active=1",studentId).first();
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
        WHERE ${classFilters.join(" AND ")}`,Number(setting?.setting_value||50),...classValues).first();
      if(Number(aggregate?.participants)>=5)classSummary={participants:Number(aggregate.participants),testRecords:Number(aggregate.testRecords),
        averagePercent:aggregate.averagePercent===null?null:Number(aggregate.averagePercent),passRate:aggregate.passRate===null?null:Number(aggregate.passRate)};
    }
  }
  const rows=result.results.map(row=>{
    const {markedBy:editorName,...publicRow}=row;
    return {...publicRow,totalMarks:Number(row.totalMarks),obtained:Number(row.obtained),absent:Boolean(row.absent),...(owner(user)?{markedBy:editorName}: {})};
  });
  return {rows,students,tests,subjects,passPercent:Number(setting?.setting_value||50),showEditors:owner(user),classSummary};
}

async function saveTest(db,user,body) {
  if (!(await permitted(db,user))) academicFail("The owner has not granted test-mark access to this teacher.",403);
  const testDate=validDate(body.date);
  if(user.role==="teacher"&&testDate<pakistanToday()&&!(await teacherRuleEnabled(db,user.teacherId,"teacher_previous_tests",await policyEnabled(db,"teacher_previous_tests",true)))) academicFail("The owner has disabled entering marks for previous dates.",403);
  const className=body.className;
  if (!eligibleClasses.includes(className)) academicFail("Tests are limited to Pre 9th, 9th, 10th, 11th and 12th.");
  const subject=await academicBind(db,"SELECT id,name FROM sfa_portal_subjects WHERE id=? AND active=1",body.subjectId).first();
  if(!subject) academicFail("Choose an active subject.");
  const total=Number(body.totalMarks);
  if(!Number.isFinite(total)||total<=0||total>100000) academicFail("Total marks must be greater than zero and no more than 100,000.");
  const students=await testRoster(db,className,subject.id);
  if(!students.length) academicFail("No active students in this class are enrolled in this subject.");
  if(!Array.isArray(body.marks)||body.marks.length>students.length) academicFail("The marks list is invalid. Reload and try again.");
  const previousTest=await academicBind(db,"SELECT id,created_by,total_marks FROM sfa_portal_tests WHERE test_date=? AND class_name=? COLLATE NOCASE AND subject_id=?",testDate,className,subject.id).first();
  const testId=previousTest?.id||"test-"+crypto.randomUUID();
  const oldRows=previousTest?await academicBind(db,`SELECT m.student_id,m.obtained,m.updated_by,CASE WHEN a.student_id IS NULL THEN 0 ELSE 1 END AS absent,a.marked_by
    FROM sfa_portal_test_marks m LEFT JOIN sfa_portal_test_absences a ON a.test_id=m.test_id AND a.student_id=m.student_id WHERE m.test_id=?`,testId).all():{results:[]};
  const oldMap=new Map(oldRows.results.map(row=>[row.student_id,{obtained:Number(row.obtained),absent:Boolean(row.absent),updatedBy:row.updated_by,markedBy:row.marked_by}]));
  const attendanceAbsent=await attendanceAbsencesForTest(db,testDate,className,subject.id);
  const map=new Map();
  for(const row of body.marks){
    if(!Array.isArray(row)||![2,3].includes(row.length)||typeof row[0]!=="string"||map.has(row[0])||(row.length===3&&typeof row[2]!=="boolean")) academicFail("The marks list is invalid. Reload and try again.");
    if(!students.some(student=>student.id===row[0]))academicFail("This student is not enrolled in the selected class and subject.",409);
    const absent=row.length===3&&row[2]===true;
    const obtained=absent?0:Number(row[1]);
    if(!absent&&(!Number.isFinite(obtained)||obtained<0||obtained>total)) academicFail("Obtained marks must be between 0 and total marks.");
    map.set(row[0],{obtained,absent});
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
    const submitted=map.get(student.id);
    if(locked){
      if(submitted&&(submitted.absent!==baseline.absent||!baseline.absent&&submitted.obtained!==baseline.obtained))academicFail("Only the student's assigned main teacher, the entering teacher, a helper or the owner can change this test row.",403);
      if(prior)lockedExisting.add(student.id);
      finalMap.set(student.id,{obtained:baseline.obtained,absent:baseline.absent});
    }else{
      if(!submitted)academicFail("Enter a mark for every editable student or mark the student absent.",409);
      finalMap.set(student.id,submitted);
    }
  }
  const now=new Date().toISOString();
  const statements=[academicBind(db,`INSERT INTO sfa_portal_tests(id,test_date,class_name,subject_id,total_marks,created_by,updated_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(test_date,class_name,subject_id) DO UPDATE SET total_marks=excluded.total_marks,updated_at=excluded.updated_at`,testId,testDate,className,subject.id,total,actor,now)];
  if(previousTotal&&Number(previousTotal.total_marks)!==total) statements.push(academicBind(db,`INSERT INTO sfa_portal_test_audit
    (test_id,test_date,class_name,subject_name,student_id,student_name,changed_by,previous_marks,new_marks,total_marks,changed_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`,testId,testDate,className,subject.name,"","Test total marks",actor,Number(previousTotal.total_marks),total,total,now));
  for(const student of students){
    if(lockedExisting.has(student.id))continue;
    const {obtained,absent}=finalMap.get(student.id);
    const previous=oldMap.get(student.id);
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
  await db.batch(statements);
  return {saved:true,testId,changed:statements.length-1};
}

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
  if(!password){await academicBind(db,"UPDATE sfa_portal_student_users SET active=?,updated_at=CURRENT_TIMESTAMP WHERE student_id=?",Number(active),studentId).run();return {saved:true};}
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
    const [subjects,permissions,tabs,students,studentLogins,passSetting,policyRows,teacherWorkRules]=await Promise.all([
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
      academicBind(db,"SELECT teacher_id AS teacherId,rule_key AS key,enabled FROM sfa_portal_teacher_work_rules").all()
    ]);
    const loginMap=new Map(studentLogins.results.map(login=>[login.studentId,login]));
    const policies={teacher_previous_attendance:false,teacher_previous_tests:true,teacher_edit_test_marks:true,student_class_results:false};
    for(const policy of policyRows.results)policies[policy.key]=policy.value==="1";
    const teacherRules={};for(const row of teacherWorkRules.results){if(!teacherRules[row.teacherId])teacherRules[row.teacherId]={};teacherRules[row.teacherId][row.key]=Boolean(row.enabled);}
    return {subjects:subjects.results,permissions:permissions.results,tabs:tabs.results,policies,teacherWorkRules:teacherRules,passPercent:Number(passSetting?.setting_value||50),students:students.results.map(student=>({...student,subjectIds:student.subjectIds?student.subjectIds.split(","):[],login:loginMap.get(student.id)||null})),classes};
  }
  const action=body.action;
  if(action==="subject"){
    const name=typeof body.name==="string"?body.name.trim().replace(/\s+/g," "):"";
    if(!name||name.length>60||/[\x00-\x1f\x7f]/.test(name)) academicFail("Subject name is required and must be 60 characters or fewer.");
    if(typeof body.id==="string"){
      await academicBind(db,"UPDATE sfa_portal_subjects SET name=?,active=? WHERE id=?",name,body.active===false?0:1,body.id).run();
      return {saved:true};
    }
    const id="subject-"+crypto.randomUUID();
    await academicBind(db,"INSERT INTO sfa_portal_subjects(id,name) VALUES(?,?)",id,name).run();
    return {saved:true,id};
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
  if(action==="policy"){
    const allowed=new Set(["teacher_previous_attendance","teacher_previous_tests","teacher_edit_test_marks","student_class_results"]);
    if(!allowed.has(body.key)||typeof body.enabled!=="boolean")academicFail("Choose a valid teacher work setting.");
    await academicBind(db,"INSERT INTO sfa_portal_policy_settings(setting_key,setting_value,updated_by) VALUES(?,?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",body.key,body.enabled?"1":"0",user.username||user.name).run();
    return {saved:true,key:body.key,enabled:body.enabled};
  }
  if(action==="teacherRule"){
    if(!teacherRuleKeys.has(body.key)||typeof body.enabled!=="boolean")academicFail("Choose a valid per-teacher work permission.");
    const teacher=await academicBind(db,"SELECT id FROM sfa_teachers WHERE id=?",body.teacherId).first();if(!teacher)academicFail("Choose an existing teacher.");
    await academicBind(db,`INSERT INTO sfa_portal_teacher_work_rules(teacher_id,rule_key,enabled,updated_by) VALUES(?,?,?,?)
      ON CONFLICT(teacher_id,rule_key) DO UPDATE SET enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`,teacher.id,body.key,Number(body.enabled),user.username||user.name).run();
    return {saved:true,teacherId:teacher.id,key:body.key,enabled:body.enabled};
  }
  if(action==="studentSubjects"){
    if(typeof body.studentId!=="string"||!Array.isArray(body.subjectIds)||body.subjectIds.length>100) academicFail("Student subject selection is invalid.");
    const student=await academicBind(db,"SELECT id,class_name AS className FROM sfa_students WHERE id=?",body.studentId).first();
    if(!student) academicFail("Student not found.",404);
    if(!subjectClasses.includes(student.className)) academicFail("Test subjects can only be assigned to Extra and Pre 9th through 12th students.");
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
  if(url.pathname!=="/portal/api/tests"&&url.pathname!=="/portal/api/owner"&&url.pathname!=="/portal/api/tests/report"&&url.pathname!=="/portal/api/access") return null;
  try{
    await ensureSchema(env.DB);
    if(url.pathname==="/portal/api/access"){
      if(request.method!=="GET")return academicJson({error:"Method unavailable."},405);
      const policies=Object.fromEntries(await Promise.all([
        ["teacher_previous_attendance",false],["teacher_previous_tests",true],["teacher_edit_test_marks",true],["student_class_results",false]
      ].map(async([key,fallback])=>[key,user.role==="teacher"?await teacherRuleEnabled(env.DB,user.teacherId,key,await policyEnabled(env.DB,key,fallback)):await policyEnabled(env.DB,key,fallback)])));
      return academicJson({features:owner(user)?{}:await roleAccess(env.DB,user),owner:owner(user),policies});
    }else if(url.pathname==="/portal/api/tests"){
      if(request.method==="GET"){
        if(!(await permitted(env.DB,user))) return academicJson({error:"The owner has not granted test-mark access to this teacher."},403);
        return academicJson(await getTests(env.DB,url,user));
      }
      if(request.method==="PUT") return academicJson(await saveTest(env.DB,user,body));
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

export const portalClasses = classes;
export const portalTestClasses = eligibleClasses;
