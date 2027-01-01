import { prepareCredentialChange, changeOwnerPassword } from "./portal-auth.mjs";
import { ensurePortalAcademicSchema, getPortalClasses, portalClassExists, handlePortalAcademics, portalFeatureAllowed } from "./portal-academics.mjs";
import { ensurePortalLearningSchema, handlePortalLearning } from "./portal-learning.mjs";

class PortalInputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function fail(message, status) {
  throw new PortalInputError(message, status);
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

let attendancePolicySchemaReady=false;
let studentLeaveSchemaReady=false;
let profileWorkflowSchemaReady=false;
let announcementsSchemaReady=false;
let feeTrackerSchemaReady=false;
let attendanceAuditSchemaReady=false;
let examReminderSchemaReady=false;
let teacherAttendanceSchemaReady=false;
const profileFieldCatalog={
  teacher:{legalName:"Full legal name",phone:"Contact phone",fatherName:"Father name",currentAddress:"Current address",educationQualifications:"Previous education details",educationInstitution:"Education institution",educationQualification:"Qualification or program",educationSubject:"Subject or specialization",educationCompletionYear:"Completion year",teachingExperience:"Previous teaching experience",experienceSchool:"Academy or school",experienceRole:"Role",experienceSubjects:"Subjects taught",experienceStartDate:"Start date",experienceEndDate:"End date",experienceLeavingReason:"Reason for leaving",cnic:"CNIC number",emergencyContact:"Emergency contact",bankName:"Bank name",bankAccountNumber:"Bank account number",bankAccountName:"Bank account name"},
  student:{studentPhone:"Student phone",guardianName:"Parent or guardian name",guardianPhone:"Parent or guardian phone",dateOfBirth:"Date of birth",fatherName:"Father name",studentNumber:"Student number / ID",emergencyContactName:"Emergency contact name",emergencyContactPhone:"Emergency contact phone",currentSchool:"Current school",homeAddress:"Home address",marks9:"9th marks",marks10:"10th marks",marks11:"11th marks"}
};
const profileDefaults={teacher:{legalName:true,fatherName:false,currentAddress:true,educationQualifications:false,educationInstitution:false,educationQualification:false,educationSubject:false,educationCompletionYear:false,teachingExperience:false,experienceSchool:false,experienceRole:false,experienceSubjects:false,experienceStartDate:false,experienceEndDate:false,experienceLeavingReason:false,cnic:false,emergencyContact:false,bankName:false,bankAccountNumber:false,bankAccountName:false},student:{dateOfBirth:true,fatherName:true,currentSchool:true,homeAddress:true,studentNumber:false,emergencyContactName:false,emergencyContactPhone:false,marks9:false,marks10:false,marks11:false}};
const profileHiddenSelfServiceFields=new Set(["phone","studentPhone","guardianName","guardianPhone","emergencyContact","emergencyContactName","emergencyContactPhone","educationQualifications","teachingExperience"]);
const profileOwnerManagedFields={teacher:new Set(["legalName"])};
const isSelfServiceProfileField=(role,key)=>fieldKeyPattern.test(key)||(!profileHiddenSelfServiceFields.has(key)&&!profileOwnerManagedFields[role]?.has(key));
async function ensureAttendancePolicySchema(db){
  if(attendancePolicySchemaReady)return;
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_policy_settings (setting_key TEXT PRIMARY KEY,setting_value TEXT NOT NULL CHECK(setting_value IN ('0','1')),updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_teacher_work_rules (teacher_id TEXT NOT NULL REFERENCES sfa_teachers(id) ON DELETE CASCADE,rule_key TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(teacher_id,rule_key))").run();
    for(const [key,value] of [["teacher_today_attendance_edit","1"],["teacher_previous_attendance","0"],["teacher_previous_tests","1"],["teacher_edit_test_marks","1"]])
      await db.prepare("INSERT INTO sfa_portal_policy_settings(setting_key,setting_value,updated_by) VALUES(?,?, 'system') ON CONFLICT(setting_key) DO NOTHING").bind(key,value).run();
  attendancePolicySchemaReady=true;
}
async function ensureAttendanceAuditSchema(db){
  if(attendanceAuditSchemaReady)return;
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_attendance_audit (id INTEGER PRIMARY KEY,day TEXT NOT NULL,teacher_id TEXT NOT NULL,username TEXT NOT NULL,action TEXT NOT NULL CHECK(action IN ('submit','correct')),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,previous_marks_json TEXT,new_marks_json TEXT)").run();
    const columns=(await db.prepare("PRAGMA table_info(sfa_portal_attendance_audit)").all()).results.map(row=>row.name);
    if(!columns.includes("previous_marks_json"))try{await db.prepare("ALTER TABLE sfa_portal_attendance_audit ADD COLUMN previous_marks_json TEXT").run();}catch(error){if(!String(error?.message||"").toLowerCase().includes("duplicate column name"))throw error;}
    if(!columns.includes("new_marks_json"))try{await db.prepare("ALTER TABLE sfa_portal_attendance_audit ADD COLUMN new_marks_json TEXT").run();}catch(error){if(!String(error?.message||"").toLowerCase().includes("duplicate column name"))throw error;}
    await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_attendance_audit_day_id ON sfa_portal_attendance_audit(day,id DESC)").run();
  attendanceAuditSchemaReady=true;
}
async function ensureExamReminderSchema(db){
  if(examReminderSchemaReady)return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_exam_reminders (
    id TEXT PRIMARY KEY,student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,
    exam_name TEXT NOT NULL,start_date TEXT NOT NULL,end_date TEXT,note TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_exam_reminders_student_dates ON sfa_portal_exam_reminders(student_id,start_date,end_date)").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_exam_reminder_audit (
    id INTEGER PRIMARY KEY,reminder_id TEXT NOT NULL,student_id TEXT NOT NULL,student_name TEXT NOT NULL,exam_name TEXT NOT NULL,
    action TEXT NOT NULL,changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_exam_reminder_audit_recent ON sfa_portal_exam_reminder_audit(changed_at DESC,id DESC)").run();
  examReminderSchemaReady=true;
}
async function ensureTeacherAttendanceSchema(db){
  if(teacherAttendanceSchemaReady)return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_teacher_attendance(
    id TEXT PRIMARY KEY,teacher_id TEXT NOT NULL REFERENCES sfa_teachers(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('absence','late')),day TEXT NOT NULL,time TEXT,note TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL,updated_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_teacher_attendance_teacher_date ON sfa_portal_teacher_attendance(teacher_id,kind,day DESC,time DESC)").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_teacher_attendance_settings(
    setting_key TEXT PRIMARY KEY,reset_date TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_teacher_attendance_resets(
    teacher_id TEXT NOT NULL REFERENCES sfa_teachers(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('absence','late')),reset_date TEXT NOT NULL,updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(teacher_id,kind)
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_teacher_attendance_cycles(
    teacher_id TEXT PRIMARY KEY REFERENCES sfa_teachers(id) ON DELETE CASCADE,
    reset_day INTEGER NOT NULL CHECK(reset_day BETWEEN 1 AND 31),updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_teacher_attendance_audit(
    id INTEGER PRIMARY KEY,record_id TEXT NOT NULL,teacher_id TEXT NOT NULL,teacher_name TEXT NOT NULL,kind TEXT NOT NULL,
    action TEXT NOT NULL,day TEXT NOT NULL,time TEXT,note TEXT NOT NULL,changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_teacher_attendance_audit_date ON sfa_portal_teacher_attendance_audit(changed_at DESC,id DESC)").run();
  const defaultDay="2000-01-01";
  for(const key of ["absence","late"])await bind(db,"INSERT INTO sfa_portal_teacher_attendance_settings(setting_key,reset_date,updated_by) VALUES(?,?,'system') ON CONFLICT(setting_key) DO NOTHING",key,defaultDay).run();
  teacherAttendanceSchemaReady=true;
}
function teacherAttendanceCycles(resetDay,today,firstRecordDay=""){
  const current=new Date(today+"T00:00:00Z"),currentDay=current.getUTCDate();let year=current.getUTCFullYear(),month=current.getUTCMonth();
  const startFor=(y,m)=>{const last=new Date(Date.UTC(y,m+1,0)).getUTCDate();return new Date(Date.UTC(y,m,Math.min(resetDay,last))).toISOString().slice(0,10);};
  if(currentDay<Math.min(resetDay,new Date(Date.UTC(year,month+1,0)).getUTCDate())){month--;if(month<0){month=11;year--;}}
  const starts=[];for(let i=0;i<1200;i++){const d=new Date(Date.UTC(year,month-i,1)),start=startFor(d.getUTCFullYear(),d.getUTCMonth());starts.push(start);if(firstRecordDay?start<=firstRecordDay:i===11)break;}
  return starts.map((startDate,index)=>({startDate,endDate:index===0?today:new Date(Date.parse(starts[index-1]+"T00:00:00Z")-86400000).toISOString().slice(0,10)}));
}
async function teacherAttendanceRecords(db,method,params,body,user){
  await ensureTeacherAttendanceSchema(db);
  const today=dayInPakistan().slice(0,10);
  await bind(db,`INSERT OR IGNORE INTO sfa_portal_teacher_attendance_resets(teacher_id,kind,reset_date,updated_by)
    SELECT t.id,s.setting_key,s.reset_date,s.updated_by FROM sfa_teachers t CROSS JOIN sfa_portal_teacher_attendance_settings s
    WHERE s.setting_key IN ('absence','late')`).run();
  await bind(db,`INSERT OR IGNORE INTO sfa_portal_teacher_attendance_cycles(teacher_id,reset_day,updated_by)
    SELECT t.id,CAST(strftime('%d',COALESCE(NULLIF(a.reset_date,'2000-01-01'),NULLIF(l.reset_date,'2000-01-01'),'2000-01-01')) AS INTEGER),COALESCE(a.updated_by,l.updated_by,'system')
    FROM sfa_teachers t LEFT JOIN sfa_portal_teacher_attendance_resets a ON a.teacher_id=t.id AND a.kind='absence'
    LEFT JOIN sfa_portal_teacher_attendance_resets l ON l.teacher_id=t.id AND l.kind='late'`).run();
  if(method==="GET"){
    if(user.role!=="owner"&&user.role!=="teacher")fail("Only the owner and teachers can view staff attendance.",403);
    const settings=(await bind(db,"SELECT teacher_id AS teacherId,reset_day AS resetDay FROM sfa_portal_teacher_attendance_cycles").all()).results;
    const resetDays=Object.fromEntries(settings.map(row=>[row.teacherId,Number(row.resetDay)]));
    const teacherId=user.role==="teacher"?user.teacherId:(params.get("teacherId")||"");
    const clauses=["1=1"],values=[];
    if(teacherId){clauses.push("r.teacher_id=?");values.push(teacherId);}
    const from=params.get("from")||"",to=params.get("to")||"";
    if(from)validDay(from,"From date");
    if(to)validDay(to,"To date");
    if(from&&to&&from>to)fail("From date must be on or before To date.");
    if(from){clauses.push("r.day>=?");values.push(from);}
    if(to){clauses.push("r.day<=?");values.push(to);}
    const rows=(await bind(db,`SELECT r.id,r.teacher_id AS teacherId,t.name AS teacherName,r.kind,r.day,r.time,r.note,r.created_by AS createdBy,r.updated_by AS updatedBy,r.created_at AS createdAt,r.updated_at AS updatedAt
      FROM sfa_portal_teacher_attendance r JOIN sfa_teachers t ON t.id=r.teacher_id WHERE ${clauses.join(" AND ")}
      ORDER BY r.day DESC,COALESCE(r.time,'') DESC,t.name COLLATE NOCASE LIMIT 1000`,...values).all()).results;
    const allTeachers=user.role==="owner"?(await bind(db,"SELECT id,name FROM sfa_teachers ORDER BY name COLLATE NOCASE").all()).results:[];
    const firstDayRows=(await bind(db,"SELECT teacher_id AS teacherId,MIN(day) AS firstDay FROM sfa_portal_teacher_attendance"+(teacherId?" WHERE teacher_id=?":"")+" GROUP BY teacher_id",...(teacherId?[teacherId]:[])).all()).results;
    const firstDays=Object.fromEntries(firstDayRows.map(row=>[row.teacherId,row.firstDay]));
    const firstRecordDay=firstDayRows.map(row=>row.firstDay).sort()[0]||"";
    const minStart=firstRecordDay||teacherAttendanceCycles(1,today).at(-1).startDate;
    const countRows=(await bind(db,"SELECT teacher_id AS teacherId,kind,day FROM sfa_portal_teacher_attendance WHERE day>=? AND day<=?"+(teacherId?" AND teacher_id=?":""),...(teacherId?[minStart,today,teacherId]:[minStart,today])).all()).results;
    const monthlyCounts={};
    for(const setting of settings){
      if(teacherId&&setting.teacherId!==teacherId)continue;
      const cycles=teacherAttendanceCycles(resetDays[setting.teacherId]||1,today,firstDays[setting.teacherId]||"").map(cycle=>({...cycle,absenceCount:0,lateCount:0}));
      for(const row of countRows){if(row.teacherId!==setting.teacherId)continue;const cycle=cycles.find(item=>row.day>=item.startDate&&row.day<=item.endDate);if(cycle){if(row.kind==="absence")cycle.absenceCount++;else if(row.kind==="late")cycle.lateCount++;}}
      monthlyCounts[setting.teacherId]=cycles;
    }
    const counts=Object.fromEntries(Object.entries(monthlyCounts).map(([id,cycles])=>[id,{absence:cycles[0]?.absenceCount||0,late:cycles[0]?.lateCount||0}]));
    return {records:rows,counts,resetDays,monthlyCounts,teachers:allTeachers,selectedTeacher:teacherId,asOf:today};
  }
  if(method!=="PUT")fail("Method unavailable.",405);
  if(user.role!=="owner")fail("Only the owner can manage staff attendance records.",403);
  if(body.action==="reset"){
    const teacherId=requiredText(body.teacherId,"Teacher",160);
    const teacher=await bind(db,"SELECT id FROM sfa_teachers WHERE id=?",teacherId).first();if(!teacher)fail("Choose a valid teacher.");
    const resetDay=Number(body.resetDay);
    if(!Number.isInteger(resetDay)||resetDay<1||resetDay>31)fail("Choose a monthly reset day from 1 to 31.");
    await bind(db,"INSERT INTO sfa_portal_teacher_attendance_cycles(teacher_id,reset_day,updated_by) VALUES(?,?,?) ON CONFLICT(teacher_id) DO UPDATE SET reset_day=excluded.reset_day,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",teacherId,resetDay,user.username||user.name||"owner").run();
    return {saved:true,teacherId,resetDay};
  }
  if(body.action==="save"||body.action==="delete"){
    const id=typeof body.id==="string"&&body.id.trim()?requiredText(body.id,"Record",160):idFor("staff-attendance");
    const current=await bind(db,"SELECT * FROM sfa_portal_teacher_attendance WHERE id=?",id).first();
    if(body.action==="delete"){
      if(!current)fail("Staff attendance record not found.",404);
      const name=(await bind(db,"SELECT name FROM sfa_teachers WHERE id=?",current.teacher_id).first())?.name||"Former teacher";
      await db.batch([bind(db,"INSERT INTO sfa_portal_teacher_attendance_audit(record_id,teacher_id,teacher_name,kind,action,day,time,note,changed_by) VALUES(?,?,?,?,?,?,?,?,?)",id,current.teacher_id,name,current.kind,"deleted",current.day,current.time,current.note,user.username||user.name||"owner"),bind(db,"DELETE FROM sfa_portal_teacher_attendance WHERE id=?",id)]);
      return {saved:true,deleted:true};
    }
    const teacherId=requiredText(body.teacherId,"Teacher",160),teacher=await bind(db,"SELECT id,name FROM sfa_teachers WHERE id=? AND active=1",teacherId).first();
    if(!teacher)fail("Choose an active teacher.");
    const kind=body.kind;if(!["absence","late"].includes(kind))fail("Choose absence or late arrival.");
    const day=validDay(body.day,"Date").value,time=kind==="late"?String(body.time||"").trim():"";
    if(kind==="late"&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))fail("Enter the teacher's arrival time in 24-hour HH:MM format.");
    const note=typeof body.note==="string"?body.note.trim().slice(0,240):"",actor=user.username||user.name||"owner",action=current?"updated":"added";
    await db.batch([bind(db,`INSERT INTO sfa_portal_teacher_attendance(id,teacher_id,kind,day,time,note,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET teacher_id=excluded.teacher_id,kind=excluded.kind,day=excluded.day,time=excluded.time,note=excluded.note,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`,id,teacherId,kind,day,time||null,note,actor,actor),bind(db,"INSERT INTO sfa_portal_teacher_attendance_audit(record_id,teacher_id,teacher_name,kind,action,day,time,note,changed_by) VALUES(?,?,?,?,?,?,?,?,?)",id,teacherId,teacher.name,kind,action,day,time||null,note,actor)]);
    return {saved:true,id};
  }
  fail("Unknown staff attendance action.");
}
async function attendancePolicy(db,key,fallback=false){
  await ensureAttendancePolicySchema(db);
  const row=await bind(db,"SELECT setting_value FROM sfa_portal_policy_settings WHERE setting_key=?",key).first();
  return row?row.setting_value==="1":fallback;
}
async function teacherAttendancePolicy(db,user,key,fallback=false){
  if(user.role!=="teacher")return true;
  await ensureAttendancePolicySchema(db);
  const row=await bind(db,"SELECT enabled FROM sfa_portal_teacher_work_rules WHERE teacher_id=? AND rule_key=?",user.teacherId,key).first();
  return row?Boolean(row.enabled):await attendancePolicy(db,key,fallback);
}
async function ensureStudentLeaveSchema(db){
  if(studentLeaveSchemaReady)return;
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_student_leaves (day TEXT NOT NULL,student_id TEXT NOT NULL REFERENCES sfa_students(id),reason TEXT NOT NULL DEFAULT '',changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(day,student_id))").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_student_leaves_day ON sfa_portal_student_leaves(day,student_id)").run();
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_leave_audit (id INTEGER PRIMARY KEY,day TEXT NOT NULL,student_id TEXT NOT NULL,student_name TEXT NOT NULL,action TEXT NOT NULL,reason TEXT NOT NULL,changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_leave_audit_day ON sfa_portal_leave_audit(day,changed_at DESC)").run();
  studentLeaveSchemaReady=true;
}
async function ensureProfileWorkflowSchema(db){
  if(profileWorkflowSchemaReady)return;
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_profile_fields(role TEXT NOT NULL,field_key TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),required INTEGER NOT NULL CHECK(required IN (0,1)),updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(role,field_key))").run();
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_profile_requests(id TEXT PRIMARY KEY,role TEXT NOT NULL,profile_id TEXT NOT NULL,changes_json TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,reviewed_at TEXT,reviewed_by TEXT,review_note TEXT)").run();
    await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS sfa_portal_profile_one_pending ON sfa_portal_profile_requests(role,profile_id) WHERE status='pending'").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_profile_review_queue ON sfa_portal_profile_requests(status,submitted_at DESC)").run();
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_profile_audit(id INTEGER PRIMARY KEY,request_id TEXT NOT NULL,role TEXT NOT NULL,profile_id TEXT NOT NULL,action TEXT NOT NULL,old_json TEXT NOT NULL,new_json TEXT NOT NULL,changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_extended_profiles(role TEXT NOT NULL CHECK(role IN ('teacher','student')),profile_id TEXT NOT NULL,details_json TEXT NOT NULL DEFAULT '{}',updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(role,profile_id))").run();
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_custom_profile_fields(role TEXT NOT NULL CHECK(role IN ('teacher','student')),field_key TEXT NOT NULL,label TEXT NOT NULL,input_type TEXT NOT NULL CHECK(input_type IN ('text','textarea','date','number','select')),options_json TEXT NOT NULL DEFAULT '[]',enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),required INTEGER NOT NULL CHECK(required IN (0,1)),created_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(role,field_key))").run();
    const seeds=[];
    for(const [role,fields] of Object.entries(profileFieldCatalog))for(const key of Object.keys(fields))
      seeds.push(db.prepare("INSERT INTO sfa_portal_profile_fields(role,field_key,enabled,required,updated_by) VALUES(?,?,1,?,'system') ON CONFLICT(role,field_key) DO NOTHING").bind(role,key,Number(Boolean(profileDefaults[role]?.[key]))));
    for(let i=0;i<seeds.length;i+=40)await db.batch(seeds.slice(i,i+40));
  profileWorkflowSchemaReady=true;
}

async function customProfileFields(db,role){
  const rows=(await bind(db,"SELECT role,field_key AS fieldKey,label,input_type AS inputType,options_json AS optionsJson,enabled,required FROM sfa_portal_custom_profile_fields WHERE role=? ORDER BY rowid",role).all()).results||[];
  return rows.map(row=>{let options=[];try{options=JSON.parse(row.optionsJson)||[];}catch{}return {...row,enabled:Boolean(row.enabled),required:Boolean(row.required),options,isCustom:true};});
}
async function profileFieldSettings(db,role){
  const builtins=(await bind(db,"SELECT role,field_key AS fieldKey,enabled,required FROM sfa_portal_profile_fields WHERE role=? ORDER BY field_key",role).all()).results||[];
  return [...builtins.map(row=>({...row,enabled:Boolean(row.enabled),required:Boolean(row.required),label:profileFieldCatalog[role]?.[row.fieldKey]||row.fieldKey,isCustom:false})),...await customProfileFields(db,role)];
}
const fieldKeyPattern=/^custom_[0-9a-f-]{36}$/;
function customFieldCleanValue(field,value){
  if(typeof value!=="string")fail("Profile details must be text.");
  const clean=value.trim().replace(/\s+/g," ");
  if(field.required&&!clean)fail("Complete the required profile field: "+field.label+".");
  if(clean.length>3000)fail(field.label+" must be 3000 characters or fewer.");
  if(field.inputType==="number"&&clean&&!Number.isFinite(Number(clean)))fail("Enter a number for "+field.label+".");
  if(field.inputType==="date"&&clean){const date=new Date(clean+"T00:00:00.000Z");if(!/^\d{4}-\d{2}-\d{2}$/.test(clean)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==clean)fail("Enter a valid date for "+field.label+".");}
  if(field.inputType==="select"&&clean&&!field.options.includes(clean))fail("Choose a valid option for "+field.label+".");
  return clean;
}

function profileCleanValue(role,key,value,required=false){
  if(typeof value!=="string")fail("Profile details must be text.");
  const clean=value.trim().replace(/\s+/g," ");
  if(required&&!clean)fail("Complete the required profile field: "+profileFieldCatalog[role][key]+".");
  if(key==="phone"||key==="studentPhone"||key==="guardianPhone"||key==="emergencyContactPhone")return phone(clean,"Phone number",!required);
  if(["experienceStartDate","experienceEndDate"].includes(key)&&clean){const date=new Date(clean+"T00:00:00.000Z");if(!/^\d{4}-\d{2}-\d{2}$/.test(clean)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==clean)fail("Enter a valid date for "+profileFieldCatalog[role][key]+".");}
  if(key==="educationCompletionYear"&&clean&&!/^\d{4}$/.test(clean))fail("Enter the qualification completion year as four digits.");
  if(key==="dateOfBirth"&&clean){
    const date=new Date(clean+"T00:00:00.000Z");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(clean)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==clean)fail("Enter a valid date of birth in the provided date field.");
  }
  const limit=["educationQualifications","teachingExperience"].includes(key)?3000:240;
  return clean?requiredText(clean,profileFieldCatalog[role][key],limit):"";
}

async function extendedProfileValues(db,role,id){
  const row=await bind(db,"SELECT details_json AS detailsJson FROM sfa_portal_extended_profiles WHERE role=? AND profile_id=?",role,id).first();
  try{return row?JSON.parse(row.detailsJson)||{}:{};}catch{return {};}
}
function profileMissing(role,className,values,settings){
  const required=new Set(settings.filter(row=>row.enabled&&row.required&&isSelfServiceProfileField(role,row.fieldKey)).map(row=>row.fieldKey));
  const grade=String(className||"").trim().toLocaleLowerCase();
  if(role==="student"){
    for(const key of ["marks9","marks10","marks11"]){
      const applies=grade.includes("10")&&key==="marks9"||grade.includes("11")&&["marks9","marks10"].includes(key)||grade.includes("12")&&["marks9","marks10","marks11"].includes(key);
      if(!applies)required.delete(key);
    }
  }
  return [...required].filter(key=>{
    const value=String(values[key]||"").trim(),definition=settings.find(row=>row.fieldKey===key);
    return !value||definition?.isCustom&&definition.inputType==="select"&&!definition.options.includes(value);
  });
}

async function profileValues(db,role,id){
  const extra=await extendedProfileValues(db,role,id);
  if(role==="teacher"){
    const row=await bind(db,"SELECT id,name,phone FROM sfa_teachers WHERE id=?",id).first();
    if(!row)fail("Teacher profile not found.",404);
    return {id:row.id,name:row.name,values:{...extra,legalName:row.name,phone:row.phone||""}};
  }
  const row=await bind(db,`SELECT s.id,s.name,s.class_name AS className,t.name AS teacherName,
      p.student_phone AS studentPhone,p.guardian_name AS guardianName,g.phone AS guardianPhone
    FROM sfa_students s LEFT JOIN sfa_teachers t ON t.id=s.teacher_id
    LEFT JOIN sfa_portal_student_profiles p ON p.student_id=s.id LEFT JOIN sfa_guardians g ON g.student_id=s.id
    WHERE s.id=?`,id).first();
  if(!row)fail("Student profile not found.",404);
  return {id:row.id,name:row.name,className:row.className,teacherName:row.teacherName||"",values:{studentPhone:row.studentPhone||"",guardianName:row.guardianName||"",guardianPhone:row.guardianPhone||"",...extra}};
}
async function storeProfileValues(db,role,id,values,actor){
  const extra={...await extendedProfileValues(db,role,id),...values};
  if(role==="teacher"){
    if(Object.hasOwn(extra,"legalName")){await bind(db,"UPDATE sfa_teachers SET name=? WHERE id=?",requiredText(extra.legalName,"Full legal name"),id).run();delete extra.legalName;}
    if(Object.hasOwn(extra,"phone")){await bind(db,"UPDATE sfa_teachers SET phone=? WHERE id=?",extra.phone,id).run();delete extra.phone;}
  }else{
    const current=await profileValues(db,"student",id);
    const studentPhone=Object.hasOwn(extra,"studentPhone")?extra.studentPhone:current.values.studentPhone;
    const guardianName=Object.hasOwn(extra,"guardianName")?extra.guardianName:current.values.guardianName;
    const guardianPhone=Object.hasOwn(extra,"guardianPhone")?extra.guardianPhone:current.values.guardianPhone;
    const statements=[bind(db,"INSERT INTO sfa_portal_student_profiles(student_id,student_phone,guardian_name) VALUES(?,?,?) ON CONFLICT(student_id) DO UPDATE SET student_phone=excluded.student_phone,guardian_name=excluded.guardian_name",id,studentPhone||null,guardianName||null)];
    if(guardianPhone)statements.push(bind(db,"INSERT INTO sfa_guardians(student_id,phone,approved_phone) VALUES(?,?,?) ON CONFLICT(student_id) DO UPDATE SET phone=excluded.phone,approved_phone=excluded.approved_phone",id,guardianPhone,guardianPhone));
    else statements.push(bind(db,"DELETE FROM sfa_guardians WHERE student_id=?",id));
    await db.batch(statements);
    for(const key of ["studentPhone","guardianName","guardianPhone"])delete extra[key];
  }
  await bind(db,"INSERT INTO sfa_portal_extended_profiles(role,profile_id,details_json,updated_by) VALUES(?,?,?,?) ON CONFLICT(role,profile_id) DO UPDATE SET details_json=excluded.details_json,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",role,id,JSON.stringify(extra),actor).run();
}

async function ownerProfiles(db,method,body,user,params=new URLSearchParams()){
  await ensureProfileWorkflowSchema(db);
  if(method==="GET"){
    const rawPage=Number(params.get("page")||1),page=Number.isSafeInteger(rawPage)&&rawPage>0?rawPage:1;
    if(page>100000)fail("Choose a lower profile-review page.");
    const [fields,customFieldsList,count,requests]=await Promise.all([
      bind(db,"SELECT role,field_key AS fieldKey,enabled,required FROM sfa_portal_profile_fields ORDER BY role,field_key").all(),
      bind(db,"SELECT role,field_key AS fieldKey,label,input_type AS inputType,options_json AS optionsJson,enabled,required FROM sfa_portal_custom_profile_fields ORDER BY role,rowid").all(),
      bind(db,"SELECT COUNT(*) AS total FROM sfa_portal_profile_requests WHERE status='pending'").first(),
      bind(db,`SELECT r.id,r.role,r.profile_id AS profileId,r.changes_json AS changesJson,r.submitted_at AS submittedAt,
        CASE WHEN r.role='teacher' THEN t.name ELSE s.name END AS name,
        CASE WHEN r.role='teacher' THEN t.phone ELSE s.class_name END AS detail
        FROM sfa_portal_profile_requests r
        LEFT JOIN sfa_teachers t ON r.role='teacher' AND t.id=r.profile_id
        LEFT JOIN sfa_students s ON r.role='student' AND s.id=r.profile_id
        WHERE r.status='pending' ORDER BY r.submitted_at,r.id LIMIT 10 OFFSET ?`,(page-1)*10).all()
    ]);
    const custom=customFieldsList.results.map(row=>{let options=[];try{options=JSON.parse(row.optionsJson)||[];}catch{}return {...row,enabled:Boolean(row.enabled),required:Boolean(row.required),options,isCustom:true};});
    const fieldLabel=(role,key)=>profileFieldCatalog[role]?.[key]||custom.find(item=>item.role===role&&item.fieldKey===key)?.label||key;
    return {fields:fields.results.filter(row=>isSelfServiceProfileField(row.role,row.fieldKey)).map(row=>({...row,enabled:Boolean(row.enabled),required:Boolean(row.required),label:profileFieldCatalog[row.role]?.[row.fieldKey]||row.fieldKey,isCustom:false})),customFields:custom,page,pageSize:10,total:count.total,pages:Math.max(1,Math.ceil(count.total/10)),requests:requests.results.map(row=>({...row,changes:JSON.parse(row.changesJson),fields:Object.entries(JSON.parse(row.changesJson)).map(([key,value])=>({key,label:fieldLabel(row.role,key),value}))}))};
  }
  if(method!=="PUT")fail("Method unavailable.",405);
  if(body.action==="field"){
    const role=body.role,key=body.fieldKey;
    if(!profileFieldCatalog[role]?.[key]||!isSelfServiceProfileField(role,key)||typeof body.enabled!=="boolean"||typeof body.required!=="boolean")fail("Choose a valid profile field and setting.");
    await bind(db,"INSERT INTO sfa_portal_profile_fields(role,field_key,enabled,required,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(role,field_key) DO UPDATE SET enabled=excluded.enabled,required=excluded.required,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",role,key,Number(body.enabled),Number(body.enabled&&body.required),user.username||user.name).run();
    return {saved:true,role,fieldKey:key};
  }
  if(body.action==="custom-create"||body.action==="custom-update"){
    const role=body.role,key=body.fieldKey,creating=body.action==="custom-create";
    if(!["teacher","student"].includes(role))fail("Choose Teacher or Student.");
    if(!creating&&!fieldKeyPattern.test(String(key||"")))fail("Choose a valid custom profile field.");
    const label=requiredText(body.label,"Field name",80),inputType=body.inputType;
    if(!["text","textarea","date","number","select"].includes(inputType))fail("Choose a supported field type.");
    let options=[];
    if(inputType==="select"){
      const raw=Array.isArray(body.options)?body.options:typeof body.options==="string"?body.options.split(/\r?\n/):[];
      options=[...new Set(raw.map(value=>typeof value==="string"?value.trim():"").filter(Boolean))];
      if(options.length<2||options.length>30||options.some(value=>value.length>80))fail("A dropdown needs 2 to 30 options, each 80 characters or fewer.");
    }
    const enabled=Boolean(body.enabled),required=enabled&&Boolean(body.required),actor=user.username||user.name||"owner";
    if(creating){
      const fieldKey="custom_"+crypto.randomUUID();
      await bind(db,"INSERT INTO sfa_portal_custom_profile_fields(role,field_key,label,input_type,options_json,enabled,required,created_by) VALUES(?,?,?,?,?,?,?,?)",role,fieldKey,label,inputType,JSON.stringify(options),Number(enabled),Number(required),actor).run();
      return {saved:true,role,fieldKey};
    }
    const existing=await bind(db,"SELECT field_key FROM sfa_portal_custom_profile_fields WHERE role=? AND field_key=?",role,key).first();
    if(!existing)fail("That custom profile field no longer exists.",404);
    await bind(db,"UPDATE sfa_portal_custom_profile_fields SET label=?,input_type=?,options_json=?,enabled=?,required=?,updated_at=CURRENT_TIMESTAMP WHERE role=? AND field_key=?",label,inputType,JSON.stringify(options),Number(enabled),Number(required),role,key).run();
    return {saved:true,role,fieldKey:key};
  }
  if(body.action==="custom-delete"){
    const role=body.role,key=body.fieldKey;
    if(!["teacher","student"].includes(role)||!fieldKeyPattern.test(String(key||"")))fail("Choose a valid custom profile field.");
    const existing=await bind(db,"SELECT field_key FROM sfa_portal_custom_profile_fields WHERE role=? AND field_key=?",role,key).first();
    if(!existing)fail("That custom profile field no longer exists.",404);
    const path='$.'+JSON.stringify(key),actor=user.username||user.name||"owner";
    await db.batch([
      bind(db,"INSERT INTO sfa_portal_profile_audit(request_id,role,profile_id,action,old_json,new_json,changed_by) SELECT ?,role,profile_id,'owner_field_delete',details_json,json_remove(details_json,?),? FROM sfa_portal_extended_profiles WHERE role=? AND json_type(details_json,?) IS NOT NULL",idFor("field-delete"),path,actor,role,path),
      bind(db,"UPDATE sfa_portal_extended_profiles SET details_json=json_remove(details_json,?),updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE role=? AND json_type(details_json,?) IS NOT NULL",path,actor,role,path),
      bind(db,"DELETE FROM sfa_portal_custom_profile_fields WHERE role=? AND field_key=?",role,key)
    ]);
    return {saved:true,deleted:true,role,fieldKey:key};
  }
  if(body.action==="review"){
    const requestId=requiredText(body.requestId,"Profile request",100),action=body.decision;
    if(!["approve","reject"].includes(action))fail("Choose approve or reject.");
    const request=await bind(db,"SELECT * FROM sfa_portal_profile_requests WHERE id=? AND status='pending'",requestId).first();
    if(!request)fail("That profile request is no longer pending. Refresh and try again.",404);
    const proposed=JSON.parse(request.changes_json),fields=await profileFieldSettings(db,request.role);
    let approved={};
    if(action==="approve"){
      const edits=body.values&&typeof body.values==="object"&&!Array.isArray(body.values)?body.values:{};
      for(const [key,original] of Object.entries(proposed)){
        const definition=fields.find(field=>field.fieldKey===key);
        if(!definition)fail("A profile request contains an unknown field.",409);
        const setting=definition;
        if(!setting)fail("Profile fields changed. Reload and review this request again.",409);
        approved[key]=setting.isCustom?customFieldCleanValue(setting,Object.hasOwn(edits,key)?edits[key]:original):profileCleanValue(request.role,key,Object.hasOwn(edits,key)?edits[key]:original,Boolean(setting.required));
      }
      const current=await profileValues(db,request.role,request.profile_id);
      const profileActor=await bind(db,request.role==="teacher"?"SELECT username FROM sfa_portal_users WHERE role='teacher' AND teacher_id=? AND active=1 ORDER BY rowid DESC LIMIT 1":"SELECT username FROM sfa_portal_student_users WHERE student_id=? AND active=1 ORDER BY rowid DESC LIMIT 1",request.profile_id).first();
      const statements=[];
      if(request.role==="teacher"){
        if(Object.hasOwn(approved,"phone"))statements.push(bind(db,"UPDATE sfa_teachers SET phone=? WHERE id=?",approved.phone,request.profile_id));
        if(Object.hasOwn(approved,"legalName"))statements.push(bind(db,"UPDATE sfa_teachers SET name=? WHERE id=?",approved.legalName,request.profile_id));
        const extra=await extendedProfileValues(db,"teacher",request.profile_id);for(const key of Object.keys(approved))if(!["phone","legalName"].includes(key))extra[key]=approved[key];
        statements.push(bind(db,"INSERT INTO sfa_portal_extended_profiles(role,profile_id,details_json,updated_by) VALUES('teacher',?,?,?) ON CONFLICT(role,profile_id) DO UPDATE SET details_json=excluded.details_json,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",request.profile_id,JSON.stringify(extra),user.username||user.name));
      }
      if(request.role==="student"){
        if(Object.hasOwn(approved,"studentPhone")||Object.hasOwn(approved,"guardianName")){
          const studentPhone=Object.hasOwn(approved,"studentPhone")?approved.studentPhone:current.values.studentPhone;
          const guardianName=Object.hasOwn(approved,"guardianName")?approved.guardianName:current.values.guardianName;
          statements.push(bind(db,"INSERT INTO sfa_portal_student_profiles(student_id,student_phone,guardian_name) VALUES(?,?,?) ON CONFLICT(student_id) DO UPDATE SET student_phone=excluded.student_phone,guardian_name=excluded.guardian_name",request.profile_id,studentPhone||null,guardianName||null));
        }
        if(Object.hasOwn(approved,"guardianPhone"))statements.push(bind(db,"INSERT INTO sfa_guardians(student_id,phone,approved_phone) VALUES(?,?,?) ON CONFLICT(student_id) DO UPDATE SET phone=excluded.phone,approved_phone=excluded.approved_phone",request.profile_id,approved.guardianPhone,approved.guardianPhone||null));
        const extra=await extendedProfileValues(db,"student",request.profile_id);for(const key of Object.keys(approved))if(!["studentPhone","guardianName","guardianPhone"].includes(key))extra[key]=approved[key];
        statements.push(bind(db,"INSERT INTO sfa_portal_extended_profiles(role,profile_id,details_json,updated_by) VALUES('student',?,?,?) ON CONFLICT(role,profile_id) DO UPDATE SET details_json=excluded.details_json,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",request.profile_id,JSON.stringify(extra),user.username||user.name));
      }
      statements.push(bind(db,"INSERT INTO sfa_portal_profile_audit(request_id,role,profile_id,action,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?,?)",request.id,request.role,request.profile_id,"approve",JSON.stringify(current.values),JSON.stringify(approved),profileActor?.username||user.username||user.name));
      statements.push(bind(db,"UPDATE sfa_portal_profile_requests SET changes_json=?,status='approved',reviewed_at=CURRENT_TIMESTAMP,reviewed_by=?,review_note=? WHERE id=? AND status='pending'",JSON.stringify(approved),user.username||user.name,typeof body.note==="string"?body.note.trim().slice(0,300):"",request.id));
      await db.batch(statements);
    }else{
      const note=typeof body.note==="string"?body.note.trim().slice(0,300):"";
      await db.batch([
        bind(db,"INSERT INTO sfa_portal_profile_audit(request_id,role,profile_id,action,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?,?)",request.id,request.role,request.profile_id,"reject",request.changes_json,request.changes_json,user.username||user.name),
        bind(db,"UPDATE sfa_portal_profile_requests SET status='rejected',reviewed_at=CURRENT_TIMESTAMP,reviewed_by=?,review_note=? WHERE id=? AND status='pending'",user.username||user.name,note,request.id)
      ]);
    }
    return {saved:true,decision:action,requestId};
  }
  fail("Unknown profile-review action.");
}

async function ownProfile(db,user,method,body){
  await ensureProfileWorkflowSchema(db);
  if(!["teacher","student"].includes(user.role))fail("Only teachers and students have self-service profile forms.",403);
  const id=user.role==="teacher"?user.teacherId:user.studentId;
  if(!id)fail("This account is not linked to a profile.",409);
  const profile=await profileValues(db,user.role,id);
  const settings=await profileFieldSettings(db,user.role);
  const missing=profileMissing(user.role,profile.className,profile.values,settings);
  if(!missing.length&&!(await portalFeatureAllowed(db,user,"profile"))){
    if(method==="GET")return {complete:true,missing:[],available:false,fields:[],values:{},recent:[],pending:null};
    fail("The owner has disabled profile editing for your account.",403);
  }
  if(method==="GET"){
    const [pending,recent]=await Promise.all([
      bind(db,"SELECT id,changes_json AS changesJson,submitted_at AS submittedAt FROM sfa_portal_profile_requests WHERE role=? AND profile_id=? AND status='pending'",user.role,id).first(),
      bind(db,"SELECT id,status,changes_json AS changesJson,submitted_at AS submittedAt,reviewed_at AS reviewedAt,review_note AS reviewNote FROM sfa_portal_profile_requests WHERE role=? AND profile_id=? AND status<>'pending' ORDER BY reviewed_at DESC LIMIT 10",user.role,id).all()
    ]);
    return {...profile,complete:missing.length===0,missing,fields:settings.filter(row=>row.enabled&&isSelfServiceProfileField(user.role,row.fieldKey)),pending:pending?{id:pending.id,changes:JSON.parse(pending.changesJson),submittedAt:pending.submittedAt}:null,recent:recent.results.map(row=>({...row,changes:JSON.parse(row.changesJson)}))};
  }
  if(method!=="PUT")fail("Method unavailable.",405);
  const values=body.values;
  if(!values||typeof values!=="object"||Array.isArray(values))fail("Enter profile details before submitting.");
  const fieldMap=new Map(settings.filter(row=>isSelfServiceProfileField(user.role,row.fieldKey)).map(row=>[row.fieldKey,row]));
  const changes={};
  for(const [key,value] of Object.entries(values)){
    const setting=fieldMap.get(key);
    if(!setting||!setting.enabled)fail("This profile field is unavailable. Reload your profile.",403);
    changes[key]=setting.isCustom?customFieldCleanValue(setting,value):profileCleanValue(user.role,key,value,Boolean(setting.required));
  }
  if(!Object.keys(changes).length)fail("There are no enabled profile fields to submit.");
  if(missing.length){
    const next={...profile.values,...changes},stillMissing=profileMissing(user.role,profile.className,next,settings);
    if(stillMissing.length)fail("Complete the required profile field: "+(fieldMap.get(stillMissing[0])?.label||profileFieldCatalog[user.role]?.[stillMissing[0]]||stillMissing[0])+".");
    await storeProfileValues(db,user.role,id,changes,user.username||user.name||user.role);
    await bind(db,"INSERT INTO sfa_portal_profile_audit(request_id,role,profile_id,action,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?,?)",idFor("profile-onboarding"),user.role,id,"onboarding",JSON.stringify(profile.values),JSON.stringify(changes),user.username||user.name||user.role).run();
    return {submitted:true,completed:true,missing:[]};
  }
  for(const key of profileMissing(user.role,profile.className,{},settings))if(!Object.hasOwn(changes,key))fail("Complete the required profile field: "+(settings.find(row=>row.fieldKey===key)?.label||profileFieldCatalog[user.role]?.[key]||key)+".");
  const idRequest="profile-"+crypto.randomUUID();
  await bind(db,`INSERT INTO sfa_portal_profile_requests(id,role,profile_id,changes_json,status,submitted_at) VALUES(?,?,?,?,'pending',CURRENT_TIMESTAMP)
    ON CONFLICT(role,profile_id) WHERE status='pending' DO UPDATE SET changes_json=excluded.changes_json,submitted_at=CURRENT_TIMESTAMP`,idRequest,user.role,id,JSON.stringify(changes)).run();
  const pending=await bind(db,"SELECT id FROM sfa_portal_profile_requests WHERE role=? AND profile_id=? AND status='pending'",user.role,id).first();
  return {submitted:true,requestId:pending.id,pending:changes};
}

async function ownerManagedProfile(db,method,params,body,user){
  if(user.role!=="owner")fail("Only the owner can manage staff and admission records.",403);
  await ensureProfileWorkflowSchema(db);
  const requestedRole=body?.role||params.get("role"),requestedId=body?.profileId||params.get("profileId");
  const role=typeof requestedRole==="string"?requestedRole:"",id=typeof requestedId==="string"?requestedId:"";
  if(!["teacher","student"].includes(role)||!id)fail("Choose a teacher or student record.");
  const person=role==="teacher"?await bind(db,"SELECT id,name FROM sfa_teachers WHERE id=?",id).first():await bind(db,"SELECT id,name,class_name AS className FROM sfa_students WHERE id=?",id).first();
  if(!person)fail("That person record was not found.",404);
  const profile=await profileValues(db,role,id),settings=await profileFieldSettings(db,role);
  if(method==="GET")return {...profile,role,fields:settings.filter(row=>!profileHiddenSelfServiceFields.has(row.fieldKey)),missing:profileMissing(role,profile.className,profile.values,settings)};
  if(method!=="PUT")fail("Method unavailable.",405);
  if(body.action==="clear"){
    const key=body.fieldKey;if(!settings.some(field=>field.fieldKey===key))fail("Choose a valid profile field.");
    const old={...profile.values},next={...profile.values,[key]:""};
    await db.batch([bind(db,"INSERT INTO sfa_portal_profile_audit(request_id,role,profile_id,action,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?,?)",idFor("owner-profile"),role,id,"owner_clear",JSON.stringify(old),JSON.stringify(next),user.username||user.name||"owner")]);
    await storeProfileValues(db,role,id,{[key]:""},user.username||user.name||"owner");
    return {saved:true,missing:profileMissing(role,profile.className,next,settings)};
  }
  if(body.action!=="save"||!body.values||typeof body.values!=="object"||Array.isArray(body.values))fail("Choose profile values to save.");
  const changes={};for(const [key,value] of Object.entries(body.values)){const setting=settings.find(field=>field.fieldKey===key);if(!setting)fail("A profile field is invalid.");changes[key]=setting.isCustom?customFieldCleanValue({...setting,required:false},value):profileCleanValue(role,key,value,false);}
  const next={...profile.values,...changes};
  const missing=profileMissing(role,profile.className,next,settings);
  for(const key of missing)if(!String(next[key]||"").trim())fail("Complete the required profile field: "+(settings.find(field=>field.fieldKey===key)?.label||profileFieldCatalog[role]?.[key]||key)+".");
  await storeProfileValues(db,role,id,changes,user.username||user.name||"owner");
  await bind(db,"INSERT INTO sfa_portal_profile_audit(request_id,role,profile_id,action,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?,?)",idFor("owner-profile"),role,id,"owner_edit",JSON.stringify(profile.values),JSON.stringify(next),user.username||user.name||"owner").run();
  return {saved:true,missing};
}

async function ensureAnnouncementsSchema(db){
  if(announcementsSchemaReady)return;
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_announcements(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,audience TEXT NOT NULL CHECK(audience IN ('all','teacher','helper','student')),class_name TEXT NOT NULL DEFAULT '*',starts_on TEXT NOT NULL,ends_on TEXT,active INTEGER NOT NULL CHECK(active IN (0,1)),created_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const columns=(await db.prepare("PRAGMA table_info(sfa_portal_announcements)").all()).results.map(row=>row.name);
    if(!columns.includes("target_user_id"))try{await db.prepare("ALTER TABLE sfa_portal_announcements ADD COLUMN target_user_id TEXT").run();}catch(error){if(!String(error?.message||"").toLowerCase().includes("duplicate column name"))throw error;}
    await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_announcements_visible ON sfa_portal_announcements(active,starts_on,ends_on,audience,class_name)").run();
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_announcement_reads(announcement_id TEXT NOT NULL REFERENCES sfa_portal_announcements(id),role TEXT NOT NULL,user_id TEXT NOT NULL,read_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(announcement_id,role,user_id))").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_announcement_reads_user ON sfa_portal_announcement_reads(role,user_id,read_at DESC)").run();
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_announcement_audit(id INTEGER PRIMARY KEY,announcement_id TEXT NOT NULL,action TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_announcement_audit_id ON sfa_portal_announcement_audit(announcement_id,changed_at DESC)").run();
  announcementsSchemaReady=true;
}

async function ensureFeeTrackerSchema(db){
  if(feeTrackerSchemaReady)return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_fee_schedules(
    student_id TEXT PRIMARY KEY REFERENCES sfa_students(id) ON DELETE CASCADE,
    monthly_amount_minor INTEGER NOT NULL CHECK(monthly_amount_minor>0),
    cycle_start TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
    created_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_fee_period_payments(
    student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,
    period_start TEXT NOT NULL,period_end TEXT NOT NULL,amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
    paid_at TEXT NOT NULL,paid_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(student_id,period_start)
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_fee_payment_month ON sfa_portal_fee_period_payments(paid_at,student_id)").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_fee_audit(
    id INTEGER PRIMARY KEY,student_id TEXT NOT NULL,action TEXT NOT NULL,period_start TEXT,
    old_json TEXT NOT NULL,new_json TEXT NOT NULL,changed_by TEXT NOT NULL,
    changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_fee_audit_student ON sfa_portal_fee_audit(student_id,id DESC)").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_fee_notes(
    student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,note TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(student_id,period_start)
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS sfa_portal_fee_notes_student ON sfa_portal_fee_notes(student_id,period_start)").run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS sfa_portal_fee_student_notes(
    student_id TEXT PRIMARY KEY REFERENCES sfa_students(id) ON DELETE CASCADE,note TEXT NOT NULL,
    updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_fee_note_migration_state(id INTEGER PRIMARY KEY CHECK(id=1),completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const notesMigrated=await db.prepare("SELECT id FROM sfa_portal_fee_note_migration_state WHERE id=1").first();
  if(!notesMigrated){
    const oldNotes=(await db.prepare("SELECT student_id AS studentId,note,updated_by AS updatedBy,updated_at AS updatedAt FROM sfa_portal_fee_notes ORDER BY updated_at DESC,period_start DESC").all()).results;
    const latestByStudent=new Map();
    for(const row of oldNotes)if(!latestByStudent.has(row.studentId))latestByStudent.set(row.studentId,row);
    await db.batch([
      ...[...latestByStudent.values()].map(row=>db.prepare("INSERT OR IGNORE INTO sfa_portal_fee_student_notes(student_id,note,updated_by,updated_at) VALUES(?,?,?,?)").bind(row.studentId,row.note,row.updatedBy,row.updatedAt)),
      db.prepare("INSERT OR IGNORE INTO sfa_portal_fee_note_migration_state(id) VALUES(1)")
    ]);
  }
  await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_fee_migration_state(id INTEGER PRIMARY KEY CHECK(id=1),completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const migrated=await db.prepare("SELECT id FROM sfa_portal_fee_migration_state WHERE id=1").first();
  if(!migrated){
    // The owner explicitly approved clearing the legacy ledger when switching to full-period fees.
    const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('sfa_portal_finance_audit','sfa_portal_finance_entries')").all()).results.map(row=>row.name));
    const migration=[...(tables.has("sfa_portal_finance_audit")?[db.prepare("DELETE FROM sfa_portal_finance_audit WHERE NOT EXISTS(SELECT 1 FROM sfa_portal_fee_migration_state WHERE id=1)")]:[]),
      ...(tables.has("sfa_portal_finance_entries")?[db.prepare("DELETE FROM sfa_portal_finance_entries WHERE NOT EXISTS(SELECT 1 FROM sfa_portal_fee_migration_state WHERE id=1)")]:[]),
      db.prepare("INSERT OR IGNORE INTO sfa_portal_fee_migration_state(id) VALUES(1)")];
    await db.batch(migration);
  }
  feeTrackerSchemaReady=true;
}

function feeMonthBoundary(anchor,offset){
  const [year,month,day]=anchor.split("-").map(Number);
  const absolute=year*12+(month-1)+offset,nextYear=Math.floor(absolute/12),nextMonth=absolute%12;
  const lastDay=new Date(Date.UTC(nextYear,nextMonth+1,0)).getUTCDate();
  return new Date(Date.UTC(nextYear,nextMonth,Math.min(day,lastDay))).toISOString().slice(0,10);
}
function feePeriodFor(anchor,offset){return {start:feeMonthBoundary(anchor,offset),end:feeMonthBoundary(anchor,offset+1)};}
function feeOffsetAt(anchor,day){
  const [ay,am]=anchor.split("-").map(Number),[dy,dm]=day.split("-").map(Number);
  let n=(dy-ay)*12+dm-am;
  while(n>0&&feeMonthBoundary(anchor,n)>day)n--;
  while(feeMonthBoundary(anchor,n+1)<=day)n++;
  return Math.max(0,n);
}
function feeMoney(minor){return Number(minor||0)/100;}
async function ownerFeeTracker(db,method,params,body,user){
  if(user.role!=="owner")fail("Only the owner can view or manage fee records.",403);
  await ensureFeeTrackerSchema(db);
  const actor=user.username||user.name||"owner";
  if(method==="GET"){
    const historyStudentId=params.get("historyStudentId")||"";
    if(historyStudentId){
      const student=await bind(db,"SELECT id,name FROM sfa_students WHERE id=? AND active=1",historyStudentId).first();
      if(!student)fail("Active student not found.",404);
      const pageRaw=Number(params.get("historyPage")||1);
      if(!Number.isInteger(pageRaw)||pageRaw<1||pageRaw>100000)fail("Choose a valid fee history page.");
      const pageSize=50,offset=(pageRaw-1)*pageSize;
      const [count,rows]=await Promise.all([
        bind(db,"SELECT COUNT(*) AS total FROM sfa_portal_fee_audit WHERE student_id=?",student.id).first(),
        bind(db,`SELECT action,period_start AS periodStart,old_json AS oldJson,new_json AS newJson,changed_by AS changedBy,changed_at AS changedAt
          FROM sfa_portal_fee_audit WHERE student_id=? ORDER BY id DESC LIMIT ? OFFSET ?`,student.id,pageSize+1,offset).all()
      ]);
      return {student,history:rows.results.slice(0,pageSize),page:pageRaw,pageSize,total:Number(count.total)};
    }
    const today=dayInPakistan().slice(0,10),month=params.get("month")||today.slice(0,7);
    if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))fail("Choose a valid fee collection month.");
    const students=(await db.prepare(`SELECT s.id,s.name,s.class_name AS className,s.teacher_id AS teacherId,t.name AS teacherName,
      g.phone AS guardianPhone,fs.monthly_amount_minor AS amountMinor,fs.cycle_start AS cycleStart,fs.active AS feeEnabled
      FROM sfa_students s LEFT JOIN sfa_teachers t ON t.id=s.teacher_id
      LEFT JOIN sfa_guardians g ON g.student_id=s.id
      LEFT JOIN sfa_portal_fee_schedules fs ON fs.student_id=s.id AND fs.active=1
      WHERE s.active=1 ORDER BY s.class_name COLLATE NOCASE,s.name COLLATE NOCASE`).all()).results;
    const payments=(await db.prepare(`SELECT p.student_id AS studentId,p.period_start AS periodStart,p.period_end AS periodEnd,
      p.amount_minor AS amountMinor,p.paid_at AS paidAt,p.paid_by AS paidBy
      FROM sfa_portal_fee_period_payments p`).all()).results;
    const paymentMap=new Map(payments.map(row=>[row.studentId+"|"+row.periodStart,row]));
    const noteRows=(await db.prepare("SELECT student_id AS studentId,note FROM sfa_portal_fee_student_notes").all()).results;
    const noteMap=new Map(noteRows.map(row=>[row.studentId,row.note]));
    const monthStart=month+"-01",monthEnd=feeMonthBoundary(monthStart,1);
    const monthPayments=payments.filter(row=>row.paidAt>=monthStart&&row.paidAt<monthEnd);
    const rows=students.map(student=>{
      if(!student.feeEnabled||!student.cycleStart)return {...student,feeEnabled:false,feeNote:noteMap.get(student.id)||"",periods:[],currentPeriod:null,duePeriods:[]};
      const offset=feeOffsetAt(student.cycleStart,today),current=feePeriodFor(student.cycleStart,offset);
      const history=Array.from({length:13},(_,i)=>feePeriodFor(student.cycleStart,offset+1-i)).filter(period=>period.start>=student.cycleStart).reverse();
      const periods=history.map(period=>{const payment=paymentMap.get(student.id+"|"+period.start);return {...period,amountMinor:Number(payment?.amountMinor??student.amountMinor),paid:Boolean(payment),paidAt:payment?.paidAt||"",paidBy:payment?.paidBy||""};});
      const duePeriods=[];
      for(let n=Math.max(0,offset-119);n<=offset;n++){
        const period=feePeriodFor(student.cycleStart,n),payment=paymentMap.get(student.id+"|"+period.start);
        if(period.start<=today&&!payment)duePeriods.push({...period,amountMinor:Number(student.amountMinor)});
      }
      const currentPayment=paymentMap.get(student.id+"|"+current.start);
      return {...student,feeEnabled:true,feeNote:noteMap.get(student.id)||"",amountMinor:Number(student.amountMinor),currentPeriod:{...current,amountMinor:Number(currentPayment?.amountMinor??student.amountMinor),paid:Boolean(currentPayment),paidAt:currentPayment?.paidAt||""},periods,duePeriods};
    });
    return {month,today,students:rows,summary:{collectionMinor:monthPayments.reduce((sum,row)=>sum+Number(row.amountMinor),0),paidPeriods:monthPayments.length,
      configuredStudents:rows.filter(row=>row.feeEnabled).length,dueStudents:rows.filter(row=>row.duePeriods.length).length},
      duePeriods:rows.flatMap(student=>student.duePeriods.map(period=>({...period,studentId:student.id,studentName:student.name,className:student.className,guardianPhone:student.guardianPhone}))),
      audit:[]};
  }
  if(method!=="PUT")fail("Method unavailable.",405);
  const action=body?.action,studentId=requiredText(body?.studentId,"Student",160);
  const student=await bind(db,"SELECT id,name FROM sfa_students WHERE id=? AND active=1",studentId).first();
  if(!student)fail("Active student not found.",404);
  if(action==="schedule"){
    const amount=financeInteger(body.monthlyAmount,"Monthly fee"),cycleStart=validDay(body.cycleStart,"First fee period start date").value;
    const current=await bind(db,"SELECT * FROM sfa_portal_fee_schedules WHERE student_id=?",studentId).first();
    if(current&&current.cycle_start!==cycleStart){
      const paid=await bind(db,"SELECT 1 FROM sfa_portal_fee_period_payments WHERE student_id=? LIMIT 1",studentId).first();
      if(paid)fail("The fee cycle start cannot change after a period has been marked paid. Keep the original cycle date and update only the monthly amount.");
    }
    const next={monthlyAmountMinor:amount,cycleStart,active:true};
    await db.batch([
      bind(db,`INSERT INTO sfa_portal_fee_schedules(student_id,monthly_amount_minor,cycle_start,active,created_by,updated_by)
        VALUES(?,?,?,1,?,?) ON CONFLICT(student_id) DO UPDATE SET monthly_amount_minor=excluded.monthly_amount_minor,
        cycle_start=excluded.cycle_start,active=1,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`,studentId,amount,cycleStart,actor,actor),
      bind(db,"INSERT INTO sfa_portal_fee_audit(student_id,action,period_start,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?)",studentId,current?"schedule_edit":"schedule_create",null,JSON.stringify(current||{}),JSON.stringify(next),actor)
    ]);
    return {saved:true};
  }
  if(action==="disable-schedule"){
    const current=await bind(db,"SELECT * FROM sfa_portal_fee_schedules WHERE student_id=? AND active=1",studentId).first();
    if(current){await db.batch([bind(db,"UPDATE sfa_portal_fee_schedules SET active=0,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE student_id=?",actor,studentId),bind(db,"INSERT INTO sfa_portal_fee_audit(student_id,action,old_json,new_json,changed_by) VALUES(?,?,?,?,?)",studentId,"schedule_disabled",JSON.stringify(current),"{}",actor)]);}
    return {saved:true};
  }
  if(action==="save-note"){
    const note=String(body.note||"").trim();
    if(note.length>500)fail("Fee notes must be 500 characters or fewer.");
    const old=await bind(db,"SELECT note,updated_by AS updatedBy,updated_at AS updatedAt FROM sfa_portal_fee_student_notes WHERE student_id=?",studentId).first();
    if(note){
      await db.batch([
        bind(db,`INSERT INTO sfa_portal_fee_student_notes(student_id,note,updated_by) VALUES(?,?,?)
          ON CONFLICT(student_id) DO UPDATE SET note=excluded.note,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`,studentId,note,actor),
        bind(db,"INSERT INTO sfa_portal_fee_audit(student_id,action,period_start,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?)",studentId,old?"note_edit":"note_add",null,JSON.stringify(old||{}),JSON.stringify({note}),actor)
      ]);
    }else if(old){
      await db.batch([
        bind(db,"DELETE FROM sfa_portal_fee_student_notes WHERE student_id=?",studentId),
        bind(db,"INSERT INTO sfa_portal_fee_audit(student_id,action,period_start,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?)",studentId,"note_remove",null,JSON.stringify(old),"{}",actor)
      ]);
    }
    return {saved:true,removed:!note};
  }
  if(action==="mark-paid"||action==="mark-unpaid"){
    const periodStart=validDay(body.periodStart,"Fee period start date").value,periodEnd=validDay(body.periodEnd,"Fee period deadline").value;
    const schedule=await bind(db,"SELECT * FROM sfa_portal_fee_schedules WHERE student_id=? AND active=1",studentId).first();
    if(!schedule)fail("Set up this student's monthly fee first.",409);
    const offset=feeOffsetAt(schedule.cycle_start,periodStart),expected=feePeriodFor(schedule.cycle_start,offset);
    if(expected.start!==periodStart||expected.end!==periodEnd||periodStart<schedule.cycle_start)fail("That fee period does not match the student's monthly cycle.");
    if(action==="mark-paid"){
      const amount=Number((await bind(db,"SELECT monthly_amount_minor FROM sfa_portal_fee_schedules WHERE student_id=?",studentId).first()).monthly_amount_minor);
      const old=await bind(db,"SELECT * FROM sfa_portal_fee_period_payments WHERE student_id=? AND period_start=?",studentId,periodStart).first();
      const paidAt=validDay(body.paidAt||dayInPakistan().slice(0,10),"Payment date").value;
      if(paidAt>dayInPakistan().slice(0,10))fail("Payment date cannot be in the future.");
      await db.batch([
        bind(db,`INSERT INTO sfa_portal_fee_period_payments(student_id,period_start,period_end,amount_minor,paid_at,paid_by)
          VALUES(?,?,?,?,?,?) ON CONFLICT(student_id,period_start) DO UPDATE SET period_end=excluded.period_end,amount_minor=excluded.amount_minor,paid_at=excluded.paid_at,paid_by=excluded.paid_by`,studentId,periodStart,periodEnd,amount,paidAt,actor),
        bind(db,"INSERT INTO sfa_portal_fee_audit(student_id,action,period_start,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?)",studentId,"mark_paid",periodStart,JSON.stringify(old||{}),JSON.stringify({periodStart,periodEnd,amountMinor:amount,paidAt}),actor)
      ]);
      return {saved:true,paid:true};
    }
    const old=await bind(db,"SELECT * FROM sfa_portal_fee_period_payments WHERE student_id=? AND period_start=?",studentId,periodStart).first();
    if(old)await db.batch([bind(db,"DELETE FROM sfa_portal_fee_period_payments WHERE student_id=? AND period_start=?",studentId,periodStart),bind(db,"INSERT INTO sfa_portal_fee_audit(student_id,action,period_start,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?)",studentId,"mark_unpaid",periodStart,JSON.stringify(old),"{}",actor)]);
    return {saved:true,paid:false};
  }
  fail("Choose a valid fee action.");
}

async function studentFeeView(db,user){
  if(user.role!=="student")fail("Only the student's own account can view fee details.",403);
  if(!(await portalFeatureAllowed(db,user,"fees")))fail("The owner has disabled fee access for this account.",403);
  await ensureFeeTrackerSchema(db);
  const student=await bind(db,"SELECT s.id,s.name,fs.monthly_amount_minor AS amountMinor,fs.cycle_start AS cycleStart,fs.active AS feeEnabled FROM sfa_students s LEFT JOIN sfa_portal_fee_schedules fs ON fs.student_id=s.id WHERE s.id=? AND s.active=1",user.studentId).first();
  if(!student)fail("Student record not found.",404);
  if(!student.feeEnabled||!student.cycleStart)return {student:{id:student.id,name:student.name},configured:false,periods:[]};
  const today=dayInPakistan().slice(0,10),offset=feeOffsetAt(student.cycleStart,today),periods=Array.from({length:25},(_,i)=>feePeriodFor(student.cycleStart,offset+1-i)).filter(period=>period.start>=student.cycleStart).reverse();
  const paid=(await bind(db,"SELECT period_start AS periodStart,period_end AS periodEnd,amount_minor AS amountMinor,paid_at AS paidAt FROM sfa_portal_fee_period_payments WHERE student_id=? ORDER BY period_start DESC LIMIT 25",student.id).all()).results;
  const map=new Map(paid.map(item=>[item.periodStart,item]));
  return {student:{id:student.id,name:student.name},configured:true,today,periods:periods.map(period=>{const item=map.get(period.start);return {...period,amountMinor:Number(item?.amountMinor??student.amountMinor),paid:Boolean(item),paidAt:item?.paidAt||""};})};
}

function financeInteger(value,label){
  const amount=Number(value);
  if(!Number.isFinite(amount)||amount<=0||amount>10000000)fail(label+" must be greater than zero and at most PKR 10,000,000.");
  const minor=Math.round(amount*100);
  if(Math.abs(amount*100-minor)>1e-7)fail(label+" can use at most two decimal places.");
  return minor;
}
function announcementText(value,label,max,optional=false){
  const clean=typeof value==="string"?value.trim().replace(/\r\n?/g,"\n"):"";
  if((!optional&&!clean)||clean.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(clean))fail(label+" is required and must be "+max+" characters or fewer.");
  return clean;
}
async function portalAnnouncements(db,user,method,body,params=new URLSearchParams()){
  await ensureAnnouncementsSchema(db);
  if(method==="GET"){
    if(user.role!=="owner"&&!(await portalFeatureAllowed(db,user,"announcements")))fail("The owner has disabled announcements for your account.",403);
    if(user.role==="owner"){
      const rawPage=Number(params.get("page")||1),page=Number.isSafeInteger(rawPage)&&rawPage>0?rawPage:1;
      if(page>100000)fail("Choose a lower announcement page.");
      const [count,rows]=await Promise.all([bind(db,"SELECT COUNT(*) AS total FROM sfa_portal_announcements").first(),bind(db,`SELECT a.id,a.title,a.body,a.audience,a.class_name AS className,a.target_user_id AS targetId,a.starts_on AS startsOn,a.ends_on AS endsOn,a.active,a.created_at AS createdAt,a.updated_at AS updatedAt,a.updated_by AS updatedBy,
        (SELECT COUNT(*) FROM sfa_portal_announcement_reads r WHERE r.announcement_id=a.id) AS readCount
        FROM sfa_portal_announcements a ORDER BY a.active DESC,a.starts_on DESC,a.updated_at DESC LIMIT 10 OFFSET ?`,(page-1)*10).all()]);
      return {owner:true,page,pageSize:10,total:count.total,pages:Math.max(1,Math.ceil(count.total/10)),announcements:rows.results};
    }
    const userId=user.role==="teacher"?user.teacherId:user.role==="student"?user.studentId:user.username;
    let className="";
    if(user.role==="student")className=(await bind(db,"SELECT class_name FROM sfa_students WHERE id=? AND active=1",user.studentId).first())?.class_name||"";
    const today=dayInPakistan().slice(0,10);
    const rawPage=Number(params.get("page")||1),page=Number.isSafeInteger(rawPage)&&rawPage>0?rawPage:1;
    if(page>100000)fail("Choose a lower announcement page.");
    const [count,rows]=await Promise.all([bind(db,`SELECT COUNT(*) AS total FROM sfa_portal_announcements a
      WHERE a.active=1 AND a.starts_on<=? AND (a.ends_on IS NULL OR a.ends_on>=?)
        AND (a.audience='all' OR a.audience=?) AND (a.audience<>'student' OR a.class_name='*' OR a.class_name=?)
        AND (a.target_user_id IS NULL OR a.target_user_id=?)`,today,today,user.role,className,userId).first(),bind(db,`SELECT a.id,a.title,a.body,a.audience,a.class_name AS className,a.target_user_id AS targetId,a.starts_on AS startsOn,a.ends_on AS endsOn,
        COALESCE(r.read_at IS NOT NULL,0) AS isRead
      FROM sfa_portal_announcements a LEFT JOIN sfa_portal_announcement_reads r
        ON r.announcement_id=a.id AND r.role=? AND r.user_id=?
      WHERE a.active=1 AND a.starts_on<=? AND (a.ends_on IS NULL OR a.ends_on>=?)
        AND (a.audience='all' OR a.audience=?) AND (a.audience<>'student' OR a.class_name='*' OR a.class_name=?)
        AND (a.target_user_id IS NULL OR a.target_user_id=?)
      ORDER BY a.starts_on DESC,a.created_at DESC LIMIT 10 OFFSET ?`,user.role,userId,today,today,user.role,className,userId,(page-1)*10).all()]);
    return {owner:false,page,pageSize:10,total:Number(count?.total||0),pages:Math.max(1,Math.ceil(Number(count?.total||0)/10)),announcements:rows.results};
  }
  if(method!=="PUT")fail("Method unavailable.",405);
  if(body.action==="read"){
    if(user.role==="owner")fail("Owner accounts do not need announcement read receipts.",403);
    if(!(await portalFeatureAllowed(db,user,"announcements")))fail("The owner has disabled announcements for your account.",403);
    const id=requiredText(body.id,"Announcement",160),today=dayInPakistan().slice(0,10),row=await bind(db,"SELECT audience,class_name,target_user_id AS targetId FROM sfa_portal_announcements WHERE id=? AND active=1 AND starts_on<=? AND (ends_on IS NULL OR ends_on>=?)",id,today,today).first();
    if(!row||!(row.audience==="all"||row.audience===user.role))fail("Announcement not found or unavailable.",404);
    const userId=user.role==="teacher"?user.teacherId:user.role==="student"?user.studentId:user.username;
    if(user.role==="student"&&row.audience==="student"&&row.class_name!=="*"&&row.class_name!==(await bind(db,"SELECT class_name FROM sfa_students WHERE id=?",user.studentId).first())?.class_name)fail("Announcement not found or unavailable.",404);
    const currentUserId=user.role==="teacher"?user.teacherId:user.role==="student"?user.studentId:user.username;
    if(row.targetId&&row.targetId!==currentUserId)fail("Announcement not found or unavailable.",404);
    await bind(db,"INSERT INTO sfa_portal_announcement_reads(announcement_id,role,user_id) VALUES(?,?,?) ON CONFLICT DO NOTHING",id,user.role,userId).run();
    return {read:true,id};
  }
  if(user.role!=="owner")fail("Only the owner can manage announcements.",403);
  const actor=user.username||user.name||"owner";
  if(body.action==="save"){
    const title=announcementText(body.title,"Announcement title",120),text=announcementText(body.body,"Announcement text",4000);
    const audience=body.audience;
    if(!["all","teacher","helper","student"].includes(audience))fail("Choose who should receive this announcement.");
    const className=audience==="student"?(body.className||"*"):"*";
    if(className!=="*"&&!(await portalClassExists(db,className)))fail("Choose a valid class for this announcement.");
    const targetId=typeof body.targetId==="string"?body.targetId.trim():"";
    if(targetId){const target=audience==="teacher"?await bind(db,"SELECT id FROM sfa_teachers WHERE id=? AND active=1",targetId).first():audience==="student"?await bind(db,"SELECT id FROM sfa_students WHERE id=? AND active=1 AND (?='*' OR class_name=? COLLATE NOCASE)",targetId,className,className).first():audience==="helper"?await bind(db,"SELECT username AS id FROM sfa_portal_users WHERE username=? AND role='helper' AND active=1",targetId).first():null;if(!target)fail("Choose an active recipient from the selected audience.");}
    const startsOn=validDay(body.startsOn||dayInPakistan().slice(0,10),"Start date").value;
    const endsOn=body.endsOn?validDay(body.endsOn,"End date").value:null;
    if(endsOn&&endsOn<startsOn)fail("End date must be on or after the start date.");
    if(typeof body.active!=="boolean")fail("Choose whether the announcement is active.");
    const id=typeof body.id==="string"&&body.id?requiredText(body.id,"Announcement",160):idFor("announcement");
    const current=await bind(db,"SELECT id FROM sfa_portal_announcements WHERE id=?",id).first();
    const action=current?(body.active?"update":"archive"):"create";
    const statement=current
      ?bind(db,"UPDATE sfa_portal_announcements SET title=?,body=?,audience=?,class_name=?,target_user_id=?,starts_on=?,ends_on=?,active=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",title,text,audience,className,targetId||null,startsOn,endsOn,Number(body.active),actor,id)
      :bind(db,"INSERT INTO sfa_portal_announcements(id,title,body,audience,class_name,target_user_id,starts_on,ends_on,active,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)",id,title,text,audience,className,targetId||null,startsOn,endsOn,Number(body.active),actor,actor);
    await db.batch([statement,bind(db,"INSERT INTO sfa_portal_announcement_audit(announcement_id,action,title,body,changed_by) VALUES(?,?,?,?,?)",id,action,title,text,actor)]);
    return {saved:true,id};
  }
  fail("Unknown announcement action.");
}

function requiredText(value, label, max = 100) {
  const clean = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!clean || clean.length > max || /[\x00-\x1f\x7f]/.test(clean)) {
    fail(label + " is required and must be " + max + " characters or fewer.");
  }
  return clean;
}

function phone(value, label, optional = false) {
  let normalized = typeof value === "string" ? value.trim().replace(/[\s()-]+/g, "") : "";
  if (!normalized && optional) return "";
  if (/^0\d{10}$/.test(normalized)) normalized = "+92" + normalized.slice(1);
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) fail(label + " must include the country code, such as +92.");
  return normalized;
}

function validDay(value, label = "Date") {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d$/.test(value)) fail(label + " must be a valid date.");
  const time = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) fail(label + " must be a valid date.");
  return { value, time, sunday: new Date(time).getUTCDay() === 0 };
}

function dayInPakistan() {
  return new Date(Date.now() + 18_000_000).toISOString();
}

function bool(value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") fail("Use a true or false status.");
  return value;
}

function idFor(role) {
  return role + "-" + crypto.randomUUID();
}

function bind(db, sql, ...args) {
  const statement = db.prepare(sql);
  return args.length ? statement.bind(...args) : statement;
}

async function getRoster(db, user) {
  const classCatalog=await getPortalClasses(db);
  const availableClasses=classCatalog.filter(item=>!item.hasSections);
  const sectionParents=classCatalog.filter(item=>item.hasSections&&!item.isSection).map(item=>item.className);
  const owner = user.role === "owner";
  if (owner) {
    const [teachers, students, helpers, classes] = await Promise.all([
      bind(db, `SELECT t.id, t.name, t.phone, t.active,
        (SELECT u.username FROM sfa_portal_users u WHERE u.teacher_id=t.id
          AND u.role='teacher' ORDER BY u.active DESC, u.rowid DESC LIMIT 1) AS username
        FROM sfa_teachers t ORDER BY t.active DESC,t.name COLLATE NOCASE`).all(),
      bind(db, `SELECT s.*, p.student_phone AS studentPhone,p.guardian_name AS guardianName,
        g.phone AS guardianPhone, (g.approved_phone IS NOT NULL) AS guardianApproved
        FROM sfa_students s LEFT JOIN sfa_guardians g ON g.student_id=s.id
        LEFT JOIN sfa_portal_student_profiles p ON p.student_id=s.id
        ORDER BY s.active DESC,s.class_name COLLATE NOCASE,s.name COLLATE NOCASE`).all(),
      bind(db, "SELECT name,username,active FROM sfa_portal_users WHERE role='helper' ORDER BY active DESC,name COLLATE NOCASE").all(),
      Promise.resolve({results:availableClasses}),
    ]);
    return { teachers: teachers.results, students: students.results, helpers: helpers.results,sectionParents,
      classes:classes.results.map(row=>row.className),testClasses:classes.results.filter(row=>row.testSession).map(row=>row.className),
      subjectClasses:classes.results.filter(row=>row.subjectAssignable).map(row=>row.className) };
  }

  const teacherOnly = user.role === "teacher";
  const teacherHasDirectory = teacherOnly && await portalFeatureAllowed(db,user,"students");
  const teachers = await bind(db, "SELECT id,name,active FROM sfa_teachers WHERE active=1"
    + (teacherOnly && !teacherHasDirectory ? " AND id=?" : "") + " ORDER BY name COLLATE NOCASE",
    ...(teacherOnly && !teacherHasDirectory ? [user.teacherId] : [])).all();
  const students = await bind(db, `SELECT s.id,s.name,s.class_name,s.teacher_id,s.active
    FROM sfa_students s JOIN sfa_teachers t ON t.id=s.teacher_id AND t.active=1 WHERE s.active=1`
    + (teacherOnly && !teacherHasDirectory ? " AND s.teacher_id=?" : "") + " ORDER BY s.class_name COLLATE NOCASE,s.name COLLATE NOCASE",
    ...(teacherOnly && !teacherHasDirectory ? [user.teacherId] : [])).all();
  return { teachers: teachers.results, students: students.results,sectionParents,classes:availableClasses.map(row=>row.className),
    testClasses:availableClasses.filter(row=>row.testSession).map(row=>row.className),subjectClasses:availableClasses.filter(row=>row.subjectAssignable).map(row=>row.className) };
}

async function teacherRecord(db, body) {
  await ensureProfileWorkflowSchema(db);
  const previous = body.id && await bind(db, "SELECT * FROM sfa_teachers WHERE id=?", body.id).first();
  if (body.id && !previous) fail("Teacher not found.", 404);
  const id = previous?.id || idFor("t");
  const name = requiredText(body.name, "Teacher name");
  const number = phone(body.phone, "Teacher WhatsApp");
  const active = bool(body.active, previous?.active !== 0);
  if (!active && previous?.active) {
    const activeStudents = await bind(db, "SELECT COUNT(*) AS count FROM sfa_students WHERE teacher_id=? AND active=1", id).first();
    if (Number(activeStudents?.count || 0) > 0) fail("Reassign or archive this teacher's active students first.");
  }
  const current = previous && await bind(db, `SELECT username FROM sfa_portal_users
    WHERE teacher_id=? AND role='teacher' ORDER BY active DESC, rowid DESC LIMIT 1`, id).first();
  const username = (typeof body.username === "string" ? body.username.trim().toLowerCase() : "") || current?.username;
  if (body.password && !username) fail("Enter a sign-in username with the password.");
  const statements = [bind(db, `INSERT INTO sfa_teachers(id,name,phone,active) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,phone=excluded.phone,active=excluded.active`,
    id, name, number, Number(active))];
  const extraProfile=await extendedProfileValues(db,"teacher",id);
  if(Object.hasOwn(extraProfile,"legalName")){extraProfile.legalName=name;statements.push(bind(db,"INSERT INTO sfa_portal_extended_profiles(role,profile_id,details_json,updated_by) VALUES('teacher',?,?,?) ON CONFLICT(role,profile_id) DO UPDATE SET details_json=excluded.details_json,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP",id,JSON.stringify(extraProfile),"owner"));}
  const oldValues=previous?{name:previous.name,phone:previous.phone||"",active:Boolean(previous.active)}:{};
  const newValues={name,phone:number,active};
  if(!previous||JSON.stringify(oldValues)!==JSON.stringify(newValues))statements.push(bind(db,
    "INSERT INTO sfa_portal_profile_audit(request_id,role,profile_id,action,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?,?)",
    idFor("owner-profile"),"teacher",id,"owner_edit",JSON.stringify(oldValues),JSON.stringify(newValues),"owner"));

  if (username) {
    const credential = await prepareCredentialChange(db, {
      username, name, role: "teacher", teacherId: id, password: body.password, active,
      previousUsername: current?.username || ""
    });
    if (credential) {
      statements.push(credential);
      if (current?.username) statements.push(bind(db,"DELETE FROM sfa_portal_sessions WHERE username IN (?,?)",current.username,username));
    }
  }
  await db.batch(statements);
  return { id };
}

async function studentRecord(db, body) {
  await ensureProfileWorkflowSchema(db);
  const previous = body.id && await bind(db, "SELECT * FROM sfa_students WHERE id=?", body.id).first();
  if (body.id && !previous) fail("Student not found.", 404);
  const id = previous?.id || idFor("s");
  const name = requiredText(body.name, "Student name");
  const className = requiredText(body.class_name, "Class", 60);
  if (!(await portalClassExists(db,className))) fail("Choose a class from the academy class list.");
  const teacher = await bind(db, "SELECT id,name,active FROM sfa_teachers WHERE id=?", body.teacher_id ?? "").first();
  if (!teacher) fail("Select a teacher.");
  const active = bool(body.active, previous?.active !== 0);
  if (active && !teacher.active && previous?.teacher_id !== teacher.id) fail("Select an active teacher.");
  const guardian = await bind(db, "SELECT phone, approved_phone FROM sfa_guardians WHERE student_id=?", id).first();
  const number = body.guardianPhone === undefined ? guardian?.phone || "" : phone(body.guardianPhone, "Parent WhatsApp", true);
  // The academy owner verifies the guardian number by entering and saving it.
  const approve = Boolean(number);
  const statements = [bind(db, `INSERT INTO sfa_students(id,name,class_name,teacher_id,active) VALUES(?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,class_name=excluded.class_name,
    teacher_id=excluded.teacher_id,active=excluded.active`, id, name, className, teacher.id, Number(active))];
  if (number) {
    statements.push(bind(db, `INSERT INTO sfa_guardians(student_id,phone,approved_phone) VALUES(?,?,?)
      ON CONFLICT(student_id) DO UPDATE SET phone=excluded.phone, approved_phone=excluded.approved_phone`,
      id, number, approve ? number : null));
  } else if (guardian) {
    statements.push(bind(db, "DELETE FROM sfa_guardians WHERE student_id=?", id));
  }
  if (body.studentPhone !== undefined || body.guardianName !== undefined) {
    const profile = await bind(db, "SELECT student_phone,guardian_name FROM sfa_portal_student_profiles WHERE student_id=?", id).first();
    const studentPhone = body.studentPhone === undefined
      ? profile?.student_phone || null : phone(body.studentPhone, "Student phone", true) || null;
    const guardianName = body.guardianName === undefined ? profile?.guardian_name || null
      : (typeof body.guardianName === "string" && body.guardianName.trim()
        ? requiredText(body.guardianName, "Parent or guardian name") : null);
    statements.push(bind(db, `INSERT INTO sfa_portal_student_profiles(student_id,student_phone,guardian_name) VALUES(?,?,?)
      ON CONFLICT(student_id) DO UPDATE SET student_phone=excluded.student_phone,guardian_name=excluded.guardian_name`,
      id,studentPhone,guardianName));
  }
  const previousProfile=previous?await bind(db,`SELECT p.student_phone AS studentPhone,p.guardian_name AS guardianName,g.phone AS guardianPhone
    FROM sfa_students s LEFT JOIN sfa_portal_student_profiles p ON p.student_id=s.id
    LEFT JOIN sfa_guardians g ON g.student_id=s.id WHERE s.id=?`,id).first():null;
  const oldTeacherName=previous?(await bind(db,"SELECT name FROM sfa_teachers WHERE id=?",previous.teacher_id).first())?.name||"Former teacher":"";
  const oldValues=previous?{name:previous.name,className:previous.class_name,assignedTeacher:oldTeacherName,active:Boolean(previous.active),
    studentPhone:previousProfile?.studentPhone||"",guardianName:previousProfile?.guardianName||"",guardianPhone:previousProfile?.guardianPhone||""}:{};
  const newValues={name,className,assignedTeacher:teacher.name,active,studentPhone:body.studentPhone===undefined?(previousProfile?.studentPhone||""):phone(body.studentPhone,"Student phone",true),
    guardianName:body.guardianName===undefined?(previousProfile?.guardianName||""):(typeof body.guardianName==="string"?body.guardianName.trim():""),guardianPhone:number};
  if(!previous||JSON.stringify(oldValues)!==JSON.stringify(newValues))statements.push(bind(db,
    "INSERT INTO sfa_portal_profile_audit(request_id,role,profile_id,action,old_json,new_json,changed_by) VALUES(?,?,?,?,?,?,?)",
    idFor("owner-profile"),"student",id,"owner_edit",JSON.stringify(oldValues),JSON.stringify(newValues),"owner"));
  if (!active) {
    await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_student_users (username TEXT PRIMARY KEY, student_id TEXT NOT NULL UNIQUE REFERENCES sfa_students(id) ON DELETE CASCADE, salt TEXT NOT NULL, password_hash TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const login=await bind(db,"SELECT username FROM sfa_portal_student_users WHERE student_id=?",id).first();
    if(login){
      statements.push(bind(db,"UPDATE sfa_portal_student_users SET active=0,updated_at=CURRENT_TIMESTAMP WHERE student_id=?",id));
      statements.push(bind(db,"DELETE FROM sfa_portal_sessions WHERE username=?",login.username));
    }
  }
  await db.batch(statements);
  return { id, guardianVerified: approve };
}

async function deleteArchivedStudent(db,body){
  const id=typeof body?.id==="string"?body.id.trim():"";
  if(!id||id.length>160)fail("Choose an archived student.");
  await Promise.all([ensureStudentLeaveSchema(db),ensureProfileWorkflowSchema(db),ensurePortalAcademicSchema(db),ensurePortalLearningSchema(db),ensureExamReminderSchema(db),ensureAttendanceAuditSchema(db),ensureAnnouncementsSchema(db)]);
  const student=await bind(db,"SELECT id,name,active FROM sfa_students WHERE id=?",id).first();
  if(!student)fail("Student not found.",404);
  if(student.active)fail("Archive the student before permanently deleting the record.",409);
  const usernames=(await bind(db,"SELECT username FROM sfa_portal_student_users WHERE student_id=?",id).all()).results.map(row=>row.username);
  const statements=[];
  if(usernames.length)statements.push(bind(db,"DELETE FROM sfa_portal_sessions WHERE username IN ("+usernames.map(()=>"?").join(",")+")",...usernames));
  statements.push(
    bind(db,`UPDATE sfa_submissions SET marks_json=COALESCE((SELECT json_group_array(json(value)) FROM json_each(sfa_submissions.marks_json) WHERE json_extract(value,'$[0]')<>?),'[]')
      WHERE EXISTS(SELECT 1 FROM json_each(sfa_submissions.marks_json) WHERE json_extract(value,'$[0]')=?)`,id,id),
    bind(db,"DELETE FROM sfa_portal_roster_snapshot WHERE student_id=?",id),
    bind(db,`UPDATE sfa_portal_attendance_audit SET
      previous_marks_json=CASE WHEN previous_marks_json IS NULL THEN NULL ELSE COALESCE((SELECT json_group_array(json(value)) FROM json_each(previous_marks_json) WHERE json_extract(value,'$[0]')<>?),'[]') END,
      new_marks_json=CASE WHEN new_marks_json IS NULL THEN NULL ELSE COALESCE((SELECT json_group_array(json(value)) FROM json_each(new_marks_json) WHERE json_extract(value,'$[0]')<>?),'[]') END
      WHERE EXISTS(SELECT 1 FROM json_each(COALESCE(new_marks_json,'[]')) WHERE json_extract(value,'$[0]')=?)
        OR EXISTS(SELECT 1 FROM json_each(COALESCE(previous_marks_json,'[]')) WHERE json_extract(value,'$[0]')=?)`,id,id,id,id),
    bind(db,`UPDATE sfa_portal_test_submissions SET entries_json=COALESCE((SELECT json_group_array(json(value)) FROM json_each(sfa_portal_test_submissions.entries_json) WHERE json_extract(value,'$.studentId')<>?),'[]')
      WHERE EXISTS(SELECT 1 FROM json_each(sfa_portal_test_submissions.entries_json) WHERE json_extract(value,'$.studentId')=?)`,id,id),
    bind(db,`UPDATE sfa_portal_test_correction_requests SET
      changes_json=json_set(changes_json,
        '$.changes',json(COALESCE((SELECT json_group_array(json(value)) FROM json_each(COALESCE(json_extract(changes_json,'$.changes'),'[]')) WHERE json_extract(value,'$.studentId')<>?),'[]')),
        '$.initialEntries',json(COALESCE((SELECT json_group_array(json(value)) FROM json_each(COALESCE(json_extract(changes_json,'$.initialEntries'),'[]')) WHERE json_extract(value,'$.studentId')<>?),'[]'))),
      status='stale',reviewed_by='owner',reviewed_at=CURRENT_TIMESTAMP,review_note='A student in this request was permanently deleted.'
      WHERE EXISTS(SELECT 1 FROM json_each(COALESCE(json_extract(changes_json,'$.changes'),'[]')) WHERE json_extract(value,'$.studentId')=?)
        OR EXISTS(SELECT 1 FROM json_each(COALESCE(json_extract(changes_json,'$.initialEntries'),'[]')) WHERE json_extract(value,'$.studentId')=?)`,id,id,id,id),
    bind(db,"DELETE FROM sfa_portal_test_marks WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_test_absences WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_test_audit WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_test_status_audit WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_student_subjects WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_student_leaves WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_leave_audit WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_exam_reminders WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_exam_reminder_audit WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_student_document_access WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_student_document_nodes WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_student_document_audit WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_messages WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_conversation_state WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_conversation_audit WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_announcement_reads WHERE role='student' AND user_id=?",id),
    bind(db,"DELETE FROM sfa_portal_profile_requests WHERE role='student' AND profile_id=?",id),
    bind(db,"DELETE FROM sfa_portal_profile_audit WHERE role='student' AND profile_id=?",id),
    bind(db,"DELETE FROM sfa_portal_student_users WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_portal_student_profiles WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_guardians WHERE student_id=?",id),
    bind(db,"DELETE FROM sfa_students WHERE id=? AND active=0",id)
  );
  const result=await db.batch(statements);
  if(!result.at(-1)?.meta?.changes)fail("The student record changed while it was being deleted. Refresh and try again.",409);
  return {deleted:true,name:student.name};
}

async function deleteArchivedTeacher(db,body){
  const id=typeof body?.id==="string"?body.id.trim():"";
  if(!id||id.length>160)fail("Choose an archived teacher.");
  await Promise.all([ensureAttendanceAuditSchema(db),ensureProfileWorkflowSchema(db),ensurePortalAcademicSchema(db),ensurePortalLearningSchema(db),ensureTeacherAttendanceSchema(db)]);
  const teacher=await bind(db,"SELECT id,name,active FROM sfa_teachers WHERE id=?",id).first();
  if(!teacher)fail("Teacher not found.",404);
  if(teacher.active)fail("Archive the teacher before permanently deleting the record.",409);
  const assigned=await bind(db,"SELECT COUNT(*) AS count FROM sfa_students WHERE teacher_id=?",id).first();
  if(Number(assigned?.count||0))fail("Reassign or permanently delete this teacher's archived students first.",409);
  const usernames=(await bind(db,"SELECT username FROM sfa_portal_users WHERE teacher_id=? AND role='teacher'",id).all()).results.map(row=>row.username);
  const statements=[];
  if(usernames.length)statements.push(bind(db,"DELETE FROM sfa_portal_sessions WHERE username IN ("+usernames.map(()=>"?").join(",")+")",...usernames));
  statements.push(
    bind(db,"DELETE FROM sfa_submissions WHERE teacher_id=?",id),
    bind(db,"DELETE FROM sfa_portal_roster_snapshot WHERE teacher_id=?",id),
    bind(db,"DELETE FROM sfa_portal_attendance_audit WHERE teacher_id=?",id),
    bind(db,"DELETE FROM sfa_portal_test_submissions WHERE submitted_teacher_id=?",id),
    bind(db,"DELETE FROM sfa_portal_test_correction_requests WHERE requester_username IN (SELECT username FROM sfa_portal_users WHERE teacher_id=? AND role='teacher')",id),
    bind(db,"DELETE FROM sfa_portal_profile_requests WHERE role='teacher' AND profile_id=?",id),
    bind(db,"DELETE FROM sfa_portal_profile_audit WHERE role='teacher' AND profile_id=?",id),
    bind(db,"DELETE FROM sfa_portal_student_document_access WHERE teacher_id=?",id),
    bind(db,"DELETE FROM sfa_portal_teacher_permissions WHERE teacher_id=?",id),
    bind(db,"DELETE FROM sfa_portal_teacher_work_rules WHERE teacher_id=?",id),
    bind(db,"DELETE FROM sfa_portal_teacher_attendance_resets WHERE teacher_id=?",id),
    bind(db,"DELETE FROM sfa_day_controls WHERE target=?",id),
    bind(db,"DELETE FROM sfa_portal_users WHERE teacher_id=? AND role='teacher'",id),
    bind(db,"DELETE FROM sfa_teachers WHERE id=? AND active=0",id)
  );
  const result=await db.batch(statements);
  if(!result.at(-1)?.meta?.changes)fail("The teacher record changed while it was being deleted. Refresh and try again.",409);
  return {deleted:true,name:teacher.name};
}

async function helperRecord(db, body) {
  const name = requiredText(body.name, "Helper name");
  const username = requiredText(body.username, "Username", 64).toLowerCase();
  const previousUsername = typeof body.previousUsername === "string" ? body.previousUsername.trim().toLowerCase() : "";
  const current = previousUsername
    ? await bind(db, "SELECT username,active FROM sfa_portal_users WHERE username=? AND role='helper'", previousUsername).first()
    : await bind(db, "SELECT username,active FROM sfa_portal_users WHERE username=? AND role='helper'", username).first();
  if (previousUsername && !current) fail("The helper sign-in no longer exists. Refresh and try again.",404);
  const active = bool(body.active, current?.active !== 0);
  const statement = await prepareCredentialChange(db, { username, name, role: "helper", password: body.password, active, previousUsername });
  const statements = [statement];
  if (current?.username) statements.push(bind(db,"DELETE FROM sfa_portal_sessions WHERE username IN (?,?)",current.username,username));
  await db.batch(statements);
  return { username };
}

async function removeStaffCredentials(db, body) {
  const role=body?.role;
  if(role==="teacher"){
    if(typeof body.teacherId!=="string"||!body.teacherId)fail("Choose a teacher.");
    const teacher=await bind(db,"SELECT id FROM sfa_teachers WHERE id=?",body.teacherId).first();
    if(!teacher)fail("Teacher not found.",404);
    const accounts=await bind(db,"SELECT username FROM sfa_portal_users WHERE role='teacher' AND teacher_id=?",teacher.id).all();
    if(!accounts.results.length)fail("This teacher has no sign-in to remove.",404);
    const names=accounts.results.map(row=>row.username);
    const marks=names.map(()=>"?").join(",");
    await db.batch([
      bind(db,"DELETE FROM sfa_portal_sessions WHERE username IN ("+marks+")",...names),
      bind(db,"DELETE FROM sfa_portal_users WHERE role='teacher' AND teacher_id=?",teacher.id)
    ]);
    return {removed:true,role,teacherId:teacher.id};
  }
  if(role==="helper"){
    const username=requiredText(body.username,"Helper username",40).toLowerCase();
    const account=await bind(db,"SELECT username FROM sfa_portal_users WHERE username=? AND role='helper'",username).first();
    if(!account)fail("Helper sign-in not found.",404);
    await db.batch([
      bind(db,"DELETE FROM sfa_portal_sessions WHERE username=?",username),
      bind(db,"DELETE FROM sfa_portal_users WHERE username=? AND role='helper'",username)
    ]);
    return {removed:true,role,username};
  }
  fail("Choose a valid staff account type.");
}

async function authorizeTeacher(db, user, teacherId, allowInactiveOwner = false) {
  if (typeof teacherId !== "string" || !teacherId ||
      (user.role === "teacher" && user.teacherId !== teacherId)) fail("You can only open the attendance you are assigned.", 403);
  const teacher = await bind(db, "SELECT id,name,active FROM sfa_teachers WHERE id=?", teacherId).first();
  if (!teacher || (!teacher.active && !(allowInactiveOwner && user.role === "owner"))) fail("Teacher not found or inactive.", 404);
  return teacher;
}

function closedClause() {
  return "NOT EXISTS (SELECT 1 FROM sfa_day_controls c WHERE c.day=? AND c.target='*' AND c.enabled=1)";
}

function noticeInProgress(db, day) {
  return bind(db, `SELECT 1 FROM sfa_outbound o JOIN json_each(?) m
    ON replace(o.message_key,'sms-absence-','absence-')='absence-' || ? || '-' || json_extract(m.value,'$[0]')
    WHERE o.status IN ('accepted','sending','sent','delivered','read','uncertain') OR o.status LIKE 'uncertain_%' LIMIT 1`);
}

function validExamReminderDate(value,label){
  if(typeof value!=="string"||!/^20\d\d-\d\d-\d\d$/.test(value))fail("Enter a valid exam "+label+" date.");
  const parsed=new Date(value+"T00:00:00Z");
  if(!Number.isFinite(parsed.valueOf())||parsed.toISOString().slice(0,10)!==value)fail("Enter a valid exam "+label+" date.");
  return value;
}
async function examRemindersForAttendance(db,day,teacherId){
  await ensureExamReminderSchema(db);
  const rows=await bind(db,`SELECT r.student_id AS studentId,r.id,r.exam_name AS examName,r.start_date AS startDate,r.end_date AS endDate,r.note
    FROM sfa_portal_exam_reminders r JOIN sfa_students s ON s.id=r.student_id
    WHERE s.teacher_id=? AND s.active=1 AND ?<=COALESCE(r.end_date,date(r.start_date,'+30 day'))
    ORDER BY r.start_date,r.exam_name COLLATE NOCASE`,teacherId,day).all();
  return rows.results;
}
async function ownerExamReminders(db,method,params,body,user){
  if(user.role!=="owner")fail("Only the owner can manage exam reminders.",403);
  await ensureExamReminderSchema(db);
  if(method==="GET"){
    const todayValue=dayInPakistan().slice(0,10);
    const rows=await bind(db,`SELECT r.id,r.student_id AS studentId,s.name AS studentName,s.class_name AS className,s.teacher_id AS teacherId,t.name AS teacherName,
      r.exam_name AS examName,r.start_date AS startDate,r.end_date AS endDate,r.note,r.created_at AS createdAt,r.updated_at AS updatedAt
      FROM sfa_portal_exam_reminders r JOIN sfa_students s ON s.id=r.student_id LEFT JOIN sfa_teachers t ON t.id=s.teacher_id
      WHERE s.active=1 AND ?<=COALESCE(r.end_date,date(r.start_date,'+30 day'))
      ORDER BY r.start_date,s.class_name COLLATE NOCASE,s.name COLLATE NOCASE`,todayValue).all();
    return {reminders:rows.results};
  }
  if(method!=="PUT")fail("Method unavailable.",405);
  const action=body.action,actor=user.username||user.name||"owner";
  if(action==="delete"){
    const id=typeof body.id==="string"?body.id:"";
    const row=await bind(db,`SELECT r.id,r.student_id AS studentId,s.name AS studentName,r.exam_name AS examName
      FROM sfa_portal_exam_reminders r JOIN sfa_students s ON s.id=r.student_id WHERE r.id=?`,id).first();
    if(!row)fail("That exam reminder no longer exists.",404);
    await db.batch([
      bind(db,"DELETE FROM sfa_portal_exam_reminders WHERE id=?",row.id),
      bind(db,"INSERT INTO sfa_portal_exam_reminder_audit(reminder_id,student_id,student_name,exam_name,action,changed_by) VALUES(?,?,?,?,?,?)",row.id,row.studentId,row.studentName,row.examName,"delete",actor)
    ]);
    return {deleted:true};
  }
  if(action!=="save")fail("Choose a valid exam-reminder action.");
  const studentId=typeof body.studentId==="string"?body.studentId.trim():"";
  if(!studentId||studentId.length>160)fail("Choose a student for this exam reminder.");
  const student=await bind(db,"SELECT id,name FROM sfa_students WHERE id=? AND active=1",studentId).first();
  if(!student)fail("Choose an active student.",404);
  const examName=typeof body.examName==="string"?body.examName.trim():"";
  if(!examName||examName.length>80||/[\x00-\x1f\x7f]/.test(examName))fail("Exam name is required and must be 80 characters or fewer.");
  const startDate=validExamReminderDate(body.startDate,"start"),endDate=body.endDate?validExamReminderDate(body.endDate,"end"):null;
  if(endDate&&endDate<startDate)fail("Exam end date cannot be before its start date.");
  const noteText=typeof body.note==="string"?body.note.trim():"";
  if(noteText.length>300||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(noteText))fail("Reminder note must be 300 characters or fewer.");
  const id=typeof body.id==="string"&&body.id?body.id:"exam-reminder-"+crypto.randomUUID();
  const old=body.id?await bind(db,"SELECT id FROM sfa_portal_exam_reminders WHERE id=?",id).first():null;
  if(body.id&&!old)fail("That exam reminder no longer exists.",404);
  const now=new Date().toISOString();
  await db.batch([
    old?bind(db,`UPDATE sfa_portal_exam_reminders SET student_id=?,exam_name=?,start_date=?,end_date=?,note=?,updated_by=?,updated_at=? WHERE id=?`,student.id,examName,startDate,endDate,noteText,actor,now,id):bind(db,`INSERT INTO sfa_portal_exam_reminders(id,student_id,exam_name,start_date,end_date,note,created_by,updated_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,id,student.id,examName,startDate,endDate,noteText,actor,actor,now,now),
    bind(db,"INSERT INTO sfa_portal_exam_reminder_audit(reminder_id,student_id,student_name,exam_name,action,changed_by) VALUES(?,?,?,?,?,?)",id,student.id,student.name,examName,old?"edit":"create",actor)
  ]);
  return {saved:true,id};
}

async function readAttendance(db, user, day, teacherId) {
  if (user.role === "teacher" && day > dayInPakistan().slice(0, 10)) fail("Teachers cannot view future attendance dates.",403);
  const teacher = await authorizeTeacher(db, user, teacherId, true);
  await ensureStudentLeaveSchema(db);
  const entry = await bind(db, "SELECT marks_json FROM sfa_submissions WHERE day=? AND teacher_id=?", day, teacher.id).first();
  const marks = entry ? JSON.parse(entry.marks_json) : [];
  const leaves=(await bind(db,`SELECT l.student_id AS studentId,s.name,s.class_name AS className,l.reason
    FROM sfa_portal_student_leaves l JOIN sfa_students s ON s.id=l.student_id
    WHERE l.day=? AND s.teacher_id=? ORDER BY s.name COLLATE NOCASE`,day,teacher.id).all()).results;
  const leaveIds=new Set(leaves.map(item=>item.studentId));
  const visibleMarks=new Map(marks.filter(([,mark])=>mark!=="L"));
  for(const id of leaveIds)visibleMarks.set(id,"L");
  const extras = { marks:[...visibleMarks], leaves, submitted: Boolean(entry) };
  extras.examReminders=await examRemindersForAttendance(db,day,teacher.id);
  if (entry) {
    const snapshot = await bind(db, `SELECT json_extract(mark.value,'$[0]') AS id,
      COALESCE(saved.student_name,s.name) AS name, COALESCE(saved.class_name,s.class_name) AS class_name,
      ? AS teacher_id, 1 AS active
      FROM json_each(?) mark
      LEFT JOIN sfa_students s ON s.id=json_extract(mark.value,'$[0]')
      LEFT JOIN sfa_portal_roster_snapshot saved ON saved.day=? AND saved.teacher_id=?
        AND saved.student_id=json_extract(mark.value,'$[0]')
      ORDER BY class_name COLLATE NOCASE,name COLLATE NOCASE`, teacher.id, entry.marks_json, day, teacher.id).all();
    extras.students = snapshot.results;
    if (user.role === "owner") {
      extras.noticesAlreadySent = Boolean(await noticeInProgress(db, day).bind(entry.marks_json, day).first());
    }
  }
  return extras;
}

async function saveAttendance(db, user, body) {
  await ensureAttendanceAuditSchema(db);
  const { value: day, sunday } = validDay(body.date);
  if (sunday) fail("Sunday is report-only. Select a teaching day.");
  if (user.role === "teacher" && day !== dayInPakistan().slice(0, 10) && !(await teacherAttendancePolicy(db,user,"teacher_previous_attendance",false))) {
    fail("Teachers can submit and correct attendance for today only.", 403);
  }
  if (day > dayInPakistan().slice(0,10)) fail("Attendance cannot be submitted for a future date.");
  const teacher = await authorizeTeacher(db, user, body.teacherId, true);
  await ensureStudentLeaveSchema(db);
  const leaves=(await bind(db,"SELECT l.student_id AS studentId FROM sfa_portal_student_leaves l JOIN sfa_students s ON s.id=l.student_id WHERE l.day=? AND s.teacher_id=?",day,teacher.id).all()).results;
  const leaveIds=new Set(leaves.map(row=>row.studentId));
  const existing = await bind(db, "SELECT marks_json FROM sfa_submissions WHERE day=? AND teacher_id=?", day, teacher.id).first();
  if(user.role==="teacher"&&existing&&!(await teacherAttendancePolicy(db,user,"teacher_today_attendance_edit",true)))fail("The owner has disabled correcting today's saved attendance.",403);
  if (!existing && !teacher.active) fail("This teacher is inactive.", 409);
  if (existing && !["owner", "teacher", "helper"].includes(user.role)) fail("This list has already been submitted. Ask the owner to correct it.", 409);
  if (!Array.isArray(body.marks) || body.marks.length === 0 || body.marks.length > 1000) fail("Add one mark for every student.");
  const marks = new Map();
  for (const row of body.marks) {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string" ||
        (row[1] !== "P" && row[1] !== "A" && row[1] !== "L") || marks.has(row[0])) fail("Each student needs one present, absent or owner-assigned leave status.");
    if(user.role!=="owner"&&leaveIds.has(row[0])!== (row[1]==="L"))fail(leaveIds.has(row[0])?"A student on owner-assigned leave cannot be marked present or absent.":"Only the owner can assign a leave status.",403);
    marks.set(row[0], row[1]);
  }

  const ids = existing
    ? JSON.parse(existing.marks_json).map(row => row[0])
    : (await bind(db, "SELECT id FROM sfa_students WHERE teacher_id=? AND active=1 ORDER BY id", teacher.id).all()).results.map(row => row.id);
  if (ids.length !== marks.size || ids.some(id => !marks.has(id))) {
    fail("The roster or leave list changed, or attendance is incomplete. Reload the list and mark every student.", 409);
  }
  if (await bind(db, `SELECT 1 WHERE NOT ${closedClause()}`, day).first()) fail("Attendance is closed for this date.", 409);
  const records = JSON.stringify(ids.map(id => [id, marks.get(id)]));
  if (existing?.marks_json === records) return { saved: true, corrected: false };
  const action = existing ? "correct" : "submit";
  const change = existing
    ? bind(db, `UPDATE sfa_submissions SET marks_json=?
      WHERE day=? AND teacher_id=? AND marks_json=? AND ${closedClause()}`,
    records, day, teacher.id, existing.marks_json, day)
    : bind(db, `INSERT INTO sfa_submissions(day,teacher_id,marks_json,submitted_by_helper)
      SELECT ?,?,?,? WHERE ${closedClause()}
      AND EXISTS (SELECT 1 FROM sfa_teachers WHERE id=? AND active=1)
      AND (SELECT COUNT(*) FROM sfa_students WHERE teacher_id=? AND active=1)=?
      AND NOT EXISTS (SELECT 1 FROM json_each(?) m
        LEFT JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]') AND s.teacher_id=? AND s.active=1
        WHERE s.id IS NULL)
      ON CONFLICT(day,teacher_id) DO NOTHING`,
    day, teacher.id, records, Number(user.role === "helper"), day, teacher.id, teacher.id, ids.length, records, teacher.id);
  const statements=[];
  if(user.role==="owner")for(const id of ids){
    const nextMark=marks.get(id),hadLeave=leaveIds.has(id);
    if(nextMark==="L"&&!hadLeave){
      statements.push(
        bind(db,`INSERT INTO sfa_portal_student_leaves(day,student_id,reason,changed_by)
          SELECT ?,id,'',? FROM sfa_students WHERE id=? AND active=1
          ON CONFLICT(day,student_id) DO NOTHING`,day,user.username||user.name,id),
        bind(db,`INSERT INTO sfa_portal_leave_audit(day,student_id,student_name,action,reason,changed_by)
          SELECT ?,id,name,'set','',? FROM sfa_students WHERE id=? AND active=1 AND changes()>0`,day,user.username||user.name,id)
      );
    }else if(nextMark!=="L"&&hadLeave){
      statements.push(
        bind(db,`INSERT INTO sfa_portal_leave_audit(day,student_id,student_name,action,reason,changed_by)
          SELECT l.day,l.student_id,s.name,'remove',l.reason,? FROM sfa_portal_student_leaves l JOIN sfa_students s ON s.id=l.student_id
          WHERE l.day=? AND l.student_id=?`,user.username||user.name,day,id),
        bind(db,"DELETE FROM sfa_portal_student_leaves WHERE day=? AND student_id=?",day,id)
      );
    }
  }
  statements.push(change,bind(db, `INSERT INTO sfa_portal_attendance_audit(day,teacher_id,username,action,previous_marks_json,new_marks_json)
      SELECT ?,?,?,?,?,? WHERE changes()>0`, day, teacher.id, user.username || user.name, action, existing?.marks_json||null, records));
  const [saved] = await db.batch(statements);
  if (!saved.meta.changes) fail("This list changed while you were editing. Reload and try again.", 409);
  return {
    saved: true,
    corrected: Boolean(existing),
    noticesAlreadySent: Boolean(existing && await noticeInProgress(db, day).bind(existing.marks_json, day).first())
  };
}

async function ownerLeaves(db,params,body,method,user){
  await ensureStudentLeaveSchema(db);
  if(method==="GET"){
    const day=validDay(params.get("date")||dayInPakistan().slice(0,10)).value;
    const [leaves,audit]=await Promise.all([
      bind(db,`SELECT l.day AS date,l.student_id AS studentId,s.name AS studentName,s.class_name AS className,l.reason,l.changed_by AS changedBy,l.changed_at AS changedAt
        FROM sfa_portal_student_leaves l JOIN sfa_students s ON s.id=l.student_id WHERE l.day=? ORDER BY s.class_name COLLATE NOCASE,s.name COLLATE NOCASE`,day).all(),
      bind(db,`SELECT day AS date,student_id AS studentId,student_name AS studentName,action,reason,changed_by AS changedBy,changed_at AS changedAt
        FROM sfa_portal_leave_audit WHERE day=? ORDER BY id DESC LIMIT 100`,day).all()
    ]);
    return {date:day,leaves:leaves.results,audit:audit.results};
  }
  if(method!=="PUT")fail("Method unavailable.",405);
  const {value:day,sunday}=validDay(body.date);
  if(sunday)fail("Sunday is report-only.");
  if(day>dayInPakistan().slice(0,10)&&user.role!=="owner")fail("Only the owner can prepare a future leave date.",403);
  const studentId=requiredText(body.studentId,"Student",160);
  const student=await bind(db,"SELECT id,name,class_name AS className,active FROM sfa_students WHERE id=?",studentId).first();
  if(!student||!student.active)fail("Choose an active student.",404);
  const action=body.action;
  if(!["set","remove"].includes(action))fail("Choose whether to mark or clear the student's leave.");
  const previous=await bind(db,"SELECT reason FROM sfa_portal_student_leaves WHERE day=? AND student_id=?",day,student.id).first();
  if(action==="set"){
    const reason=typeof body.reason==="string"?body.reason.trim().replace(/\s+/g," "):"";
    if(reason.length>200||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(reason))fail("Leave reason must be 200 characters or fewer.");
    await db.batch([
      bind(db,"INSERT INTO sfa_portal_student_leaves(day,student_id,reason,changed_by) VALUES(?,?,?,?) ON CONFLICT(day,student_id) DO UPDATE SET reason=excluded.reason,changed_by=excluded.changed_by,changed_at=CURRENT_TIMESTAMP",day,student.id,reason,user.username||user.name),
      bind(db,"INSERT INTO sfa_portal_leave_audit(day,student_id,student_name,action,reason,changed_by) VALUES(?,?,?,?,?,?)",day,student.id,student.name,previous?"update":"set",reason,user.username||user.name)
    ]);
    return {saved:true,action:previous?"update":"set",date:day,studentId:student.id};
  }
  if(!previous)fail("No owner-assigned leave exists for this student and date.",404);
  await db.batch([
    bind(db,"DELETE FROM sfa_portal_student_leaves WHERE day=? AND student_id=?",day,student.id),
    bind(db,"INSERT INTO sfa_portal_leave_audit(day,student_id,student_name,action,reason,changed_by) VALUES(?,?,?,?,?,?)",day,student.id,student.name,"remove",previous.reason,user.username||user.name)
  ]);
  return {saved:true,action:"remove",date:day,studentId:student.id};
}

async function ownerControls(db, params, body, method) {
  const { value: day, sunday } = validDay(method === "GET" ? params.get("date") : body.date);
  if (method === "GET") {
    const { results } = await bind(db, "SELECT target FROM sfa_day_controls WHERE day=? AND enabled=1", day).all();
    const targets = results.map(row => row.target);
    return { closed: sunday || targets.includes("*"), stoppedAll: targets.includes("all"),
      stoppedTeacherIds: targets.filter(target => target !== "*" && target !== "all") };
  }
  const action = body.action;
  if (!["close","reopen","stop","resume"].includes(action)) fail("Choose a valid attendance control.");
  if (sunday) fail("Sunday is report-only.");
  const closing = action === "close" || action === "reopen";
  let target = closing ? "*" : "all";
  if (!closing && body.teacherId) {
    const teacher = await bind(db, "SELECT id FROM sfa_teachers WHERE id=?", body.teacherId).first();
    if (!teacher) fail("Teacher not found.", 404);
    target = teacher.id;
  }
  const enabled = Number(action === "close" || action === "stop");
  await bind(db, `INSERT INTO sfa_day_controls(day,target,enabled,changed_at) VALUES(?,?,?,?)
    ON CONFLICT(day,target) DO UPDATE SET enabled=excluded.enabled,changed_at=excluded.changed_at
    WHERE excluded.changed_at >= sfa_day_controls.changed_at`, day, target, enabled, new Date().toISOString()).run();
  return { saved: true };
}

async function reports(env, params) {
  const db = env.DB;
  await ensureStudentLeaveSchema(db);
  const from = validDay(params.get("from"), "Start date");
  const to = validDay(params.get("to"), "End date");
  if (to.time < from.time) fail("End date must be on or after the start date.");
  if (to.time-from.time>5*366*86_400_000) fail("Choose a date range of five years or less.");
  const student = params.get("studentId") || "";
  const className = params.get("className") || "";
  const teacher = params.get("teacherId") || "";
  const pageValue=Number(params.get("page")||1),missingPageValue=Number(params.get("missingPage")||1),pageSize=500;
  if(!Number.isSafeInteger(pageValue)||pageValue<1||pageValue>100000||!Number.isSafeInteger(missingPageValue)||missingPageValue<1||missingPageValue>100000)fail("Choose a valid report page.");
  const where=`a.day BETWEEN ? AND ? AND COALESCE(strftime('%w',a.day),'0')<>'0'
      AND (?='' OR json_extract(m.value,'$[0]')=?)
      AND (?='' OR COALESCE(snap.class_name,s.class_name)=? COLLATE NOCASE)
      AND (?='' OR a.teacher_id=?)
      AND NOT EXISTS (SELECT 1 FROM sfa_day_controls c WHERE c.day=a.day AND c.target='*' AND c.enabled=1)`;
  const values=[from.value,to.value,student,student,className,className,teacher,teacher];
  const [count,results,totals] = await Promise.all([bind(db, `
    SELECT COUNT(*) AS total FROM sfa_submissions a CROSS JOIN json_each(a.marks_json) m
    LEFT JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]')
    LEFT JOIN sfa_portal_roster_snapshot snap ON snap.day=a.day AND snap.teacher_id=a.teacher_id AND snap.student_id=json_extract(m.value,'$[0]')
    WHERE ${where}`,...values).first(),bind(db, `
    SELECT a.day AS date, json_extract(m.value,'$[0]') AS studentId,
    COALESCE(snap.student_name,s.name) AS studentName, COALESCE(snap.class_name,s.class_name) AS className,
    a.teacher_id AS teacherId, COALESCE(snap.teacher_name,t.name) AS teacherName,
    json_extract(m.value,'$[1]') AS mark
    FROM sfa_submissions a JOIN sfa_teachers t ON t.id=a.teacher_id CROSS JOIN json_each(a.marks_json) m
    LEFT JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]')
    LEFT JOIN sfa_portal_roster_snapshot snap ON snap.day=a.day AND snap.teacher_id=a.teacher_id
      AND snap.student_id=json_extract(m.value,'$[0]')
    WHERE ${where}
    ORDER BY a.day DESC,teacherName COLLATE NOCASE,className COLLATE NOCASE,studentName COLLATE NOCASE
    LIMIT ? OFFSET ?`,...values,pageSize,(pageValue-1)*pageSize).all(),bind(db,`
    SELECT json_extract(m.value,'$[0]') AS studentId,COALESCE(snap.student_name,s.name,'Former student') AS studentName,
      COALESCE(snap.class_name,s.class_name,'Former class') AS className,COALESCE(snap.teacher_name,t.name,'Former teacher') AS teacherName,
      SUM(CASE WHEN json_extract(m.value,'$[1]')='P' THEN 1 ELSE 0 END) AS present,
      SUM(CASE WHEN json_extract(m.value,'$[1]')='A' THEN 1 ELSE 0 END) AS absent,
      SUM(CASE WHEN json_extract(m.value,'$[1]')='L' THEN 1 ELSE 0 END) AS leaveCount
    FROM sfa_submissions a JOIN sfa_teachers t ON t.id=a.teacher_id CROSS JOIN json_each(a.marks_json) m
    LEFT JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]')
    LEFT JOIN sfa_portal_roster_snapshot snap ON snap.day=a.day AND snap.teacher_id=a.teacher_id AND snap.student_id=json_extract(m.value,'$[0]')
    WHERE ${where} GROUP BY studentId,studentName,className,teacherName ORDER BY className COLLATE NOCASE,studentName COLLATE NOCASE`,...values).all()]);
  const data = {rows:results.results,page:pageValue,pageSize,total:Number(count.total||0),pages:Math.max(1,Math.ceil(Number(count.total||0)/pageSize)),
    totalsByStudent:totals.results};
  if (!student && !className) {
    const current = dayInPakistan();
    const today = current.slice(0,10);
    const cutoff = current.slice(11,16) >= "16:30" ? today
      : new Date(Date.parse(today+"T00:00:00Z") - 86_400_000).toISOString().slice(0,10);
    const start = /^20\d{2}-\d{2}-\d{2}$/.test(env.SFA_START_DATE || "") && env.SFA_START_DATE > from.value
      ? env.SFA_START_DATE : from.value;
    const end = to.value < cutoff ? to.value : cutoff;
    const missing = start <= end && await bind(db, `
      WITH RECURSIVE days(day) AS (
        VALUES(?) UNION ALL SELECT date(day,'+1 day') FROM days WHERE day<?
      )
      SELECT d.day AS date,t.id AS teacherId,t.name AS teacherName,
        (SELECT COUNT(*) FROM sfa_students x WHERE x.teacher_id=t.id AND x.active=1
          AND NOT EXISTS (SELECT 1 FROM sfa_portal_student_leaves l WHERE l.day=d.day AND l.student_id=x.id)) AS studentCount
      FROM days d CROSS JOIN sfa_teachers t
      WHERE strftime('%w',d.day)<>'0' AND t.active=1 AND (?='' OR t.id=?)
        AND EXISTS (SELECT 1 FROM sfa_students enrolled WHERE enrolled.teacher_id=t.id AND enrolled.active=1
          AND NOT EXISTS (SELECT 1 FROM sfa_portal_student_leaves l WHERE l.day=d.day AND l.student_id=enrolled.id))
        AND NOT EXISTS (SELECT 1 FROM sfa_day_controls c WHERE c.day=d.day AND c.target='*' AND c.enabled=1)
        AND NOT EXISTS (SELECT 1 FROM sfa_submissions a WHERE a.day=d.day AND a.teacher_id=t.id)
      GROUP BY d.day,t.id,t.name ORDER BY d.day DESC,t.name COLLATE NOCASE LIMIT ? OFFSET ?`, start, end, teacher, teacher,pageSize,(missingPageValue-1)*pageSize).all();
    const missingTotal=start<=end?await bind(db,`WITH RECURSIVE days(day) AS (
      VALUES(?) UNION ALL SELECT date(day,'+1 day') FROM days WHERE day<?
      ) SELECT COUNT(*) AS total FROM days d CROSS JOIN sfa_teachers t WHERE strftime('%w',d.day)<>'0' AND t.active=1 AND (?='' OR t.id=?)
      AND EXISTS (SELECT 1 FROM sfa_students enrolled WHERE enrolled.teacher_id=t.id AND enrolled.active=1 AND NOT EXISTS
        (SELECT 1 FROM sfa_portal_student_leaves l WHERE l.day=d.day AND l.student_id=enrolled.id))
      AND NOT EXISTS (SELECT 1 FROM sfa_day_controls c WHERE c.day=d.day AND c.target='*' AND c.enabled=1)
      AND NOT EXISTS (SELECT 1 FROM sfa_submissions a WHERE a.day=d.day AND a.teacher_id=t.id)`,start,end,teacher,teacher).first():{total:0};
    data.missing=missing?missing.results:[];data.missingPage=missingPageValue;data.missingPageSize=pageSize;data.missingTotal=Number(missingTotal.total||0);data.missingPages=Math.max(1,Math.ceil(data.missingTotal/pageSize));
  }
  return data;
}

async function ownerStudentAttendanceReport(env,params){
  const db=env.DB;await ensureStudentLeaveSchema(db);
  const studentId=String(params.get("studentId")||""),className=String(params.get("className")||""),teacherId=String(params.get("teacherId")||"");
  if(!studentId||studentId.length>160)fail("Choose a student for the attendance report.");
  const student=await bind(db,"SELECT s.id,s.name,s.class_name AS className,s.teacher_id AS teacherId,t.name AS teacherName FROM sfa_students s LEFT JOIN sfa_teachers t ON t.id=s.teacher_id WHERE s.id=?",studentId).first();
  if(!student)fail("Choose an existing student.",404);
  if(className&&student.className.toLocaleLowerCase()!==className.toLocaleLowerCase())fail("The selected student is not in this class.");
  if(teacherId&&String(student.teacherId||"")!==teacherId)fail("The selected student is not assigned to this teacher.");
  const today=dayInPakistan().slice(0,10),fromValue=String(params.get("from")||""),toValue=String(params.get("to")||"");
  let from,to,defaultRange=false;
  if(!fromValue&&!toValue){to=validDay(today,"End date");from=validDay(new Date(Date.parse(today+"T00:00:00Z")-29*86_400_000).toISOString().slice(0,10),"Start date");defaultRange=true;}
  else{
    if(!fromValue||!toValue)fail("Choose both report dates, or leave both empty to show the latest 30 days.");
    from=validDay(fromValue,"Start date");to=validDay(toValue,"End date");
  }
  if(to.time<from.time)fail("End date must be on or after the start date.");
  if(to.value>today)fail("Attendance reports cannot include future dates.");
  if(to.time-from.time>29*86_400_000)fail("Choose a date range of 30 days or less.");
  const values=[studentId,from.value,to.value];
  const records=await bind(db,`SELECT a.day AS date,COALESCE(snap.class_name,s.class_name) AS className,
      COALESCE(snap.teacher_name,t.name,'Former teacher') AS teacherName,
      MAX(CASE json_extract(mark.value,'$[1]') WHEN 'A' THEN 3 WHEN 'L' THEN 2 WHEN 'P' THEN 1 ELSE 0 END) AS statusCode
    FROM sfa_submissions a JOIN json_each(a.marks_json) mark ON json_extract(mark.value,'$[0]')=?
    LEFT JOIN sfa_students s ON s.id=json_extract(mark.value,'$[0]')
    LEFT JOIN sfa_teachers t ON t.id=a.teacher_id
    LEFT JOIN sfa_portal_roster_snapshot snap ON snap.day=a.day AND snap.teacher_id=a.teacher_id AND snap.student_id=json_extract(mark.value,'$[0]')
    WHERE a.day BETWEEN ? AND ? AND COALESCE(strftime('%w',a.day),'0')<>'0'
      AND NOT EXISTS(SELECT 1 FROM sfa_day_controls closed WHERE closed.day=a.day AND closed.target='*' AND closed.enabled=1)
    GROUP BY a.day,COALESCE(snap.class_name,s.class_name),COALESCE(snap.teacher_name,t.name,'Former teacher')
    ORDER BY a.day DESC LIMIT 1001`,...values).all();
  if(records.results.length>1000)fail("This attendance report has too many rows. Narrow its date range.",413);
  const statusByDate=new Map(records.results.map(row=>[row.date,{date:row.date,className:row.className||student.className,teacherName:row.teacherName||student.teacherName||"—",statusCode:Number(row.statusCode||0)}]));
  const leaves=await bind(db,`SELECT l.day AS date FROM sfa_portal_student_leaves l WHERE l.student_id=? AND l.day BETWEEN ? AND ?
    AND COALESCE(strftime('%w',l.day),'0')<>'0' AND NOT EXISTS(SELECT 1 FROM sfa_day_controls closed WHERE closed.day=l.day AND closed.target='*' AND closed.enabled=1)`,studentId,from.value,to.value).all();
  for(const row of leaves.results)statusByDate.set(row.date,{...(statusByDate.get(row.date)||{date:row.date,className:student.className,teacherName:student.teacherName||"—"}),statusCode:2});
  const rows=[...statusByDate.values()].filter(row=>row.statusCode>0).sort((a,b)=>b.date.localeCompare(a.date)).map(row=>({
    ...row,mark:row.statusCode===3?"A":row.statusCode===2?"L":"P",status:row.statusCode===3?"Absent":row.statusCode===2?"Leave":"Present"
  }));
  const present=rows.filter(row=>row.mark==="P").length,absent=rows.filter(row=>row.mark==="A").length,leave=rows.filter(row=>row.mark==="L").length;
  return {student:{id:student.id,name:student.name,className:student.className,teacherName:student.teacherName||"—"},from:from.value,to:to.value,defaultRange,
    rows,summary:{present,absent,leave,missed:absent+leave}};
}

async function ownerMissingAttendanceForDate(env,params){
  const db=env.DB;await ensureStudentLeaveSchema(db);
  const day=validDay(params.get("date")||"","Attendance date").value,current=dayInPakistan(),today=current.slice(0,10);
  const cutoff=current.slice(11,16)>="16:30"?today:new Date(Date.parse(today+"T00:00:00Z")-86_400_000).toISOString().slice(0,10);
  const start=/^20\d{2}-\d{2}-\d{2}$/.test(env.SFA_START_DATE||"")?env.SFA_START_DATE:"2000-01-01";
  if(day>today)fail("Choose today or a past school date.");
  if(day>cutoff||day<start||new Date(day+"T12:00:00Z").getUTCDay()===0)return {date:day,rows:[],total:0,notYetDue:day>cutoff};
  const closed=await bind(db,"SELECT 1 FROM sfa_day_controls WHERE day=? AND target='*' AND enabled=1 LIMIT 1",day).first();
  if(closed)return {date:day,rows:[],total:0,closed:true};
  const result=await bind(db,`SELECT t.id AS teacherId,t.name AS teacherName,
      (SELECT COUNT(*) FROM sfa_students s WHERE s.teacher_id=t.id AND s.active=1
        AND NOT EXISTS(SELECT 1 FROM sfa_portal_student_leaves l WHERE l.day=? AND l.student_id=s.id)) AS studentCount
    FROM sfa_teachers t WHERE t.active=1
      AND EXISTS(SELECT 1 FROM sfa_students s WHERE s.teacher_id=t.id AND s.active=1
        AND NOT EXISTS(SELECT 1 FROM sfa_portal_student_leaves l WHERE l.day=? AND l.student_id=s.id))
      AND NOT EXISTS(SELECT 1 FROM sfa_submissions a WHERE a.day=? AND a.teacher_id=t.id)
    ORDER BY t.name COLLATE NOCASE LIMIT 1001`,day,day,day).all();
  if(result.results.length>1000)fail("More than 1,000 teachers are missing attendance for this date.",413);
  return {date:day,rows:result.results.map(row=>({...row,studentCount:Number(row.studentCount||0)})),total:result.results.length};
}

async function teacherAttendanceInsights(db, user, params) {
  if (user.role !== "teacher" || !(await portalFeatureAllowed(db,user,"attendance_insights"))) {
    fail("The owner has not enabled attendance insights for this teacher.",403);
  }
  const from=validDay(params.get("from"),"Start date");
  const to=validDay(params.get("to"),"End date");
  if(to.time<from.time)fail("End date must be on or after the start date.");
  if(to.time>Date.parse(dayInPakistan().slice(0,10)+"T00:00:00Z"))fail("End date cannot be in the future.");
  if(to.time-from.time>366*86_400_000)fail("Choose a date range of one year or less.");
  const className=String(params.get("className")||"").trim();
  if(className.length>80)fail("Class filter is too long.");
  const result=await bind(db,`SELECT a.day AS date,
    json_extract(m.value,'$[0]') AS studentId,
    COALESCE(snap.student_name,s.name,'Former student') AS studentName,
    COALESCE(snap.class_name,s.class_name,'Former class') AS className,
    json_extract(m.value,'$[1]') AS mark
    FROM sfa_submissions a CROSS JOIN json_each(a.marks_json) m
    LEFT JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]')
    LEFT JOIN sfa_portal_roster_snapshot snap ON snap.day=a.day AND snap.teacher_id=a.teacher_id
      AND snap.student_id=json_extract(m.value,'$[0]')
    WHERE a.teacher_id=? AND a.day BETWEEN ? AND ?
      AND (?='' OR COALESCE(snap.class_name,s.class_name)=? COLLATE NOCASE)
    ORDER BY a.day DESC,className COLLATE NOCASE,studentName COLLATE NOCASE
    LIMIT 10000`,user.teacherId,from.value,to.value,className,className).all();
  const summarize=rows=>{
    const present=rows.filter(row=>row.mark==="P").length;
    const absent=rows.filter(row=>row.mark==="A").length;
    const leave=rows.filter(row=>row.mark==="L").length;
    const count=present+absent;
    return {present,absent,leave,recorded:rows.length,rate:count?Math.round(present/count*1000)/10:0};
  };
  const grouped=(key,project)=>{
    const buckets=new Map();
    for(const row of result.results){const id=key(row);if(!buckets.has(id))buckets.set(id,[]);buckets.get(id).push(row);}
    return [...buckets].map(([id,rows])=>({...project(id,rows),...summarize(rows)}));
  };
  const summary=summarize(result.results);
  const dates=new Set(result.results.map(row=>row.date));
  const classes=grouped(row=>row.className,id=>({className:id})).sort((a,b)=>String(a.className).localeCompare(String(b.className),undefined,{numeric:true,sensitivity:"base"}));
  const students=grouped(row=>row.studentId,(id,rows)=>({studentId:id,studentName:rows[0].studentName,className:rows[0].className}))
    .sort((a,b)=>a.rate-b.rate||String(a.studentName).localeCompare(String(b.studentName),undefined,{sensitivity:"base"}));
  const days=grouped(row=>row.date,id=>({date:id})).sort((a,b)=>b.date.localeCompare(a.date));
  return {from:from.value,to:to.value,summary:{...summary,daysRecorded:dates.size},classes,students,rows:result.results,
    truncated:result.results.length===10000,basedOnSubmittedOnly:true};
}

async function ownerAttendanceAudit(db, params) {
  await ensureAttendanceAuditSchema(db);
  const from=validDay(params.get("from"),"Start date"),to=validDay(params.get("to"),"End date");
  if(to.time<from.time)fail("End date must be on or after the start date.");
  if(to.time-from.time>5*366*86_400_000)fail("Choose an audit range of five years or less.");
  const teacherId=String(params.get("teacherId")||"").trim();
  if(teacherId.length>160)fail("Teacher filter is too long.");
  const rawOffset=Number(params.get("offset")||0);
  if(!Number.isSafeInteger(rawOffset)||rawOffset<0||rawOffset>1_000_000)fail("Invalid attendance audit page.");
  const query=await bind(db,`SELECT a.id AS auditId,a.day AS date,a.created_at AS changedAt,a.action,a.username AS changedBy,
      a.teacher_id AS teacherId,COALESCE(snap.teacher_name,t.name,'Former teacher') AS teacherName,
      COALESCE(snap.student_id,s.id,'') AS studentId,COALESCE(snap.student_name,s.name,'') AS studentName,
      COALESCE(snap.class_name,s.class_name,'') AS className,
      json_extract(old.value,'$[1]') AS previousMark,json_extract(new.value,'$[1]') AS newMark,
      CASE WHEN a.new_marks_json IS NULL THEN 'Earlier audit entry; student-level details were not recorded' ELSE '' END AS detailNote
    FROM sfa_portal_attendance_audit a
    LEFT JOIN sfa_teachers t ON t.id=a.teacher_id
    LEFT JOIN json_each(a.new_marks_json) new ON 1=1
    LEFT JOIN json_each(a.previous_marks_json) old ON json_extract(old.value,'$[0]')=json_extract(new.value,'$[0]')
    LEFT JOIN sfa_students s ON s.id=json_extract(new.value,'$[0]')
    LEFT JOIN sfa_portal_roster_snapshot snap ON snap.day=a.day AND snap.teacher_id=a.teacher_id AND snap.student_id=json_extract(new.value,'$[0]')
    WHERE a.day BETWEEN ? AND ? AND (?='' OR a.teacher_id=?)
      AND (a.new_marks_json IS NULL OR COALESCE(json_extract(old.value,'$[1]'),'')<>COALESCE(json_extract(new.value,'$[1]'),''))
    ORDER BY a.created_at DESC,a.id DESC,studentName COLLATE NOCASE LIMIT 501 OFFSET ?`,
    from.value,to.value,teacherId,teacherId,rawOffset).all();
  return {from:from.value,to:to.value,rows:query.results.slice(0,500),offset:rawOffset+Math.min(query.results.length,500),hasMore:query.results.length>500};
}

async function ownerActivity(db,day,typeFilter="",actorFilter="",page=1){
  await Promise.all([ensureAttendanceAuditSchema(db),ensureStudentLeaveSchema(db),ensureProfileWorkflowSchema(db),ensurePortalAcademicSchema(db),ensurePortalLearningSchema(db),ensureExamReminderSchema(db),ensureTeacherAttendanceSchema(db)]);
  const [attendance,leaves,marks,statuses,requests,profiles,documents,exams,staff]=await Promise.all([
    bind(db,`SELECT 'attendance-'||a.id AS id,'attendance' AS type,a.created_at AS at,
      CASE WHEN a.username='owner' THEN 'Owner' ELSE COALESCE(actor.name,actor.username,a.username,'System') END AS actor,
      CASE a.action WHEN 'submit' THEN 'Attendance submitted' ELSE 'Attendance corrected' END AS title,
      COALESCE(t.name,'Former teacher') AS teacherName,a.day AS date,a.teacher_id AS teacherRef,
      a.previous_marks_json AS previousJson,a.new_marks_json AS newJson
      FROM sfa_portal_attendance_audit a LEFT JOIN sfa_teachers t ON t.id=a.teacher_id
      LEFT JOIN sfa_portal_users actor ON actor.username=a.username
      WHERE date(a.created_at,'+5 hours')=? ORDER BY a.created_at DESC,a.id DESC`).bind(day).all(),
    bind(db,`SELECT 'leave-'||id AS id,'attendance' AS type,changed_at AS at,CASE WHEN changed_by='owner' THEN 'Owner' ELSE COALESCE((SELECT name FROM sfa_portal_users WHERE username=changed_by LIMIT 1),changed_by,'Owner') END AS actor,
      'Student leave changed' AS title,student_name AS studentName,day AS date,action,reason
      FROM sfa_portal_leave_audit WHERE date(changed_at,'+5 hours')=? ORDER BY changed_at DESC,id DESC`).bind(day).all(),
    bind(db,`SELECT 'test-mark-'||a.id AS id,'test' AS type,a.changed_at AS at,CASE WHEN a.changed_by='owner' THEN 'Owner' ELSE COALESCE(u.name,a.changed_by,'Owner') END AS actor,
      'Test marks changed' AS title,student_name AS studentName,class_name AS className,subject_name AS subjectName,test_date AS date,
      previous_marks AS previousValue,new_marks AS newValue,total_marks AS totalMarks
      FROM sfa_portal_test_audit a LEFT JOIN sfa_portal_users u ON u.username=a.changed_by
      WHERE date(a.changed_at,'+5 hours')=? ORDER BY a.changed_at DESC,a.id DESC`).bind(day).all(),
    bind(db,`SELECT 'test-status-'||a.id AS id,'test' AS type,a.changed_at AS at,CASE WHEN a.changed_by='owner' THEN 'Owner' ELSE COALESCE(u.name,a.changed_by,'Owner') END AS actor,
      'Test absence changed' AS title,student_name AS studentName,class_name AS className,subject_name AS subjectName,test_date AS date,
      previous_status AS previousValue,new_status AS newValue,total_marks AS totalMarks
      FROM sfa_portal_test_status_audit a LEFT JOIN sfa_portal_users u ON u.username=a.changed_by
      WHERE date(a.changed_at,'+5 hours')=? ORDER BY a.changed_at DESC,a.id DESC`).bind(day).all(),
    bind(db,`SELECT id,test_date AS testDate,class_name AS className,subject_name AS subjectName,requester_name AS requester,
      requester_username AS requesterUsername,request_note AS note,old_total AS oldTotal,new_total AS newTotal,
      changes_json AS changesJson,status,reviewed_by AS reviewedBy,reviewed_at AS reviewedAt,review_note AS reviewNote,created_at AS createdAt
      FROM sfa_portal_test_correction_requests WHERE date(created_at,'+5 hours')=? OR date(reviewed_at,'+5 hours')=?
      ORDER BY COALESCE(reviewed_at,created_at) DESC,id DESC`).bind(day,day).all(),
    bind(db,`SELECT 'profile-'||a.id AS id,'profile' AS type,a.changed_at AS at,CASE WHEN a.changed_by='owner' THEN 'Owner' ELSE COALESCE(t.name,u.name,a.changed_by,'Owner') END AS actor,
      'Teacher profile changed' AS title,t.name AS personName,'teacher' AS role,a.action,a.old_json AS oldJson,a.new_json AS newJson
      FROM sfa_portal_profile_audit a JOIN sfa_teachers t ON a.role='teacher' AND t.id=a.profile_id LEFT JOIN sfa_portal_users u ON u.username=a.changed_by
      WHERE a.role='teacher' AND a.action<>'reject' AND date(a.changed_at,'+5 hours')=?
      UNION ALL SELECT 'profile-'||a.id AS id,'profile' AS type,a.changed_at AS at,CASE WHEN a.changed_by='owner' THEN 'Owner' ELSE COALESCE(s.name,u.name,a.changed_by,'Owner') END AS actor,
      'Student profile changed' AS title,s.name AS personName,'student' AS role,a.action,a.old_json AS oldJson,a.new_json AS newJson
      FROM sfa_portal_profile_audit a JOIN sfa_students s ON a.role='student' AND s.id=a.profile_id LEFT JOIN sfa_portal_users u ON u.username=a.changed_by
      WHERE a.role='student' AND a.action<>'reject' AND date(a.changed_at,'+5 hours')=? ORDER BY at DESC`).bind(day,day).all(),
    bind(db,`SELECT 'document-'||a.id AS id,'documents' AS type,a.changed_at AS at,CASE WHEN a.changed_by='owner' THEN 'Owner' ELSE COALESCE(u.name,a.changed_by,'Owner') END AS actor,
      'Student documents · '||action AS title,student_name AS studentName,resource_title AS detail
      FROM sfa_portal_student_document_audit a LEFT JOIN sfa_portal_users u ON u.username=a.changed_by
      WHERE date(a.changed_at,'+5 hours')=? ORDER BY a.changed_at DESC,a.id DESC`).bind(day).all(),
    bind(db,`SELECT 'exam-reminder-'||a.id AS id,'exam' AS type,a.changed_at AS at,CASE WHEN a.changed_by='owner' THEN 'Owner' ELSE COALESCE(u.name,a.changed_by,'Owner') END AS actor,
      'Exam reminder · '||action AS title,student_name AS studentName,exam_name AS detail
      FROM sfa_portal_exam_reminder_audit a LEFT JOIN sfa_portal_users u ON u.username=a.changed_by
      WHERE date(a.changed_at,'+5 hours')=? ORDER BY a.changed_at DESC,a.id DESC`).bind(day).all(),
    bind(db,`SELECT 'staff-attendance-'||a.id AS id,'staff' AS type,a.changed_at AS at,
      CASE WHEN a.changed_by='owner' THEN 'Owner' ELSE COALESCE(u.name,a.changed_by,'System') END AS actor,
      'Teacher '+CASE a.kind WHEN 'absence' THEN 'absence' ELSE 'late arrival' END||' '+a.action AS title,
      a.teacher_name AS personName,a.kind,a.day AS date,a.time,a.note AS detail
      FROM sfa_portal_teacher_attendance_audit a LEFT JOIN sfa_portal_users u ON u.username=a.changed_by
      WHERE date(a.changed_at,'+5 hours')=? ORDER BY a.changed_at DESC,a.id DESC`).bind(day).all()
  ]);
  const rows=[attendance,leaves,marks,statuses,profiles,documents,exams,staff].flatMap(result=>result.results||[]);
  for(const request of requests.results||[]){
    let parsed={changes:[],initialEntries:[]};try{parsed=JSON.parse(request.changesJson)||parsed;}catch{}
    const changes=[...(parsed.changes||[]),...(parsed.initialEntries||[])].map(item=>({studentName:item.studentName||"Student",previousValue:item.oldAbsent?"Absent":item.oldObtained==null?"Not entered":item.oldObtained,
      newValue:item.newAbsent?"Absent":item.obtained??item.newObtained??"Not entered"}));
    const base={type:"test",testDate:request.testDate,className:request.className,subjectName:request.subjectName,requester:request.requester,
      note:request.note,oldTotal:request.oldTotal,newTotal:request.newTotal,changes,reviewNote:request.reviewNote};
    const pakistanDay=value=>{const date=new Date(value+(String(value).endsWith("Z")?"":"Z"));return Number.isNaN(date.getTime())?"":new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(date);};
    if(pakistanDay(request.createdAt)===day)
      rows.push({id:"correction-created-"+request.id,type:"test",at:request.createdAt,actor:request.requester,title:"Test correction requested",...base});
    if(request.reviewedAt&&pakistanDay(request.reviewedAt)===day)
      rows.push({id:"correction-reviewed-"+request.id,type:"test",at:request.reviewedAt,actor:request.reviewedBy==="owner"?"Owner":request.reviewedBy||"Owner",title:"Test correction "+request.status,...base});
  }
  const parseJson=value=>{try{return JSON.parse(value)||{};}catch{return {};}};
  const attendanceNames=new Map();
  if(rows.some(row=>row.type==="attendance")){
    const students=await bind(db,"SELECT id,name FROM sfa_students").all();
    for(const item of students.results||[])attendanceNames.set(item.id,item.name);
  }
  for(const row of rows){
    if(row.type==="attendance"){
      row.detail=(row.teacherName||"Teacher")+" · "+row.date;
      const oldRows=parseJson(row.previousJson),newRows=parseJson(row.newJson),priorRows=Array.isArray(oldRows)?oldRows:[];
      row.changes=Array.isArray(newRows)?newRows.map(item=>{
        const oldStatus=priorRows.find(old=>old[0]===item[0])?.[1];
        const status=value=>value==="P"?"Present":value==="A"?"Absent":value==="L"?"Leave":"Not entered";
        return {studentName:attendanceNames.get(item[0])||"Student",previousValue:status(oldStatus),newValue:status(item[1])};
      }):[];
      delete row.previousJson;delete row.newJson;delete row.teacherRef;
    }
    if(row.type==="profile"){
      row.previousValues=parseJson(row.oldJson);row.newValues=parseJson(row.newJson);
      row.detail=(row.personName||"Profile")+" · "+row.role+" · "+row.action;
      delete row.oldJson;delete row.newJson;
    }
  }
  rows.sort((a,b)=>String(b.at).localeCompare(String(a.at))||String(b.id).localeCompare(String(a.id)));
  const ownerRows=(await bind(db,"SELECT username,name FROM sfa_portal_users WHERE role='owner'").all()).results||[];
  const ownerNames=new Set(["owner",...ownerRows.flatMap(row=>[row.username,row.name])].filter(Boolean).map(value=>String(value).toLocaleLowerCase()));
  const staffRows=rows.filter(row=>!ownerNames.has(String(row.actor||"").toLocaleLowerCase()));
  const actors=[...new Set(staffRows.map(row=>row.actor||"System"))].sort((a,b)=>a.localeCompare(b));
  const types=[...new Set(staffRows.map(row=>row.type))].sort();
  const filtered=staffRows.filter(row=>(!typeFilter||row.type===typeFilter)&&(!actorFilter||row.actor===actorFilter));
  const pageSize=25,offset=(page-1)*pageSize;
  return {date:day,rows:filtered.slice(offset,offset+pageSize),page,pageSize,total:filtered.length,pages:Math.max(1,Math.ceil(filtered.length/pageSize)),actors,types};
}

export async function handlePortalData(request, env, user, body) {
  const url = new URL(request.url);
  const action = url.pathname.split("/").at(-1);
  const method = request.method;
  const db = env.DB;
  try {
    if (!user || !["owner","teacher","helper","student"].includes(user.role)) return json({ error: "Sign in to continue." }, 401);
    if(["teacher","student"].includes(user.role)&&!url.pathname.endsWith("/profile")&&!url.pathname.endsWith("/access")&&!url.pathname.endsWith("/session")&&!url.pathname.endsWith("/logout")){
      await ensureProfileWorkflowSchema(db);
      const id=user.role==="teacher"?user.teacherId:user.studentId,p=await profileValues(db,user.role,id),settings=await profileFieldSettings(db,user.role),missing=profileMissing(user.role,p.className,p.values,settings);
      if(missing.length)return json({error:"Complete your required profile details before opening the dashboard.",profileRequired:true,missing},403);
    }
    if(url.pathname==="/portal/api/teacher-attendance"&&(method==="GET"||method==="PUT"))return json(await teacherAttendanceRecords(db,method,url.searchParams,body,user));
    if(url.pathname==="/portal/api/students/schools"&&method==="GET"){
      if(user.role!=="owner")return json({error:"Only the owner can view student school details."},403);
      await ensureProfileWorkflowSchema(db);
      return json({schools:(await bind(db,"SELECT profile_id AS studentId,json_extract(details_json,'$.currentSchool') AS currentSchool FROM sfa_portal_extended_profiles WHERE role='student'").all()).results||[]});
    }
    if(url.pathname==="/portal/api/owner-activity"&&method==="GET"){
      if(user.role!=="owner")return json({error:"Only the owner can review the activity feed."},403);
      const day=validDay(url.searchParams.get("date")||dayInPakistan().slice(0,10)).value;
      const type=typeof url.searchParams.get("type")==="string"?url.searchParams.get("type").slice(0,40):"";
      const actor=typeof url.searchParams.get("by")==="string"?url.searchParams.get("by").slice(0,100):"";
      const rawPage=Number(url.searchParams.get("page")||1),page=Number.isSafeInteger(rawPage)&&rawPage>0?rawPage:1;
      if(page>10000)return json({error:"Choose a lower activity page."},400);
      return json(await ownerActivity(db,day,type,actor,page));
    }
    if(url.pathname==="/portal/api/finance"&&(method==="GET"||method==="PUT")) return json(await ownerFeeTracker(db,method,url.searchParams,body,user));
    if(url.pathname==="/portal/api/student-fees"&&method==="GET")return json(await studentFeeView(db,user));
    if(url.pathname==="/portal/api/profile"&&(method==="GET"||method==="PUT")) return json(await ownProfile(db,user,method,body));
    if(url.pathname==="/portal/api/managed-profile"&&(method==="GET"||method==="PUT"))return json(await ownerManagedProfile(db,method,url.searchParams,body,user));
    if(url.pathname==="/portal/api/announcements"&&(method==="GET"||method==="PUT")) return json(await portalAnnouncements(db,user,method,body,url.searchParams));
    if(url.pathname==="/portal/api/profiles"&&(method==="GET"||method==="PUT")){
      if(user.role!=="owner")return json({error:"Only the owner can review profile requests and configure profile fields."},403);
      return json(await ownerProfiles(db,method,body,user,url.searchParams));
    }
    if(url.pathname==="/portal/api/exam-reminders"&&(method==="GET"||method==="PUT"))return json(await ownerExamReminders(db,method,url.searchParams,body,user));
    const learning = await handlePortalLearning(request, env, user, body);
    if (learning) return learning;
    const academic = await handlePortalAcademics(request, env, user, body);
    if (academic) return academic;
    if (user.role !== "owner" && action === "attendance" && !(await portalFeatureAllowed(db,user,"attendance"))) {
      return json({error:"The owner has disabled attendance access for your account."},403);
    }
    if (action === "roster" && user.role !== "owner") {
      const canViewStudents=(user.role==="teacher"&&(await portalFeatureAllowed(db,user,"students")||await portalFeatureAllowed(db,user,"student_documents")))||
        (user.role==="helper"&&await portalFeatureAllowed(db,user,"student_documents"));
      const canTakeAttendance=(user.role==="teacher"||user.role==="helper")&&await portalFeatureAllowed(db,user,"attendance");
      if(!canViewStudents&&!canTakeAttendance)return json({error:"The owner has disabled roster access for your account."},403);
    }
    if (action === "roster" && method === "GET") return json(await getRoster(db, user));
    if (action === "attendance-insights" && method === "GET") return json(await teacherAttendanceInsights(db,user,url.searchParams));
    if (action === "attendance-audit" && method === "GET") {
      if(user.role!=="owner")return json({error:"Only the owner can download attendance change history."},403);
      return json(await ownerAttendanceAudit(db,url.searchParams));
    }
    if (url.pathname === "/portal/api/owner/password" && method === "PUT") {
      if (user.role !== "owner") return json({error:"Only the owner can change the owner password."},403);
      await changeOwnerPassword(env,body);
      return json({saved:true,signInAgain:true});
    }
    if (action === "attendance" && method === "GET") {
      const day = validDay(url.searchParams.get("date")).value;
      return json(await readAttendance(db, user, day, url.searchParams.get("teacherId")));
    }
    if (action === "attendance" && method === "POST") return json(await saveAttendance(db, user, body));
    if (user.role !== "owner") return json({ error: "Only the owner can use this page." }, 403);
    if (action === "teachers" && method === "PUT") return json(await teacherRecord(db, body));
    if (action === "teachers" && method === "DELETE") return json(await deleteArchivedTeacher(db,body));
    if (action === "students" && method === "PUT") return json(await studentRecord(db, body));
    if (action === "students" && method === "DELETE") return json(await deleteArchivedStudent(db,body));
    if (action === "helpers" && method === "PUT") return json(await helperRecord(db, body));
    if (action === "staff-credentials" && method === "PUT") return json(await removeStaffCredentials(db, body));
    if (action === "leaves" && (method === "GET" || method === "PUT")) return json(await ownerLeaves(db,url.searchParams,body,method,user));
    if (action === "controls" && (method === "GET" || method === "PUT")) {
      return json(await ownerControls(db, url.searchParams, body, method));
    }
    if(action==="student-attendance-report"&&method==="GET")return json(await ownerStudentAttendanceReport(env,url.searchParams));
    if(action==="missing-attendance"&&method==="GET")return json(await ownerMissingAttendanceForDate(env,url.searchParams));
    if (action === "reports" && method === "GET") return json(await reports(env, url.searchParams));
    return json({ error: "This page could not be found." }, 404);
  } catch (error) {
    if (error instanceof PortalInputError) return json({ error: error.message }, error.status);
    if (error?.expose === true && error?.status >= 400 && error?.status < 500) {
      return json({ error: error.message }, error.status);
    }
    if (error?.message?.includes("UNIQUE constraint failed")) {
      return json({ error: "That name, phone number, or username is already in use." }, 409);
    }
    const detail=String(error?.message||error||"Unknown database error").replace(/[\r\n\t]+/g," ").slice(0,240);
    console.error("SFA portal data operation failed",action,error?.name||"Error",detail);
    return json({error:"The portal could not complete this request. Try again or contact the owner.",...(user.role==="owner"?{diagnostic:detail}:{})},500);
  }
}
