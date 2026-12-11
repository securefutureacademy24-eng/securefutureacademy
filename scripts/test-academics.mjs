import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { changeOwnerPassword, handlePortalAuth } from "../worker/src/portal/portal-auth.mjs";
import { handlePortalAcademics } from "../worker/src/portal/portal-academics.mjs";
import { handlePortalData } from "../worker/src/portal/portal-data.mjs";
import { handlePortalLearning } from "../worker/src/portal/portal-learning.mjs";

const portalHtml=await readFile(new URL("../worker/src/portal/index.html",import.meta.url),"utf8");
const bundledWorker=await readFile(new URL("../worker/dist/index.mjs",import.meta.url),"utf8");
assert.match(bundledWorker,/const \{handlePortalLearning,ensurePortalLearningSchema\} = \(\(\) => \{/,
  "the built Worker exposes the learning-schema initializer to the cross-module Owner activity feed");
assert.match(portalHtml,/sidebar-collapsed\.sidebar-peek \.nav-wrap/,"collapsed desktop navigation expands on hover or keyboard focus");
assert.match(portalHtml,/function classAccessControl\(selected=\["\*"\]\)/,"owner can select multiple classes for a learning-material section");
assert.match(portalHtml,/Drive link cards inherit class access from this category/,"Drive links clearly inherit the selected category access");
assert.match(portalHtml,/\.learning-home-grid,\.learning-category-grid\{display:grid;grid-template-columns:repeat\(auto-fit/ ,"learning categories use a responsive auto-fit card grid");
assert.match(portalHtml,/learning-home-intro/,"learning home explains the library before showing categories");
assert.match(portalHtml,/\.learning-banner\{[^}]*#102b50/ ,"nested learning pages use the academy navy and teal banner");
assert.match(portalHtml,/class:"learning-chapter"/,"chapter categories render as expandable sections");
assert.match(portalHtml,/class:"learning-chapter-link"/,"chapter resources render as clear tappable link rows");
assert.match(portalHtml,/learningCategory|iconForTitle/,"learning categories select a matching icon");
assert.match(portalHtml,/\.learning-category-grid,\.learning-home-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/,"the learning category cards stay two-column on phones");
assert.match(portalHtml,/learning-link-action\{font-size:\.7rem\}/,"resource actions are compact on phone screens");
assert.match(portalHtml,/Old teachers · /,"owner can switch to a dedicated archived-teacher list");
assert.match(portalHtml,/Old students · /,"owner can switch to a dedicated archived-student list");
assert.match(portalHtml,/Boolean\(student\.active\)!==showOld/,"the student list separates archived records from current students");
assert.match(portalHtml,/sidebar-collapsed\.sidebar-peek\{grid-template-columns:16rem minmax\(0,1fr\)\}/,"desktop hover expansion resizes the content grid instead of covering it");
assert.match(portalHtml,/body\.portal-shell #main:focus-visible\{outline:none\}/,"programmatic focus does not draw a page-sized outline around the workspace");
assert.match(portalHtml,/body\.portal-shell\.sidebar-collapsed \.nav button::after\{content:none\}/,"collapsed navigation shows icons without single-letter labels");
assert.match(portalHtml,/body\.portal-shell \.identity \.sidebar-toggle\{background:#fff;color:#153b83/,"desktop sidebar toggle keeps readable contrast against the academy header");
const phoneMedia=portalHtml.match(/@media\(max-width:39rem\)\{([\s\S]*?)\n    \}/)?.[1]||"";
const tabletMedia=portalHtml.match(/@media\(max-width:52rem\)\{([\s\S]*?)\n    \}/)?.[1]||"";
assert.match(phoneMedia,/\.toolbar\{display:grid;grid-template-columns:minmax\(0,1fr\)/,"attendance date and teacher fields stack on narrow phones");
assert.doesNotMatch(tabletMedia,/\.attendance-toolbar\{grid-template-columns:minmax\(0,1fr\)\}/,"attendance date and teacher fields remain in one row on tablets");
assert.match(portalHtml,/body\.portal-shell \.nav-wrap\{[^}]*scrollbar-width:none/,"sidebar scrollbar is visually hidden while its menu remains scrollable");
assert.match(portalHtml,/body\.portal-shell \.nav-wrap::-webkit-scrollbar\{display:none/,"sidebar scrollbar is also hidden in Chromium browsers");
assert.match(portalHtml,/body\.portal-shell \.nav\{[^}]*overflow:visible/,"sidebar links do not create a second nested scroller");
assert.match(portalHtml,/navigation\.addEventListener\("pointerenter"/,"sidebar hover state is synchronized for assistive controls");
assert.match(portalHtml,/event\.key==="Escape"[\s\S]{0,220}sidebarToggle\.focus\(\)/,"mobile sidebar closes accessibly with Escape and restores focus");
assert.match(portalHtml,/@media\(max-width:24rem\)/,"mobile layout includes narrow 320px and smaller screens");
assert.match(portalHtml,/permission-cards-mobile/ ,"role permissions have a dedicated mobile card layout instead of a clipped wide matrix");
assert.match(portalHtml,/identity \.sidebar-toggle\{font-size:0;min-width:2\.45rem;width:2\.45rem;height:2\.45rem;padding:0;display:grid;place-items:center/ ,"mobile navigation uses a text-free centered hamburger icon");
assert.match(portalHtml,/helper\?\["attendance","tests","announcements"\]/,"helpers have a visible test marks navigation entry");
assert.match(portalHtml,/const rows = students\.map\(student => \{/,"attendance roster renders each student's row as a DOM node");
assert.doesNotMatch(portalHtml,/Mark unmarked students on this page present|listPager\(students\.length,page,10,next=>\{pageState\.value/,
  "attendance rosters show the full class list without pagination");
assert.doesNotMatch(portalHtml,/dateInput\.disabled\s*=\s*teacherIsLimitedToToday/,"attendance save cleanup does not reference the removed date-limit variable");
assert.match(portalHtml,/async function renderTeacherAttendanceInsights\(/,"teachers have a date-filtered attendance analysis dashboard");
assert.match(portalHtml,/Array\.isArray\(data\?\.days\)/,"teacher insights tolerate an incomplete dashboard response without calling slice on undefined");
assert.match(portalHtml,/attendance-insights\?/ ,"attendance insights are loaded from the teacher-scoped API");
assert.match(portalHtml,/button\("This week"/ ,"teachers can quickly filter attendance insights to the current week");
assert.match(portalHtml,/button\("This month"/ ,"teachers can quickly filter attendance insights to the current month");
assert.match(portalHtml,/Repeated-absence flags/ ,"teacher insights flag students at the selected repeated-absence threshold");
assert.match(portalHtml,/Download filtered attendance CSV/ ,"teachers can export their currently filtered attendance records");
assert.match(portalHtml,/Download attendance change audit CSV/ ,"the owner can download attendance change history");
assert.match(portalHtml,/button\(teacher\.active\?"Archive":"Restore"/ ,"owner can archive and restore teacher profiles without deleting history");
assert.match(portalHtml,/button\(student\.active\?"Archive":"Restore"/ ,"owner can archive and restore student profiles without deleting history");
const testPhone = "+92" + "300" + "000" + "001";
const studentTestPhone = "+92" + "333" + "111" + "2222";
const guardianTestPhone = "+92" + "333" + "444" + "5555";
assert.match(portalHtml,/const testClassNames=\["Pre 9th","9th","10th","11th","12th"\]/,"test sessions are limited to Pre 9th through 12th");
assert.match(portalHtml,/const subjectEnrollmentClasses=\[\.\.\.testClassNames,"Extra"\]/,"Extra students can still keep individual subject lists");
assert.match(portalHtml,/studentAccounts=.*?students\.map\(student=>/s,"the owner has a separate student-account list covering every class");
assert.match(portalHtml,/aria-label":"Search student accounts"/,"owner can search student accounts by name or username");
assert.match(portalHtml,/aria-label":"Search test-session students"/,"owner can search test enrollment by student or subject");
assert.doesNotMatch(portalHtml,/usernameField\(teacher\?\.username,\s*\{\s*readonly:\s*Boolean\(teacher\?\.username\)/,"teacher usernames are editable after sign-in creation");
assert.match(portalHtml,/Delete credentials/,"owner can clearly delete staff and student credentials without deleting profile history");
assert.match(portalHtml,/async function renderProfile\(\)/,"teachers and students have a profile completion page");
assert.match(portalHtml,/Profile requests waiting for review/,"owner dashboard includes a profile review queue");
assert.match(portalHtml,/async function renderAnnouncements\(/,"portal has a staff and student announcement screen");
assert.match(portalHtml,/nav-unread-count/,"student and owner navigation has a visible unread conversation badge");
assert.match(portalHtml,/make\("h2",\{\},"Message a student"\)/,"owner can start a new student conversation from the inbox");
assert.match(portalHtml,/Choose a student/ ,"owner can choose a student who has not messaged first");
assert.match(portalHtml,/Show students anonymized class result statistics/,"owner can control anonymized class statistics on student results");
assert.match(portalHtml,/setInterval\(\(\)=>\{if\(document\.visibilityState==="visible"\)void refreshUnreadCount\(\);\},20000\)/,"unread message counts refresh periodically while the portal is visible");
assert.doesNotMatch(portalHtml,/type:"file",name:"file"/,"owner-student chat has no file attachment input");
assert.match(portalHtml,/setInterval\(\(\)=>\{[\s\S]*?renderThread\(container,studentId,isOwnerView,studentName,page\)/,"open chat threads refresh message and seen state periodically");
assert.match(portalHtml,/id="academy-loader" class="academy-loader"/,"portal starts with the fullscreen branded logo loader");
assert.match(portalHtml,/2000-\(performance\.now\(\)-loadingStartedAt\)/,"portal loader stays visible for at least two seconds");
assert.match(portalHtml,/const absent=locked\?make\("span"[\s\S]{0,200}tickbox\("Absent"/,"teachers who cannot change an absence see a status label without a disabled checkbox");
assert.match(portalHtml,/Required when you request a change to submitted marks or absence/,"teacher correction reasons are clearly required");
assert.match(portalHtml,/still need valid marks or an absent status/,"test form checks for incomplete student entries before submission");
assert.match(portalHtml,/My correction requests/ ,"teachers can review their own correction outcomes");
assert.match(portalHtml,/async function renderOwnerActivity\(/,"owner has a consolidated recent activity view");
assert.match(portalHtml,/Database backup and restore/ ,"owner controls include a D1 recovery walkthrough");
assert.match(portalHtml,/activity:"reports"/ ,"owner activity has a dedicated navigation entry");

class BoundStatement {
  constructor(db, sql, values = []) { this.db=db; this.sql=sql; this.values=values; }
  bind(...values) { return new BoundStatement(this.db,this.sql,values); }
  first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  all() { return {results:this.db.prepare(this.sql).all(...this.values)}; }
  run() { const result=this.db.prepare(this.sql).run(...this.values); return {meta:{changes:Number(result.changes)}}; }
}
class LocalD1 {
  constructor() { this.sqlite=new DatabaseSync(":memory:"); this.rejectExec=false; }
  prepare(sql) { return new BoundStatement(this.sqlite,sql); }
  exec(sql) {
    if(this.rejectExec) throw new Error("D1 exec is unavailable in this test");
    assert.ok(sql.trimEnd().endsWith(";"),"D1 exec statements must end with a semicolon");
    this.sqlite.exec(sql);
  }
  batch(statements) {
    this.sqlite.exec("BEGIN");
    try { const result=statements.map(statement=>statement.run()); this.sqlite.exec("COMMIT"); return result; }
    catch(error) { this.sqlite.exec("ROLLBACK"); throw error; }
  }
}

const db=new LocalD1();
db.exec(`CREATE TABLE sfa_portal_sessions(token_hash TEXT PRIMARY KEY,username TEXT NOT NULL,auth_stamp TEXT NOT NULL,expires_at INTEGER NOT NULL);
  CREATE TABLE sfa_portal_attempts(bucket_key TEXT PRIMARY KEY,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL);`);
db.exec(`CREATE TABLE sfa_teachers(id TEXT PRIMARY KEY,name TEXT,phone TEXT,active INTEGER);
  CREATE TABLE sfa_students(id TEXT PRIMARY KEY,name TEXT,class_name TEXT,teacher_id TEXT,active INTEGER);
  CREATE TABLE sfa_portal_users(username TEXT PRIMARY KEY,name TEXT,role TEXT,teacher_id TEXT,salt TEXT,password_hash TEXT,active INTEGER);
  CREATE TABLE sfa_submissions(day TEXT NOT NULL,teacher_id TEXT NOT NULL,marks_json TEXT NOT NULL,submitted_by_helper INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,teacher_id));
  CREATE TABLE sfa_day_controls(day TEXT NOT NULL,target TEXT NOT NULL,enabled INTEGER NOT NULL,changed_at TEXT,PRIMARY KEY(day,target));
  CREATE TABLE sfa_portal_roster_snapshot(day TEXT NOT NULL,teacher_id TEXT NOT NULL,student_id TEXT NOT NULL,student_name TEXT NOT NULL,class_name TEXT NOT NULL,teacher_name TEXT NOT NULL,PRIMARY KEY(day,teacher_id,student_id));
  CREATE TABLE sfa_portal_attendance_audit(id INTEGER PRIMARY KEY,day TEXT NOT NULL,teacher_id TEXT NOT NULL,username TEXT NOT NULL,action TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE sfa_outbound(message_key TEXT PRIMARY KEY,status TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE sfa_guardians(student_id TEXT PRIMARY KEY,phone TEXT NOT NULL,approved_phone TEXT);
  CREATE TABLE sfa_portal_student_profiles(student_id TEXT PRIMARY KEY,student_phone TEXT,guardian_name TEXT);`);
db.exec(`CREATE TABLE sfa_portal_finance_entries(
  id TEXT PRIMARY KEY,entry_date TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('fee_charge','fee_payment','expense')),
  student_id TEXT REFERENCES sfa_students(id),category TEXT NOT NULL DEFAULT '',description TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0),reference TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),created_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,void_reason TEXT NOT NULL DEFAULT '',voided_by TEXT,voided_at TEXT
);
CREATE TABLE sfa_portal_finance_audit(id INTEGER PRIMARY KEY,entry_id TEXT NOT NULL,action TEXT NOT NULL,old_json TEXT NOT NULL,new_json TEXT NOT NULL,changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
db.prepare("INSERT INTO sfa_teachers VALUES(?,?,?,1),(?,?,?,1)").bind("t1","Teacher One",testPhone,"t2","Teacher Two","+92"+"300"+"000"+"002").run();
db.prepare("INSERT INTO sfa_students VALUES('s1','Student One','9th','t1',1),('s2','Student Two','9th','t2',1),('s3','Student Other Subject','9th','t1',1),('s4','Student Lower Class','8','t1',1),('s5','Extra Student','Extra','t2',1)").run();
const env={DB:db,SFA_OWNER_PASSWORD:"original-owner-password",SFA_OWNER_RECOVERY_CODE:"test-only-recovery-code-with-more-than-24-characters"};
db.rejectExec=true;
const ownerLogin=await handlePortalAuth(new Request("https://portal.test/portal/api/login",{
  method:"POST",headers:{origin:"https://portal.test","content-type":"application/json"},body:JSON.stringify({username:"owner",password:"original-owner-password"})
}),env,async()=>new Response("{}"));
assert.equal(ownerLogin.status,200,"owner can sign in before changing the initial password");
const ownerCookie=ownerLogin.headers.get("Set-Cookie").split(";")[0];
const ownerSession=await handlePortalAuth(new Request("https://portal.test/portal/api/session",{headers:{cookie:ownerCookie}}),env,async()=>new Response("{}"));
assert.equal((await ownerSession.json()).user.role,"owner","owner session can be read after the credential table is created");
db.prepare("INSERT INTO sfa_portal_attempts(bucket_key,expires_at,attempts) VALUES(?,?,?)").bind("expired-test",0,12).run();
const failedLogin=await handlePortalAuth(new Request("https://portal.test/portal/api/login",{
  method:"POST",headers:{origin:"https://portal.test","content-type":"application/json"},body:JSON.stringify({username:"owner",password:"incorrect-password"})
}),env,async()=>new Response("{}"));
assert.equal(failedLogin.status,401,"invalid owner credentials are still rejected");
const crossOriginLogin=await handlePortalAuth(new Request("https://portal.test/portal/api/login",{
  method:"POST",headers:{origin:"https://attacker.example","content-type":"application/json"},body:JSON.stringify({username:"owner",password:"original-owner-password"})
}),env,async()=>new Response("{}"));
assert.equal(crossOriginLogin.status,403,"cross-origin login attempts are rejected before credentials are processed");
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sfa_portal_attempts WHERE bucket_key='expired-test'").first().count,0,"expired login rate-limit rows are pruned even during failed-login traffic");
const unavailableDb={...env,DB:{prepare(sql){assert.equal(sql,"SELECT 1 AS portal_db_health");return {async first(){throw new Error("database unavailable")}};}}};
await assert.rejects(()=>handlePortalAuth(new Request("https://portal.test/portal/api/session"),unavailableDb,async()=>new Response("{}")),/database unavailable/,
  "anonymous session health checks must query D1 instead of only checking that a binding exists");
const call=async(path,method="GET",user={role:"owner",username:"owner"},body={})=>{
  const request=new Request("https://portal.test/portal/api/"+path,{method});
  const result=await handlePortalAcademics(request,env,user,body);
  assert.ok(result instanceof Response,"expected API response");
  return {status:result.status,data:await result.json()};
};
const dataCall=async(path,method,body)=>{
  const response=await handlePortalData(new Request("https://portal.test/portal/api/"+path,{method}),env,{role:"owner",username:"owner"},body);
  return {status:response.status,data:await response.json()};
};
const profileCall=async(path,method,user,body={})=>{
  const response=await handlePortalData(new Request("https://portal.test/portal/api/"+path,{method}),env,user,body);
  return {status:response.status,data:await response.json()};
};
db.sqlite.prepare("INSERT INTO sfa_portal_users(username,name,role,teacher_id,salt,password_hash,active) VALUES(?,?,?,?,?,?,1)")
  .run("teacher.old","Teacher One","teacher","t1","salt","preserved-hash");
db.sqlite.prepare("INSERT INTO sfa_portal_sessions(token_hash,username,auth_stamp,expires_at) VALUES(?,?,?,?)")
  .run("session-teacher","teacher.old","preserved-hash",Date.now()+60000);
const teacherRename=await dataCall("teachers","PUT",{id:"t1",name:"Teacher One Renamed",phone:testPhone,username:"teacher.new",previousUsername:"teacher.old",active:true});
assert.equal(teacherRename.status,200,"owner can change an existing teacher username");
assert.equal(db.sqlite.prepare("SELECT username FROM sfa_portal_users WHERE teacher_id='t1' AND role='teacher'").get().username,"teacher.new");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_sessions WHERE username='teacher.old'").get().count,0,"renaming a staff login revokes existing sessions");
assert.equal(db.sqlite.prepare("SELECT password_hash FROM sfa_portal_users WHERE username='teacher.new'").get().password_hash,"preserved-hash","username edits preserve the password unless reset explicitly");
db.sqlite.prepare("INSERT INTO sfa_portal_users(username,name,role,teacher_id,salt,password_hash,active) VALUES(?,?,?,?,?,?,1)")
  .run("teacher.used","Teacher Two","teacher","t2","salt","hash");
const usernameConflict=await dataCall("teachers","PUT",{id:"t1",name:"Teacher One Renamed",phone:testPhone,username:"teacher.used",previousUsername:"teacher.new",active:true});
assert.equal(usernameConflict.status,400,"username edits reject a username assigned to another teacher");
db.sqlite.prepare("INSERT INTO sfa_portal_sessions(token_hash,username,auth_stamp,expires_at) VALUES(?,?,?,?)")
  .run("session-teacher-new","teacher.new","preserved-hash",Date.now()+60000);
const removeTeacherLogin=await dataCall("staff-credentials","PUT",{role:"teacher",teacherId:"t1"});
assert.equal(removeTeacherLogin.status,200,"owner can remove a teacher sign-in separately from the teacher record");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_teachers WHERE id='t1'").get().count,1,"removing a teacher sign-in keeps the teacher record");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_users WHERE teacher_id='t1'").get().count,0);
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_sessions WHERE username='teacher.new'").get().count,0,"removing a teacher sign-in revokes sessions");
db.sqlite.prepare("INSERT INTO sfa_portal_users(username,name,role,teacher_id,salt,password_hash,active) VALUES(?,?,?,?,?,?,1)")
  .run("helper.old","Helper One","helper",null,"salt","helper-hash");
const helperRename=await dataCall("helpers","PUT",{name:"Helper One",username:"helper.new",previousUsername:"helper.old",active:true});
assert.equal(helperRename.status,200,"owner can change a helper username");
assert.equal(db.sqlite.prepare("SELECT password_hash FROM sfa_portal_users WHERE username='helper.new'").get().password_hash,"helper-hash");
const removeHelperLogin=await dataCall("staff-credentials","PUT",{role:"helper",username:"helper.new"});
assert.equal(removeHelperLogin.status,200,"owner can remove helper sign-ins");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_users WHERE username='helper.new'").get().count,0);
db.prepare("CREATE TABLE sfa_portal_student_users(username TEXT PRIMARY KEY,student_id TEXT NOT NULL UNIQUE REFERENCES sfa_students(id) ON DELETE CASCADE,salt TEXT NOT NULL,password_hash TEXT NOT NULL,active INTEGER NOT NULL CHECK(active IN (0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
db.prepare("INSERT INTO sfa_portal_student_users(username,student_id,salt,password_hash,active) VALUES(?,?,?,?,1)")
  .bind("student.archive","s5","student-salt","student-hash").run();
db.prepare("INSERT INTO sfa_portal_sessions(token_hash,username,auth_stamp,expires_at) VALUES(?,?,?,?)")
  .bind("session-student-archive","student.archive","student-hash",Date.now()+60000).run();
const archivedStudent=await dataCall("students","PUT",{id:"s5",name:"Extra Student",class_name:"Extra",teacher_id:"t2",active:false});
assert.equal(archivedStudent.status,200,"owner can archive a student profile while retaining its record");
assert.equal(db.sqlite.prepare("SELECT active FROM sfa_students WHERE id='s5'").get().active,0);
assert.equal(db.sqlite.prepare("SELECT active FROM sfa_portal_student_users WHERE username='student.archive'").get().active,0,"archiving disables student sign-in");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_sessions WHERE username='student.archive'").get().count,0,"archiving revokes active student sessions");
const restoredStudent=await dataCall("students","PUT",{id:"s5",name:"Extra Student",class_name:"Extra",teacher_id:"t2",active:true});
assert.equal(restoredStudent.status,200,"owner can restore an archived student profile");
assert.equal(db.sqlite.prepare("SELECT active FROM sfa_portal_student_users WHERE username='student.archive'").get().active,0,"restoring a profile does not silently re-enable its student login");
db.prepare("INSERT INTO sfa_portal_sessions(token_hash,username,auth_stamp,expires_at) VALUES(?,?,?,?)")
  .bind("session-teacher-archive","teacher.used","hash",Date.now()+60000).run();
const blockedTeacherArchive=await dataCall("teachers","PUT",{id:"t2",name:"Teacher Two",phone:"+92"+"300"+"000"+"002",active:false});
assert.equal(blockedTeacherArchive.status,400,"the server prevents archiving a teacher while active students remain assigned");
await dataCall("students","PUT",{id:"s2",name:"Student Two",class_name:"9th",teacher_id:"t2",active:false});
await dataCall("students","PUT",{id:"s5",name:"Extra Student",class_name:"Extra",teacher_id:"t2",active:false});
const archivedTeacher=await dataCall("teachers","PUT",{id:"t2",name:"Teacher Two",phone:"+92"+"300"+"000"+"002",active:false});
assert.equal(archivedTeacher.status,200,"owner can archive a teacher profile while retaining its record");
assert.equal(db.sqlite.prepare("SELECT active FROM sfa_teachers WHERE id='t2'").get().active,0);
assert.equal(db.sqlite.prepare("SELECT active FROM sfa_portal_users WHERE username='teacher.used'").get().active,0,"archiving disables teacher sign-in");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_sessions WHERE username='teacher.used'").get().count,0,"archiving revokes active teacher sessions");
assert.equal((await dataCall("teachers","PUT",{id:"t2",name:"Teacher Two",phone:"+92"+"300"+"000"+"002",active:true})).status,200,"owner can restore an archived teacher profile");
await dataCall("students","PUT",{id:"s2",name:"Student Two",class_name:"9th",teacher_id:"t2",active:true});
await dataCall("students","PUT",{id:"s5",name:"Extra Student",class_name:"Extra",teacher_id:"t2",active:true});
const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);
const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(yesterday);
const shiftDay=(value,offset)=>new Date(Date.parse(value+"T00:00:00Z")+offset*86_400_000).toISOString().slice(0,10);
const pakistanToday=new Date(Date.now()+18_000_000).toISOString().slice(0,10);
const teachingDay=(offset)=>{let value=shiftDay(pakistanToday,offset);while(new Date(value+"T00:00:00Z").getUTCDay()===0)value=shiftDay(value,offset<0?-1:1);return value;};
const attendanceCall=async(method,day,user,body={})=>{
  const url=new URL("https://portal.test/portal/api/attendance");
  if(method==="GET"){url.searchParams.set("date",day);url.searchParams.set("teacherId",user.teacherId||"t1");}
  const response=await handlePortalData(new Request(url,{method}),env,user,{date:day,teacherId:user.teacherId||"t1",...body});
  return {status:response.status,data:await response.json()};
};
const teacher={role:"teacher",username:"teacher.one",teacherId:"t1"};
const attendanceMarks=[["s1","P"],["s3","A"],["s4","P"]];
const attendanceYesterday=teachingDay(-1),attendanceFuture=teachingDay(1);
db.prepare("INSERT INTO sfa_submissions(day,teacher_id,marks_json,submitted_by_helper) VALUES(?,?,?,0)")
  .bind(attendanceYesterday,"t1",JSON.stringify([["s1","P"]])).run();
db.prepare("INSERT INTO sfa_submissions(day,teacher_id,marks_json,submitted_by_helper) VALUES(?,?,?,0)")
  .bind(attendanceYesterday,"t2",JSON.stringify([["s2","A"]])).run();
const insightsUrl=new URL("https://portal.test/portal/api/attendance-insights");
insightsUrl.searchParams.set("from",attendanceYesterday);insightsUrl.searchParams.set("to",attendanceYesterday);insightsUrl.searchParams.set("teacherId","t2");
const teacherInsightsResponse=await handlePortalData(new Request(insightsUrl),env,teacher,{});
const teacherInsights=await teacherInsightsResponse.json();
assert.equal(teacherInsightsResponse.status,200,"teacher attendance insights are available for an allowed date range");
assert.deepEqual(teacherInsights.rows.map(row=>row.studentId),["s1"],"teacher insights remain scoped to the signed-in teacher even if a different teacherId is requested");
assert.equal(teacherInsights.summary.rate,100,"teacher insights calculate the recorded attendance rate");
assert.equal((await call("owner","PUT",undefined,{action:"tab",role:"teacher",tabId:"attendance_insights",enabled:false})).status,200,"owner can disable teacher attendance insights");
const disabledInsights=await handlePortalData(new Request(insightsUrl),env,teacher,{});
assert.equal(disabledInsights.status,403,"disabled teacher insights are blocked at the API");
assert.equal((await call("owner","PUT",undefined,{action:"tab",role:"teacher",tabId:"attendance_insights",enabled:true})).status,200,"owner can re-enable teacher attendance insights");
const teacherPastAttendance=await attendanceCall("GET",attendanceYesterday,teacher);
assert.equal(teacherPastAttendance.status,200,"teachers can review their assigned students' previous attendance even when past-date editing is disabled");
assert.deepEqual(teacherPastAttendance.data.marks,[["s1","P"]],"past attendance remains scoped to the teacher's assigned class");
assert.equal((await attendanceCall("POST",attendanceYesterday,teacher,{marks:[["s1","A"]]})).status,403,"teachers cannot correct a previous day's attendance");
assert.equal((await attendanceCall("GET",attendanceFuture,teacher)).status,403,"teachers cannot view a future attendance date");
assert.equal((await attendanceCall("POST",attendanceFuture,teacher,{marks:attendanceMarks})).status,403,"teachers cannot submit attendance for a future date");
assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"teacher_previous_attendance",enabled:true})).status,200,"owner can allow teacher attendance for previous dates");
assert.equal((await attendanceCall("GET",attendanceYesterday,teacher)).status,200,"past attendance review is independent of the owner-controlled correction permission");
assert.equal((await attendanceCall("POST",attendanceYesterday,teacher,{marks:[["s1","A"]]})).status,200,"teacher can correct a prior day when the owner enables it");
assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"teacher_previous_attendance",enabled:false})).status,200,"owner can turn prior-date attendance back off");
assert.equal((await attendanceCall("GET",attendanceYesterday,teacher)).status,200,"turning off past-date changes does not block historical attendance review");
assert.equal((await attendanceCall("POST",attendanceYesterday,teacher,{marks:[ ["s1","A"] ]})).status,403,"turning off past-date changes still blocks historical attendance submissions and corrections");
assert.equal((await call("owner","PUT",undefined,{action:"teacherRule",teacherId:"t1",key:"teacher_previous_attendance",enabled:true})).status,200,"owner can grant previous-date attendance corrections to one teacher");
assert.equal((await attendanceCall("POST",attendanceYesterday,teacher,{marks:[["s1","A"]]})).status,200,"individual teacher permission overrides the disabled global default");
assert.equal((await call("owner","PUT",undefined,{action:"teacherRule",teacherId:"t1",key:"teacher_previous_attendance",enabled:false})).status,200,"owner can revoke previous-date attendance corrections for one teacher");
assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"teacher_previous_attendance",enabled:true})).status,200);
assert.equal((await attendanceCall("POST",attendanceYesterday,teacher,{marks:[["s1","P"]]})).status,403,"individual revocation blocks historical edits even when the global default is enabled");
assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"teacher_previous_attendance",enabled:false})).status,200);
const ownerHistoricalAttendance=await attendanceCall("GET",attendanceYesterday,{role:"owner",username:"owner",teacherId:"t1"});
assert.equal(ownerHistoricalAttendance.status,200,"owner can view an earlier attendance record");
assert.equal(ownerHistoricalAttendance.data.submitted,true);
const ownerHistoricalCorrection=await attendanceCall("POST",attendanceYesterday,{role:"owner",username:"owner",teacherId:"t1"},{marks:[["s1","P"]]});
assert.equal(ownerHistoricalCorrection.status,200,"owner can correct a previous day's attendance");
const helperDate=teachingDay(-2);
db.prepare("INSERT INTO sfa_submissions(day,teacher_id,marks_json,submitted_by_helper) VALUES(?,?,?,0)").bind(helperDate,"t2",JSON.stringify([["s2","A"]])).run();
const helperCrossTeacherCorrection=await attendanceCall("POST",helperDate,{role:"helper",username:"helper.test",teacherId:"t2"},{marks:[["s2","P"]]});
assert.equal(helperCrossTeacherCorrection.status,200,"helper can correct another teacher's past attendance list");
assert.deepEqual((await attendanceCall("GET",helperDate,{role:"helper",username:"helper.test",teacherId:"t2"})).data.marks,[["s2","P"]],"helper correction is visible on the affected teacher's attendance list");
assert.equal(ownerHistoricalCorrection.data.corrected,true);
assert.equal(db.prepare("SELECT username || ':' || action AS event FROM sfa_portal_attendance_audit WHERE day=? AND teacher_id=? ORDER BY id DESC LIMIT 1").bind(attendanceYesterday,"t1").first().event,"owner:correct","owner attendance corrections record the actor, date, teacher and action");
const auditUrl=new URL("https://portal.test/portal/api/attendance-audit");auditUrl.searchParams.set("from",attendanceYesterday);auditUrl.searchParams.set("to",attendanceYesterday);
const ownerAttendanceAudit=await handlePortalData(new Request(auditUrl),env,{role:"owner",username:"owner"},{});
const ownerAttendanceAuditData=await ownerAttendanceAudit.json();
assert.equal(ownerAttendanceAudit.status,200,"owner can read the attendance change export endpoint");
assert.ok(ownerAttendanceAuditData.rows.some(row=>row.action==="correct"&&row.changedBy==="owner"&&row.studentId==="s1"&&row.previousMark==="A"&&row.newMark==="P"),"attendance audit exports affected student, old and new status, date and actor");
const teacherAttendanceAudit=await handlePortalData(new Request(auditUrl),env,teacher,{});
assert.equal(teacherAttendanceAudit.status,403,"teachers cannot read the owner attendance change audit");
auditUrl.searchParams.set("teacherId","t1' OR 1=1 --");
const injectedAttendanceAudit=await handlePortalData(new Request(auditUrl),env,{role:"owner",username:"owner"},{});
assert.equal((await injectedAttendanceAudit.json()).rows.length,0,"SQL-shaped audit filters stay bound as plain text");
if(new Date(pakistanToday+"T00:00:00Z").getUTCDay()!==0){
  const todaySubmission=await attendanceCall("POST",pakistanToday,teacher,{marks:attendanceMarks});
  assert.equal(todaySubmission.status,200,todaySubmission.data.error||"teacher can submit today's complete attendance list");
  assert.equal(todaySubmission.data.corrected,false);
  const todayCorrection=await attendanceCall("POST",pakistanToday,teacher,{marks:[["s1","A"],["s3","P"],["s4","A"]]});
  assert.equal(todayCorrection.status,200,"teacher can correct today's attendance and resubmit");
  assert.equal(todayCorrection.data.corrected,true);
  assert.deepEqual(db.prepare("SELECT username || ':' || action AS event FROM sfa_portal_attendance_audit WHERE day=? AND teacher_id=? ORDER BY id").bind(pakistanToday,"t1").all().results.map(row=>row.event),["teacher.one:submit","teacher.one:correct"],"teacher attendance submissions and corrections retain who changed the list");
  const todayRead=await attendanceCall("GET",pakistanToday,teacher);
  assert.deepEqual(todayRead.data.marks,[["s1","A"],["s3","P"],["s4","A"]],"today's correction is returned to the teacher");
  assert.equal((await dataCall("leaves","PUT",{action:"set",date:pakistanToday,studentId:"s3",reason:"Appointment"})).status,200,"owner can assign leave to one student for a school date");
  const leaveAttendance=await attendanceCall("GET",pakistanToday,teacher);
  assert.equal(leaveAttendance.data.marks.find(([id])=>id==="s3")[1],"L","attendance screen data shows owner-assigned leave");
  assert.equal(leaveAttendance.data.leaves[0].reason,"Appointment","teacher receives the owner leave note");
  assert.equal((await attendanceCall("POST",pakistanToday,teacher,{marks:[["s1","A"],["s3","P"],["s4","A"]]})).status,403,"teacher cannot overwrite leave with present or absent");
  assert.equal((await attendanceCall("POST",pakistanToday,teacher,{marks:[["s1","A"],["s3","L"],["s4","A"]]})).status,200,"attendance submission preserves the owner-only leave status");
  const teacherLeaveAttempt=await handlePortalData(new Request("https://portal.test/portal/api/leaves?date="+pakistanToday),env,teacher,{});
  assert.equal(teacherLeaveAttempt.status,403,"teachers cannot manage the owner leave list");
  assert.equal((await dataCall("leaves","PUT",{action:"remove",date:pakistanToday,studentId:"s3"})).status,200,"owner can clear a student leave");
  const clearedLeave=await attendanceCall("GET",pakistanToday,teacher);
  assert.ok(!clearedLeave.data.marks.some(([id,mark])=>id==="s3"&&mark==="L"),"clearing leave lets the teacher mark the student again");
}else{
  assert.equal((await attendanceCall("POST",pakistanToday,teacher,{marks:attendanceMarks})).status,400,"Sunday remains report-only");
}

const seededSubjects=(await call("owner")).data.subjects;
const requestedSubjects=["English","Urdu","Islamiat Lazmi","Tarjama tul Quran","Physics","Chemistry","Computer","Biology","Mathematics","Poultry","Health and Physical Sciences","Pak Studies","Islamiat Elective","Education","General Science","Banking","Geography","Business Statistics","ICS Statistics","Accounting","Economics","Business Math","Commerce"];
assert.ok(requestedSubjects.every(name=>seededSubjects.some(subject=>subject.name===name)),"owner catalog is automatically seeded with the requested subject names");
let result=await call("owner","PUT",undefined,{action:"subject",name:"Statistics"});
assert.equal(result.status,200);
const subject=(await call("owner")).data.subjects.find(item=>item.name==="Statistics");
for(const studentId of ["s1","s2"]) assert.equal((await call("owner","PUT",undefined,{action:"studentSubjects",studentId,subjectIds:[subject.id]})).status,200);
await call("owner","PUT",undefined,{action:"studentSubjects",studentId:"s3",subjectIds:[]});
assert.equal((await call("owner","PUT",undefined,{action:"studentSubjects",studentId:"s4",subjectIds:[subject.id]})).status,400,"the API prevents non-test-session students from receiving test subjects");
assert.equal((await call("owner","PUT",undefined,{action:"studentSubjects",studentId:"s5",subjectIds:[subject.id]})).status,200,"Extra students can retain individual subject lists");
assert.equal((await call("tests?date="+date+"&className=Extra&subjectId="+subject.id)).status,400,"Extra students are excluded from test-mark entry");
assert.equal((await call("tests","PUT",undefined,{date,className:"Extra",subjectId:subject.id,totalMarks:50,marks:[]})).status,400,"the server blocks test records for Extra students");
assert.equal((await call("tests/report?from="+date+"&to="+date+"&className=Extra")).status,400,"Extra class test reports are excluded by the server");
for(const teacherId of ["t1","t2"]) await call("owner","PUT",undefined,{action:"testPermission",teacherId,enabled:true});

let roleAccess=await call("access","GET",teacher);
assert.deepEqual(roleAccess.data.features,{attendance:true,attendance_insights:true,tests:true,results:true,learning:true,profile:true,announcements:true},"teacher access includes owner-published learning materials by default");
const helper={role:"helper",username:"helper.test"};
const helperAccess=await call("access","GET",helper);
assert.deepEqual(helperAccess.data.features,{attendance:true,tests:true,announcements:true},"helpers can work with any teacher's attendance and test marks unless the owner disables either role permission");
const teacherRoster=await handlePortalData(new Request("https://portal.test/portal/api/roster"),env,teacher,{});
const teacherRosterData=await teacherRoster.json();
assert.equal(teacherRosterData.students.length,3,"attendance roster remains limited to the signed-in teacher's assigned students");
assert.equal(teacherRosterData.teachers.length,1,"teacher roster does not disclose the academy-wide staff directory");
assert.equal((await call("owner","PUT",undefined,{action:"tab",role:"teacher",tabId:"students",enabled:true})).status,400,"owner cannot expose the student directory to teacher roles");
assert.equal((await profileCall("profile","GET",{role:"teacher",username:"teacher.one",teacherId:"t1"})).status,200,"teacher can load only their own profile form");
const teacherProfileSubmit=await profileCall("profile","PUT",{role:"teacher",username:"teacher.one",teacherId:"t1"},{values:{phone:"+92"+"312"+"555"+"1212"}});
assert.equal(teacherProfileSubmit.status,200,"teacher can submit a contact change for review");
assert.equal(db.sqlite.prepare("SELECT phone FROM sfa_teachers WHERE id='t1'").get().phone,testPhone,"teacher profile submissions do not directly modify the official record");
const repeatedTeacherRequest=await profileCall("profile","PUT",{role:"teacher",username:"teacher.one",teacherId:"t1"},{values:{phone:"+92"+"312"+"555"+"3434"}});
assert.equal(repeatedTeacherRequest.data.requestId,teacherProfileSubmit.data.requestId,"resubmitting updates the single pending request instead of duplicating it");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_profile_requests WHERE role='teacher' AND profile_id='t1' AND status='pending'").get().count,1);
assert.equal((await profileCall("profiles","GET",{role:"teacher",username:"teacher.one",teacherId:"t1"})).status,403,"teachers cannot read the owner review queue");
assert.equal((await profileCall("profiles","PUT",{role:"owner",username:"owner"},{action:"field",role:"student",fieldKey:"guardianName",enabled:false,required:false})).status,200,"owner can disable a self-service profile field");
assert.equal((await profileCall("profile","PUT",{role:"student",username:"student.one",studentId:"s1"},{values:{guardianName:"Should be blocked"}})).status,403,"disabled profile fields cannot be submitted directly through the API");
assert.equal((await profileCall("profiles","PUT",{role:"owner",username:"owner"},{action:"field",role:"student",fieldKey:"guardianName",enabled:true,required:true})).status,200,"owner can make a profile field required");
assert.equal((await profileCall("profile","PUT",{role:"student",username:"student.one",studentId:"s1"},{values:{studentPhone:"+92"+"333"+"111"+"2222",guardianPhone:"+92"+"333"+"444"+"5555"}})).status,400,"required profile fields cannot be omitted");
assert.equal((await profileCall("profiles","PUT",{role:"owner",username:"owner"},{action:"field",role:"student",fieldKey:"guardianName",enabled:true,required:false})).status,200);
const studentProfileSubmit=await profileCall("profile","PUT",{role:"student",username:"student.one",studentId:"s1"},{values:{studentPhone:studentTestPhone,guardianName:"Guardian One",guardianPhone:guardianTestPhone}});
assert.equal(studentProfileSubmit.status,200,"student can submit contact and guardian details for owner review");
const profileQueue=await profileCall("profiles","GET",{role:"owner",username:"owner"});
assert.equal(profileQueue.status,200);
assert.equal(profileQueue.data.requests.length,2,"owner review queue shows pending teacher and student profile changes");
const studentRequest=profileQueue.data.requests.find(item=>item.role==="student");
const editedApprovedValues={...studentRequest.changes,guardianName:"Guardian One Corrected"};
const profileApproval=await profileCall("profiles","PUT",{role:"owner",username:"owner"},{action:"review",requestId:studentRequest.id,decision:"approve",values:editedApprovedValues,note:"Confirmed with family"});
assert.equal(profileApproval.status,200,"owner can edit and approve a submitted profile request");
assert.equal(db.sqlite.prepare("SELECT guardian_name FROM sfa_portal_student_profiles WHERE student_id='s1'").get().guardian_name,"Guardian One Corrected","owner's correction is applied to official profile data");
assert.equal(db.sqlite.prepare("SELECT student_phone FROM sfa_portal_student_profiles WHERE student_id='s1'").get().student_phone,studentTestPhone,"combined student profile edits are saved without overwriting one another");
assert.equal(db.sqlite.prepare("SELECT approved_phone FROM sfa_guardians WHERE student_id='s1'").get().approved_phone,guardianTestPhone,"owner approval verifies and saves the guardian number");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_profile_audit WHERE request_id=? AND action='approve'").get(studentRequest.id).count,1,"profile approvals are audited");
const teacherRequest=profileQueue.data.requests.find(item=>item.role==="teacher");
assert.equal((await profileCall("profiles","PUT",{role:"owner",username:"owner"},{action:"review",requestId:teacherRequest.id,decision:"reject",note:"Use academy contact"})).status,200,"owner can reject a profile request");
assert.equal(db.sqlite.prepare("SELECT phone FROM sfa_teachers WHERE id='t1'").get().phone,testPhone,"rejected profile requests leave official records unchanged");
assert.equal((await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"profile",enabled:false})).status,200,"owner can disable student profile completion");
assert.equal((await profileCall("profile","GET",{role:"student",username:"student.one",studentId:"s1"})).status,403,"disabled profile access is also blocked by the server");
assert.equal((await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"profile",enabled:true})).status,200,"owner can restore student profile completion");
await call("owner","PUT",undefined,{action:"testPermission",teacherId:"t1",enabled:false});
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",teacher)).status,403,"revoking one teacher does not grant access to another");
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",{role:"teacher",username:"teacher.two",teacherId:"t2"})).status,200,"other permitted teachers retain access");
await call("owner","PUT",undefined,{action:"testPermission",teacherId:"t1",enabled:true});
let listing=await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",teacher);
assert.equal(listing.status,200);
assert.deepEqual(listing.data.students.map(student=>student.id),["s1","s2"],"teachers see every student in the selected class who is enrolled in that subject");
assert.equal(listing.data.absences.s2,true,"the test roster prechecks a student who was absent in attendance on the selected date");
assert.match(listing.data.lockedStudents.s2,/assigned main teacher/,"a non-main teacher cannot clear an attendance-derived absence");
assert.match(portalHtml,/if\(!locked\)\{absent\.querySelector\("input"\)\.disabled=Boolean\(model\.pendingCorrection\)/,"teacher correction controls are locked while a request awaits owner review");
assert.match(portalHtml,/Request owner approval/,"teachers send saved-mark changes for owner approval");
assert.match(portalHtml,/Teacher correction requests/,"owner test marks screen includes a correction review queue");
assert.match(portalHtml,/Previous entry[\s\S]{0,80}Requested entry/,"owner correction cards compare the prior and proposed values");
assert.match(portalHtml,/decision:"approve"/ ,"owner can approve a pending test correction");
assert.match(portalHtml,/decision:"reject"/ ,"owner can reject a pending test correction");
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",{role:"teacher",username:"unapproved",teacherId:"missing"})).status,403);

let saved=await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:50,marks:[["s1",41]]});
assert.equal(saved.status,200);
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_test_absences WHERE student_id='s2'").get().count,1,"locked attendance absences are saved as the initial test status without requiring the subject teacher to change them");
assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"teacher_edit_test_marks",enabled:false})).status,200,"owner can disable teacher test-mark corrections");
assert.equal((await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:50,marks:[["s1",43]]})).status,403,"teacher resubmission is server-blocked when the owner disables it");
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",teacher)).data.canEdit,false,"the teacher test screen receives the no-edit setting");
assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"teacher_edit_test_marks",enabled:true})).status,200,"owner can re-enable teacher test-mark corrections");
assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"teacher_previous_tests",enabled:false})).status,200,"owner can restrict prior-date test entries");
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",teacher)).status,403,"teacher cannot load a previous-date test after the owner disables it");
assert.equal((await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:50,marks:[["s1",43]]})).status,403,"previous-date test entry is checked server-side");
assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"teacher_previous_tests",enabled:true})).status,200,"owner can allow prior-date test entries again");
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",{role:"teacher",username:"teacher.two",teacherId:"t2"})).data.absences.s2,true,"the student's assigned main teacher can see the prechecked absence before changing it");
saved=await call("tests","PUT",{...teacher,username:"teacher.two",teacherId:"t2"},{date,className:"9th",subjectId:subject.id,totalMarks:50,marks:[["s2",37]],correctionNote:"Attendance was updated; checked the paper."});
assert.equal(saved.status,200,"a second owner-authorized teacher can revise a prior date");
assert.equal(saved.data.requestPending,true,"a teacher correction is submitted for owner approval instead of changing a saved result");
assert.equal((await call("tests/requests?mine=1","GET",{...teacher,username:"teacher.two",teacherId:"t2"})).data.total,1,"teacher can see only their own pending correction request");
assert.equal(db.sqlite.prepare("SELECT obtained FROM sfa_portal_test_marks WHERE student_id='s2'").get().obtained,0,"the saved attendance-derived zero stays unchanged until approval");
const absentCorrectionQueue=await call("tests/requests","GET");
assert.equal(absentCorrectionQueue.data.total,1,"owner receives the teacher's pending correction request");
assert.equal(absentCorrectionQueue.data.requests[0].changes[0].oldAbsent,true,"owner request details include the previously saved absent state");
assert.equal(absentCorrectionQueue.data.requests[0].changes[0].newObtained,37,"owner request details include the proposed obtained marks");
const teacherPendingTest=await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",{...teacher,username:"teacher.two",teacherId:"t2"});
assert.equal(teacherPendingTest.data.pendingCorrection.submittedBySelf,true,"the submitting teacher can see that their correction is pending");
assert.equal(teacherPendingTest.data.canEdit,false,"teacher cannot alter the test again while an approval request is pending");
assert.equal((await call("tests","PUT",{...teacher,username:"teacher.two",teacherId:"t2"},{date,className:"9th",subjectId:subject.id,totalMarks:50,marks:[["s2",36]]})).status,409,"a test cannot receive a second teacher correction before the owner decides the first");
assert.equal((await call("tests/requests","GET",teacher)).status,403,"teachers cannot view or approve the owner correction queue");
assert.equal((await call("tests/requests","PUT",teacher,{requestId:absentCorrectionQueue.data.requests[0].id,decision:"approve"})).status,403,"teachers cannot approve their own correction requests");
const approvedAbsenceCorrection=await call("tests/requests","PUT",undefined,{requestId:absentCorrectionQueue.data.requests[0].id,decision:"approve"});
assert.equal(approvedAbsenceCorrection.status,200,"owner can approve a teacher correction that clears a prior absence");
assert.equal(db.sqlite.prepare("SELECT reviewed_by FROM sfa_portal_test_correction_requests WHERE id=?").get(absentCorrectionQueue.data.requests[0].id).reviewed_by,"owner","approval records which owner reviewed the correction");
assert.equal(db.sqlite.prepare("SELECT obtained FROM sfa_portal_test_marks WHERE student_id='s2'").get().obtained,37,"approval applies the teacher's requested marks");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_test_absences WHERE student_id='s2'").get().count,0,"approval clears the prior absent state");
const teacherOwnOutcome=await call("tests/requests?mine=1","GET",{...teacher,username:"teacher.two",teacherId:"t2"});
assert.equal(teacherOwnOutcome.data.requests[0].status,"approved","teacher can see when their request was approved");
assert.equal(teacherOwnOutcome.data.requests[0].reviewedBy,"owner","teacher outcome includes the reviewing owner");
const teacherDailySummary=await call("tests?date="+date,"GET",{...teacher,username:"teacher.two",teacherId:"t2"});
assert.deepEqual(teacherDailySummary.data.dailyMarks.map(row=>row.studentId),["s2"],"a teacher's dated summary includes their entered marks and assigned students");
assert.equal(teacherDailySummary.data.dailyMarks[0].subjectName,subject.name,"daily summaries include readable subject names");
assert.equal(teacherDailySummary.data.dailyMarks[0].totalMarks,50,"daily summaries include subject totals");
assert.equal((await call("tests?date="+date,"GET",teacher)).data.dailyMarks.length,1,"teachers cannot see other teachers' results for students outside their assigned roster");
assert.equal((await call("tests?date="+date,"GET")).data.dailyMarks.length,2,"the owner can see all teachers' submitted subject marks for the date");
const teacherScopedReport=await call("tests/report?from="+date+"&to="+date,"GET",teacher);
assert.equal(teacherScopedReport.status,200,"assigned teacher can view and download test reports");
assert.ok(teacherScopedReport.data.rows.every(row=>row.studentId!=="s2"),"teacher report results are restricted to assigned students");
assert.equal((await call("tests/report?from="+date+"&to="+date+"&studentId=s2","GET",teacher)).status,403,"teacher cannot request another teacher's student's report");
assert.equal((await call("tests","PUT",{...teacher,username:"teacher.two",teacherId:"t2"},{date,className:"9th",subjectId:subject.id,totalMarks:50,marks:[["s1",43],["s2",37]]})).status,403,"another teacher cannot overwrite the assigned main teacher's mark");
db.sqlite.prepare("UPDATE sfa_portal_test_marks SET updated_by='teacher.two' WHERE student_id='s1'").run();
listing=await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",teacher);
assert.equal(listing.data.marks.s1,41,"a student's assigned main teacher can see an existing mark entered by another teacher");
assert.ok(listing.data.dailyMarks.some(row=>row.studentId==="s1"&&row.editor==="teacher.two"),"the assigned main teacher's daily summary shows results entered by other teachers for their student");
assert.match((await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:60,marks:[["s1",42]],correctionNote:""})).data.error,/short reason/ ,"teacher cannot submit a correction request without a reason");
const correctedMainTeacherEntry=await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:60,marks:[["s1",42]],correctionNote:"Corrected after checking the answer sheet."});
assert.equal(correctedMainTeacherEntry.data.requestPending,true,"the assigned main teacher also requests approval for changes to a saved result");
assert.equal(db.prepare("SELECT total_marks FROM sfa_portal_tests WHERE test_date=? AND class_name='9th' AND subject_id=?").bind(date,subject.id).first().total_marks,50,"maximum marks do not change before owner approval");
const mainTeacherRequest=(await call("tests/requests","GET")).data.requests[0];
assert.equal(mainTeacherRequest.note,"Corrected after checking the answer sheet.","owner queue includes the required teacher reason");
assert.equal((await call("tests/requests","PUT",undefined,{requestId:mainTeacherRequest.id,decision:"reject",note:"Please verify the script first."})).status,200,"owner can reject a correction request with a review note");
const rejectedOutcome=await call("tests/requests?mine=1","GET",teacher);
assert.equal(rejectedOutcome.data.requests[0].status,"rejected","teacher can see rejected correction outcomes");
assert.equal(rejectedOutcome.data.requests[0].reviewNote,"Please verify the script first.","teacher can read the owner's rejection note");
assert.equal(db.sqlite.prepare("SELECT obtained FROM sfa_portal_test_marks WHERE student_id='s1'").get().obtained,41,"a rejected request leaves the original result intact");
assert.equal(db.sqlite.prepare("SELECT review_note FROM sfa_portal_test_correction_requests WHERE id=?").get(mainTeacherRequest.id).review_note,"Please verify the script first.","owner's rejection reason is retained with the request");
const retryMainTeacherEntry=await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:60,marks:[["s1",42]],correctionNote:"Rechecked the answer sheet."});
assert.equal(retryMainTeacherEntry.data.requestPending,true,"teacher may submit a new correction request after rejection");
const retryMainTeacherRequest=(await call("tests/requests","GET")).data.requests[0];
assert.equal(retryMainTeacherRequest.note,"Rechecked the answer sheet.");
assert.equal((await call("tests/requests","PUT",undefined,{requestId:retryMainTeacherRequest.id,decision:"approve"})).status,200,"owner can approve a corrected maximum-mark value and student mark together");
listing=await call("tests?date="+date+"&className=9th&subjectId="+subject.id);
assert.equal(listing.data.marks.s1,42);
assert.ok(listing.data.audit.some(row=>row.studentName==="Student Two"&&row.changedBy==="teacher.two"&&row.previousMarks===0&&row.newMarks===37),"the assigned main teacher can replace the attendance-derived absence with obtained marks");
assert.ok(listing.data.audit.some(row=>row.changeType==="attendance"&&row.studentName==="Student Two"&&row.previousMarks==="Absent"&&row.newMarks==="Present"),"changing a prechecked absence to obtained marks is recorded in the test status history");
assert.ok(listing.data.audit.some(row=>row.studentName==="Student One"&&row.changedBy==="teacher.one"&&row.previousMarks===41&&row.newMarks===42),"the assigned main teacher can correct another teacher's entry and the change is audited");
assert.ok(listing.data.audit.some(row=>row.studentName==="Test total marks"&&row.previousMarks===50&&row.newMarks===60),"total-mark corrections are audited too");
assert.ok(listing.data.audit.some(row=>row.studentName==="Student One"&&row.changedBy==="teacher.one"&&row.previousMarks===41&&row.newMarks===42),"approved teacher corrections retain the submitting teacher in mark history");

const ownerReport=await call("tests/report?from="+date+"&to="+date);
assert.equal(ownerReport.status,200);
assert.equal(ownerReport.data.rows.length,2,"owner report returns the saved subject marks");
assert.equal(ownerReport.data.passPercent,50,"pass threshold has an owner-controlled default matching the supplied report project");
assert.equal(ownerReport.data.showEditors,false,"test performance reports no longer show a last-marked-by column");
assert.ok(ownerReport.data.rows.every(row=>!Object.hasOwn(row,"markedBy")),"owner report data omits last-marked-by fields");
const helperTestRoster=await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",helper);
assert.equal(helperTestRoster.status,200,"a helper can open any eligible class and subject test roster");
assert.equal(helperTestRoster.data.students.length,2);
assert.equal((await call("tests","PUT",helper,{date,className:"9th",subjectId:subject.id,totalMarks:60,marks:[["s1",46,false],["s2",39,false]]})).status,200,"a helper can correct marks entered by either teacher");
const afterHelperEdit=await call("tests?date="+date+"&className=9th&subjectId="+subject.id);
assert.equal(afterHelperEdit.data.marks.s1,46,"helper corrections are visible to the owner");
assert.ok(afterHelperEdit.data.audit.some(row=>row.changedBy==="helper.test"&&row.studentName==="Student One"),"helper test-mark changes appear in the owner audit");
const staleTeacherCorrection=await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:60,marks:[["s1",45]],correctionNote:"Rechecked the original paper."});
assert.equal(staleTeacherCorrection.data.requestPending,true,"teacher correction is held for review");
assert.equal((await call("tests","PUT",undefined,{date,className:"9th",subjectId:subject.id,totalMarks:60,marks:[["s1",47,false],["s2",39,false]]})).status,200,"owner retains direct correction ability while a teacher request is pending");
const staleRequest=(await call("tests/requests","GET")).data.requests[0];
assert.equal((await call("tests/requests","PUT",undefined,{requestId:staleRequest.id,decision:"approve"})).status,409,"owner approval detects that saved marks changed while the request was waiting");
assert.equal(db.sqlite.prepare("SELECT status FROM sfa_portal_test_correction_requests WHERE id=?").get(staleRequest.id).status,"stale","conflicting request is closed as stale instead of overwriting the helper's newer mark");
assert.equal(db.sqlite.prepare("SELECT obtained FROM sfa_portal_test_marks WHERE student_id='s1'").get().obtained,47,"stale approval cannot overwrite the owner's direct correction");
assert.equal((await call("tests/report?from="+date+"&to="+date+"&studentId=s1")).data.rows.length,1,"owner can filter reports to one student");
const classReport=await call("tests/report?from="+date+"&to="+date+"&className=9th");
assert.deepEqual(classReport.data.students.map(item=>item.id),["s1","s3","s2"],"whole-class reports include the full active class roster even when a student has no mark in the selected subject");
assert.equal((await call("tests/report?from="+date+"&to="+date+"&className=8%27%20OR%201%3D1--")).status,400,"report filters reject unapproved classes and stay parameterized");
assert.equal((await call("tests/report?from="+date+"&to="+date,"GET",{role:"teacher",username:"teacher.one",teacherId:"t1"})).status,200,"assigned teachers can access reports scoped to their students");
saved=await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:60,marks:[["s1",0,true]],correctionNote:"The student was absent for this test."});
assert.equal(saved.status,200,"teacher can mark a subject-enrolled student absent");
assert.equal(saved.data.requestPending,true,"changing a saved mark to absent requires owner approval");
const absentRequest=(await call("tests/requests","GET")).data.requests[0];
assert.equal(absentRequest.changes[0].oldAbsent,false);
assert.equal(absentRequest.changes[0].newAbsent,true);
assert.equal((await call("tests/requests","PUT",undefined,{requestId:absentRequest.id,decision:"approve"})).status,200,"owner can approve a teacher's absent-status correction");
listing=await call("tests?date="+date+"&className=9th&subjectId="+subject.id);
assert.equal(listing.data.absences.s1,true,"absence status is preserved when a prior-date test is edited");
assert.ok(listing.data.audit.some(row=>row.changeType==="attendance"&&row.studentName==="Student One"&&row.previousMarks==="Present"&&row.newMarks==="Absent"),"absence changes are included in the owner audit");
const absenceReport=await call("tests/report?from="+date+"&to="+date+"&studentId=s1");
assert.equal(absenceReport.data.rows[0].absent,true,"student and owner reports carry absent status separately from a zero mark");
assert.equal((await call("owner","PUT",undefined,{action:"studentLogin",studentId:"s1",username:"student.one",password:"student-secret-123",active:true})).status,200,"owner can create a student sign-in");
assert.equal((await call("owner","PUT",undefined,{action:"studentLogin",studentId:"s4",username:"student.lower",password:"student-secret-123",active:true})).status,200,"owner can create student sign-ins for students outside test-session classes");
const student={role:"student",username:"student.one",studentId:"s1"};
assert.equal((await call("access","GET",student)).data.features.results,true,"student results access is represented in the role access API");
const privateStudentReport=await call("tests/report?from="+date+"&to="+date+"&markedBy=owner","GET",student);
assert.equal(privateStudentReport.data.showEditors,false,"student reports do not reveal staff account names");
assert.equal(Object.hasOwn(privateStudentReport.data.rows[0],"markedBy"),false,"student report rows omit owner and teacher usernames");
const announcementSave=async(user,body)=>profileCall("announcements","PUT",user,body);
const saveNotice=(title,audience,className="*",startsOn=pakistanToday)=>announcementSave({role:"owner",username:"owner"},{action:"save",title,body:"Portal notice for "+title,audience,className,startsOn,endsOn:"",active:true});
const allNotice=await saveNotice("Academy notice","all");
const classNotice=await saveNotice("Class notice","student","9th");
const teacherNotice=await saveNotice("Teacher notice","teacher");
const helperNotice=await saveNotice("Helper notice","helper");
const futureNotice=await saveNotice("Future notice","all","*",shiftDay(pakistanToday,1));
assert.equal(allNotice.status,200);assert.equal(classNotice.status,200);assert.equal(teacherNotice.status,200);assert.equal(helperNotice.status,200);assert.equal(futureNotice.status,200);
assert.equal((await announcementSave(teacher,{action:"save",title:"No",body:"No",audience:"all",startsOn:pakistanToday,active:true})).status,403,"teachers cannot create announcements");
let studentNotices=await profileCall("announcements","GET",student);
assert.deepEqual(studentNotices.data.announcements.map(item=>item.id),[classNotice.data.id,allNotice.data.id],"students receive only general and matching-class announcements, not scheduled future notices");
assert.equal((await profileCall("announcements","PUT",student,{action:"read",id:classNotice.data.id})).status,200,"student can mark their own visible announcement as read");
assert.equal((await profileCall("announcements","PUT",{role:"student",username:"other.student",studentId:"s4"},{action:"read",id:classNotice.data.id})).status,404,"a student cannot read-mark a notice targeted to a different class");
const teacherNotices=await profileCall("announcements","GET",teacher);
assert.ok(teacherNotices.data.announcements.some(item=>item.id===teacherNotice.data.id));
assert.ok(!teacherNotices.data.announcements.some(item=>item.id===classNotice.data.id));
const helperNotices=await profileCall("announcements","GET",{role:"helper",username:"helper.new"});
assert.ok(helperNotices.data.announcements.some(item=>item.id===helperNotice.data.id));
assert.ok(!helperNotices.data.announcements.some(item=>item.id===teacherNotice.data.id));
studentNotices=await profileCall("announcements","GET",student);
assert.equal(studentNotices.data.announcements.find(item=>item.id===classNotice.data.id).isRead,1,"announcement read state is stored for the individual account");
assert.equal(studentNotices.data.pageSize,10,"student announcement inbox is paged ten entries at a time");
for(let index=0;index<12;index++)db.sqlite.prepare("INSERT INTO sfa_portal_announcements(id,title,body,audience,class_name,starts_on,active,created_by,updated_by) VALUES(?,?,?,'all','*',?,1,'owner','owner')").run("student-notice-page-"+index,"Student notice "+index,"Active notice",pakistanToday);
const studentNoticePage=await profileCall("announcements?page=2","GET",student);
assert.equal(studentNoticePage.data.page,2,"students can page to older current announcements");
assert.equal(studentNoticePage.data.announcements.length,4,"student announcement pages contain ten or fewer records");
const adminNotices=await profileCall("announcements","GET",{role:"owner",username:"owner"});
assert.equal(adminNotices.data.announcements.find(item=>item.id===classNotice.data.id).readCount,1,"owner can see announcement read counts");
for(let index=0;index<50;index++)db.sqlite.prepare("INSERT INTO sfa_portal_announcements(id,title,body,audience,class_name,starts_on,active,created_by,updated_by) VALUES(?,?,?,'all','*',?,0,'owner','owner')").run("notice-page-"+index,"Archived notice "+index,"Old notice",pakistanToday);
const noticePage=await profileCall("announcements?page=2","GET",{role:"owner",username:"owner"});
assert.equal(noticePage.data.page,2,"owner announcement history is paginated");
assert.equal(noticePage.data.announcements.length,10,"announcement pages return ten records at a time");
const archivedNotice=await announcementSave({role:"owner",username:"owner"},{action:"save",id:allNotice.data.id,title:"Academy notice",body:"Portal notice for Academy notice",audience:"all",className:"*",startsOn:pakistanToday,endsOn:"",active:false});
assert.equal(archivedNotice.status,200,"owner can archive an announcement without erasing read history");
assert.ok(!(await profileCall("announcements","GET",student)).data.announcements.some(item=>item.id===allNotice.data.id));
assert.equal((await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"announcements",enabled:false})).status,200,"owner can disable student announcements");
assert.equal((await profileCall("announcements","GET",student)).status,403,"announcement tab settings are enforced by the server");
assert.equal((await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"announcements",enabled:true})).status,200);
assert.ok(db.sqlite.prepare("SELECT COUNT(*) AS count FROM sfa_portal_announcement_audit WHERE announcement_id=?").get(allNotice.data.id).count>=2,"announcement create and archive changes are audited");
assert.equal((await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"attendance",enabled:true})).status,400,"owner role settings cannot assign features outside a role's allowed capability list");
await db.prepare("INSERT INTO sfa_portal_tab_settings(role,tab_id,enabled,updated_by) VALUES('student','attendance',1,'corrupt-test')").run();
const unauthorizedAttendance=await handlePortalData(new Request("https://portal.test/portal/api/attendance?date="+date+"&teacherId=t1"),env,student,{});
assert.equal(unauthorizedAttendance.status,403,"a stray or corrupted setting cannot grant students attendance API access");
await db.prepare("DELETE FROM sfa_portal_tab_settings WHERE role='student' AND tab_id='attendance'").run();
const studentLogin=await handlePortalAuth(new Request("https://portal.test/portal/api/login",{method:"POST",headers:{origin:"https://portal.test","content-type":"application/json"},body:JSON.stringify({username:"student.one",password:"student-secret-123"})}),env,async()=>new Response("{}"));
assert.equal(studentLogin.status,200,"student can sign in with the owner-created credentials");
assert.deepEqual((await studentLogin.json()).user,{username:"student.one",name:"Student One",role:"student",teacherId:null,studentId:"s1"});
const sessionCookie=studentLogin.headers.get("Set-Cookie").split(";")[0];
const studentSession=await handlePortalAuth(new Request("https://portal.test/portal/api/session",{headers:{cookie:sessionCookie}}),env,async()=>new Response("{}"));
assert.equal((await studentSession.json()).user.studentId,"s1","student session remains scoped to its roster identity");
const removeStudentSignIn=await call("owner","PUT",undefined,{action:"removeStudentLogin",studentId:"s1"});
assert.equal(removeStudentSignIn.status,200,"owner can remove a student sign-in separately from the student record");
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sfa_students WHERE id='s1'").first().count,1,"removing a student sign-in keeps the student record");
const revokedStudentSession=await handlePortalAuth(new Request("https://portal.test/portal/api/session",{headers:{cookie:sessionCookie}}),env,async()=>new Response("{}"));
assert.equal((await revokedStudentSession.json()).user,null,"removing a student sign-in revokes its active session");
const learningCall=async(path,method="GET",user={role:"owner",username:"owner"},body={})=>{
  const response=await handlePortalLearning(new Request("https://portal.test/portal/api/"+path,{method}),env,user,body);
  assert.ok(response instanceof Response,"learning endpoint returns a response");
  return {status:response.status,data:path.includes("/file")?null:await response.json().catch(()=>null),response};
};
let learning=await learningCall("learning","PUT",undefined,{action:"tab",title:"Class 9 Notes",className:"9th"});
assert.equal(learning.status,200,"owner can create a class-scoped learning section");
const classTab=learning.data.id;
assert.equal((await learningCall("learning","PUT",undefined,{action:"item",tabId:classTab,title:"Unsafe link",url:"javascript:alert(1)"})).status,400,"learning cards reject executable URL schemes");
learning=await learningCall("learning","PUT",undefined,{action:"item",tabId:classTab,title:"Physics notes",description:"Unit one",url:"https://example.org/physics.pdf"});
assert.equal(learning.status,200,"owner can add a secure resource link");
let studentLearning=await learningCall("learning","GET",student);
assert.equal(studentLearning.data.tabs.length,1,"student sees the section assigned to their class");
assert.equal(studentLearning.data.items[0].title,"Physics notes");
const lowerTab=await learningCall("learning","PUT",undefined,{action:"tab",title:"Lower Class Notes",className:"8"});
await learningCall("learning","PUT",undefined,{action:"item",tabId:lowerTab.data.id,title:"Private class notes",url:"https://example.org/private.pdf"});
const sharedTab=(await learningCall("learning","PUT",undefined,{action:"tab",title:"Shared Grade 8 and 9",classNames:["8","9th"]}));
assert.equal(sharedTab.status,200,"owner can grant one learning section to multiple classes");
await learningCall("learning","PUT",undefined,{action:"item",tabId:sharedTab.data.id,title:"Shared study guide",url:"https://drive.google.com/file/d/shared/view"});
const lowerClassLearning=await learningCall("learning","GET",{role:"student",username:"student.lower",studentId:"s4"});
assert.ok(lowerClassLearning.data.tabs.some(tab=>tab.id===sharedTab.data.id),"a class 8 student can see shared class 8 and 9 materials");
assert.ok(lowerClassLearning.data.items.some(item=>item.title==="Shared study guide"),"link cards are visible to students in any selected class");
studentLearning=await learningCall("learning","GET",student);
assert.ok(studentLearning.data.tabs.some(tab=>tab.id===sharedTab.data.id),"a class 9 student can see shared class 8 and 9 materials");
assert.equal((await learningCall("learning","PUT",undefined,{action:"tab",title:"Invalid shared class",classNames:["9th","not-a-class"]})).status,400,"learning access rejects class names outside the academy list");
const booksTab=(await learningCall("learning","PUT",undefined,{action:"tab",title:"Books",className:"9th"})).data.id;
const mathsTab=(await learningCall("learning","PUT",undefined,{action:"tab",title:"Mathematics",className:"9th",parentId:booksTab})).data.id;
const mathsBookTab=(await learningCall("learning","PUT",undefined,{action:"tab",title:"Textbook",className:"9th",parentId:mathsTab})).data.id;
await learningCall("learning","PUT",undefined,{action:"item",tabId:mathsBookTab,title:"Open Mathematics book",url:"https://drive.google.com/file/d/example/view"});
studentLearning=await learningCall("learning","GET",student);
assert.ok(studentLearning.data.tabs.some(tab=>tab.id===mathsBookTab&&tab.parentId===mathsTab),"student can browse nested learning tabs assigned to their class");
assert.equal((await learningCall("learning","PUT",undefined,{action:"tab",id:booksTab,title:"Books",className:"9th",active:true,parentId:mathsTab})).status,400,"owner cannot create a learning-category cycle");
const classRestricted=(await learningCall("learning","PUT",undefined,{action:"tab",title:"Grade 9 only",className:"9th"})).data.id;
const unrestrictedChild=(await learningCall("learning","PUT",undefined,{action:"tab",title:"Child inherited access",className:"*",parentId:classRestricted})).data.id;
await learningCall("learning","PUT",undefined,{action:"item",tabId:unrestrictedChild,title:"Hidden book link",url:"https://drive.google.com/file/d/hidden/view"});
const lowerClassLearningAfter=(await learningCall("learning","GET",{role:"student",username:"student.lower",studentId:"s4"}));
assert.ok(!lowerClassLearningAfter.data.tabs.some(tab=>tab.id===classRestricted||tab.id===unrestrictedChild),"a child tab cannot bypass its parent's class restriction");
assert.ok(!lowerClassLearningAfter.data.items.some(item=>item.title==="Hidden book link"),"linked material stays hidden when an ancestor tab is restricted");
let sections=await learningCall("learning");
assert.deepEqual(sections.data.tabs.filter(tab=>!tab.parentId).map(tab=>tab.id),[classTab,lowerTab.data.id,sharedTab.data.id,booksTab,classRestricted],"owner sees top-level learning sections in their saved display order");
assert.equal((await learningCall("learning","PUT",undefined,{action:"tab",id:lowerTab.data.id,title:"Lower Class Notes",className:"8",active:true,position:1})).status,200,"owner can move a learning section earlier");
sections=await learningCall("learning");
assert.deepEqual(sections.data.tabs.filter(tab=>!tab.parentId).map(tab=>tab.id),[lowerTab.data.id,classTab,sharedTab.data.id,booksTab,classRestricted],"moving a learning section swaps the selected order without duplicating positions");
assert.equal((await learningCall("learning","PUT",undefined,{action:"tab",id:lowerTab.data.id,title:"Lower Class Notes",className:"8",active:true,position:0})).status,400,"owner cannot set an invalid section order");
studentLearning=await learningCall("learning","GET",student);
assert.ok(!studentLearning.data.tabs.some(tab=>tab.id===lowerTab.data.id),"student cannot see a different class's section");
const bytes=new TextEncoder().encode("academy attachment");
const uploaded=await learningCall("learning/upload","POST",undefined,{tabId:classTab,title:"Handout",description:"File test",file:{name:"handout.txt",bytes}});
assert.equal(uploaded.status,410,"owner learning-material upload endpoint is disabled in favor of Drive links");
const multipart=new FormData();
multipart.set("tabId",classTab);multipart.set("title","Multipart handout");multipart.set("description","Auth parser check");
multipart.set("file",new Blob(["multipart upload"]),"multipart.txt");
const multipartResponse=await handlePortalAuth(new Request("https://portal.test/portal/api/learning/upload",{
  method:"POST",headers:{origin:"https://portal.test",cookie:ownerCookie},body:multipart
}),env,(request,bindings,user,body)=>handlePortalData(request,bindings,user,body));
assert.equal(multipartResponse.status,410,"authenticated multipart uploads are rejected by the portal");
assert.equal((await learningCall("learning/file?id=legacy","GET",student)).response.status,410,"learning-file downloads are disabled in favor of Drive links");
assert.equal((await learningCall("learning","PUT",undefined,{action:"item",tabId:classTab,title:"No direct file",description:"",url:""})).status,400,"learning materials require an https link instead of a file upload");
const linkToDelete=(await learningCall("learning","PUT",undefined,{action:"item",tabId:classTab,title:"Delete this link",url:"https://drive.google.com/file/d/delete/view"})).data.id;
assert.equal((await learningCall("learning","PUT",student,{action:"deleteItem",id:linkToDelete})).status,403,"students cannot delete learning materials");
assert.equal((await learningCall("learning","PUT",{role:"teacher",username:"teacher.one"},{action:"deleteItem",id:linkToDelete})).status,403,"teachers cannot delete learning materials");
assert.deepEqual((await learningCall("learning","PUT",undefined,{action:"deleteItem",id:linkToDelete})).data,{deleted:true,id:linkToDelete},"owner can delete an individual learning resource");
const deleteTab=(await learningCall("learning","PUT",undefined,{action:"tab",title:"Remove this section",className:"9th"})).data.id;
const cascadeItem=(await learningCall("learning","PUT",undefined,{action:"item",tabId:deleteTab,title:"Resource to cascade",url:"https://example.org/delete-me.pdf"})).data.id;
const nestedDeleteTab=(await learningCall("learning","PUT",undefined,{action:"tab",title:"Nested category to cascade",className:"9th",parentId:deleteTab})).data.id;
await learningCall("learning","PUT",undefined,{action:"item",tabId:nestedDeleteTab,title:"Nested link to cascade",url:"https://example.org/nested-delete.pdf"});
assert.equal((await learningCall("learning","PUT",student,{action:"deleteTab",id:deleteTab})).status,403,"students cannot delete learning sections");
const sectionDelete=await learningCall("learning","PUT",undefined,{action:"deleteTab",id:deleteTab});
assert.deepEqual(sectionDelete.data,{deleted:true,id:deleteTab,deletedItems:2},"owner can delete a section and its nested link cards atomically");
assert.ok(cascadeItem,"cascade link fixture created in the disposable local database");
assert.ok(!(await learningCall("learning")).data.tabs.some(tab=>[deleteTab,nestedDeleteTab].includes(tab.id)),"deleted section and nested category no longer appear in owner list");
assert.equal((await learningCall("learning","PUT",undefined,{action:"deleteTab",id:deleteTab})).status,404,"deleting a missing section returns not found");
assert.equal((await learningCall("messages","POST",student,{text:"Please share tomorrow's homework."})).status,200,"student can message the owner");
assert.equal((await learningCall("messages","POST",student,{text:"",file:{name:"notes.pdf",bytes:new Uint8Array([1,2,3])}})).status,415,"student messages reject file attachments");
assert.equal((await learningCall("messages/unread","GET",undefined)).data.unread,1,"owner unread count includes an unviewed student message");
const ownerThreads=await learningCall("conversations","GET");
assert.equal(ownerThreads.data.conversations[0].studentId,"s1","owner can see the student inbox");
assert.equal(ownerThreads.data.total,1,"the owner inbox includes a total for its paginated conversation list");
assert.equal((await learningCall("conversations","PUT",{role:"student",username:"student.one",studentId:"s1"},{action:"archive",studentId:"s1"})).status,403,"students cannot archive or alter inbox state");
assert.equal((await learningCall("conversations","PUT",undefined,{action:"archive",studentId:"s1"})).status,200,"owner can archive a conversation without deleting messages");
assert.equal((await learningCall("conversations","GET")).data.total,1,"the inbox keeps the thread visible because no archived-conversation section is exposed");
let archivedThreads=await learningCall("conversations?includeArchived=1","GET");
assert.equal(archivedThreads.data.total,1);
assert.equal(Object.hasOwn(archivedThreads.data.conversations[0],"archived"),false,"the portal does not expose a separate archived-conversation state");
assert.equal((await learningCall("conversations?historyStudentId=s1","GET")).data.audit[0].action,"archive","conversation archive actions are auditable");
assert.equal((await learningCall("conversations","PUT",undefined,{action:"restore",studentId:"s1"})).status,200,"owner can restore an archived conversation");
assert.equal((await learningCall("conversations","GET")).data.total,1,"restored conversations return to the active inbox");
assert.equal((await learningCall("messages?studentId=s2","GET",{role:"student",username:"student.one",studentId:"s1"})).status,403,"student cannot open another student's conversation");
assert.equal((await learningCall("messages","POST",undefined,{studentId:"s1",text:"We will share the notes."})).status,200,"owner can reply to the student");
assert.equal((await learningCall("messages/unread","GET",student)).data.unread,1,"student unread count includes an unviewed owner reply");
const ownThread=await learningCall("messages","GET",student);
assert.equal(ownThread.data.messages.length,2,"student sees the private owner reply and their sent message");
assert.equal((await learningCall("messages/unread","GET",student)).data.unread,0,"opening the student thread marks owner replies as seen");
await learningCall("messages?studentId=s1","GET",undefined);
assert.equal((await learningCall("messages/unread","GET",undefined)).data.unread,0,"opening the owner thread marks student messages as seen");
await learningCall("conversations","PUT",undefined,{action:"archive",studentId:"s1"});
assert.equal((await learningCall("messages","POST",student,{text:"I have one more question."})).status,200,"a student can still reply after the owner archives the thread");
assert.equal((await learningCall("conversations","GET")).data.conversations[0].studentId,"s1","a new student message keeps the conversation available in the single inbox");
assert.deepEqual((await learningCall("conversations?historyStudentId=s1","GET")).data.audit.map(row=>row.action),["reopen","archive","restore","archive"],"archive, restore and automatic reopen actions remain in history");
for(let index=0;index<105;index++)db.prepare("INSERT INTO sfa_portal_messages(id,student_id,sender_role,sender_username,message_text) VALUES(?,?,?,?,?)").bind("bulk-message-"+String(index).padStart(3,"0"),"s1","owner","owner","Older conversation message").run();
const latestMessages=await learningCall("messages?page=1","GET",student);
const olderMessages=await learningCall("messages?page=2","GET",student);
assert.equal(latestMessages.data.messages.length,10,"long student conversations are paginated in ten-message batches");
assert.equal(latestMessages.data.total,108);
assert.equal(olderMessages.data.messages.length,10,"students can page back through older conversation messages");
await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"learning",enabled:false});
assert.equal((await learningCall("learning","GET",student)).status,403,"owner's checkbox blocks the learning page at the API");
await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"learning",enabled:true});
await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"conversation",enabled:false});
assert.equal((await learningCall("messages","GET",student)).status,403,"owner's checkbox blocks student messaging at the API");
await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"conversation",enabled:true});
const studentReport=await call("tests/report?from="+date+"&to="+date, "GET", student);
assert.equal(studentReport.status,200);
assert.deepEqual(studentReport.data.rows.map(row=>row.studentId),["s1"],"student report is restricted to the signed-in student's own marks");
assert.equal(studentReport.data.rows[0].absent,true,"student report retains the recorded absent status");
assert.equal(studentReport.data.classSummary,null,"class statistics are off by default and hidden from students");
const injectionFilter=encodeURIComponent("s1' OR 1=1 --");
const injectionReport=await call("tests/report?from="+date+"&to="+date+"&studentId="+injectionFilter);
assert.equal(injectionReport.status,200);
assert.deepEqual(injectionReport.data.rows,[],"SQL-injection-shaped report filters are treated as literal values");
assert.equal((await call("tests/report?from="+date+"&to="+date+"&studentId=s2","GET",student)).status,403,"student cannot request another student's marks");
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",student)).status,403,"student cannot use the teacher mark-entry endpoint");
assert.equal((await call("owner","PUT",undefined,{action:"passPercent",value:65})).data.passPercent,65,"owner can set the pass threshold");
assert.equal((await call("tests/report?from="+date+"&to="+date,"GET",student)).data.passPercent,65,"student report uses the configured pass threshold");
await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"results",enabled:false});
assert.equal((await call("tests/report?from="+date+"&to="+date,"GET",student)).status,403,"owner can disable student results access");
await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"results",enabled:true});

const studentHistoryBefore=db.prepare("SELECT COUNT(*) AS count FROM sfa_portal_test_marks WHERE student_id=?").bind("s1").first().count;
const studentEdit=await dataCall("students","PUT",{id:"s1",name:"Student One Updated",class_name:"9th",teacher_id:"t1",active:true});
assert.equal(studentEdit.status,200,"owner can edit an existing student record");
assert.equal(db.prepare("SELECT name FROM sfa_students WHERE id='s1'").first().name,"Student One Updated","student edits update the existing record in place");
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sfa_portal_test_marks WHERE student_id=?").bind("s1").first().count,studentHistoryBefore,"editing a student does not remove saved test results");
const studentArchive=await dataCall("students","PUT",{id:"s1",name:"Student One Updated",class_name:"9th",teacher_id:"t1",active:false});
assert.equal(studentArchive.status,200,"owner can archive a student by setting the record inactive");
assert.equal(db.prepare("SELECT active FROM sfa_students WHERE id='s1'").first().active,0,"archiving preserves the student record instead of hard-deleting it");
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sfa_portal_test_marks WHERE student_id=?").bind("s1").first().count,studentHistoryBefore,"archiving a student keeps historical marks intact");
const archivedRosterResponse=await handlePortalData(new Request("https://portal.test/portal/api/roster"),env,teacher,{});
assert.equal((await archivedRosterResponse.json()).students.some(item=>item.id==="s1"),false,"archived students no longer appear in the teacher's active roster");
assert.equal((await dataCall("students","PUT",{id:"s1",name:"Student One Updated",class_name:"9th",teacher_id:"t1",active:true})).status,200,"owner can restore an archived student without replacing historical data");
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sfa_portal_test_marks WHERE student_id=?").bind("s1").first().count,studentHistoryBefore,"restoring a student retains their prior test results");
assert.equal((await learningCall("messages","POST",undefined,{studentId:"s2",text:"Welcome to the student portal."})).status,200,"owner can initiate a conversation with a student who has not messaged first");
const studentTwo={role:"student",username:"student.two",studentId:"s2"};
const ownerStartedThread=await learningCall("messages?studentId=s2","GET");
assert.equal(ownerStartedThread.data.messages.at(-1).senderRole,"owner","the student can read the owner's first message");
assert.equal((await learningCall("messages/unread","GET",studentTwo)).data.unread,1,"an owner-initiated message gives that student an unread notification");
assert.equal((await learningCall("conversations","GET")).data.conversations.some(item=>item.studentId==="s2"),true,"owner-initiated messages create a visible student inbox conversation");
db.prepare("INSERT INTO sfa_outbound(message_key,status) VALUES('absence-test-owner-feed','sent')").run();
const ownerActivity=await profileCall("owner-activity","GET",{role:"owner",username:"owner"});
assert.equal(ownerActivity.status,200,"owner can load the consolidated activity feed");
assert.ok(ownerActivity.data.rows.some(row=>row.type==="attendance"),"activity feed includes attendance submissions and corrections");
assert.ok(ownerActivity.data.rows.some(row=>row.type==="test"),"activity feed includes marks and correction review outcomes");
assert.ok(ownerActivity.data.rows.some(row=>row.type==="profile"),"activity feed includes profile updates");
assert.ok(ownerActivity.data.rows.some(row=>row.type==="message"&&row.title==="Owner sent a message"),"activity feed includes student conversations");
assert.ok(ownerActivity.data.rows.some(row=>row.type==="message"&&row.title==="Automatic message activity"),"activity feed includes outbound notification status");
assert.equal((await profileCall("owner-activity","GET",teacher)).status,403,"teachers cannot access the owner activity feed");

const financeCall=async(path,method="GET",user={role:"owner",username:"owner"},body={})=>{
  const response=await handlePortalData(new Request("https://portal.test/portal/api/finance"+path,{method}),env,user,body);
  return {status:response.status,data:await response.json()};
};
assert.equal((await financeCall("", "GET", student)).status,403,"finance records and totals are owner-only");
assert.equal((await financeCall("","PUT",teacher,{action:"save",entryDate:pakistanToday,kind:"expense",description:"Blocked",amount:"1"})).status,403,"staff cannot create or edit finance records");
assert.equal((await financeCall("","PUT",undefined,{action:"save",entryDate:pakistanToday,kind:"expense",description:"Invalid amount",amount:"10000001"})).status,400,"finance amount limits are validated by the server");
assert.equal((await financeCall("","PUT",undefined,{action:"save",entryDate:pakistanToday,kind:"expense",description:"Invalid precision",amount:"2.345"})).status,400,"finance values reject unrepresentable fractions of a paisa");
assert.ok(db.prepare("PRAGMA table_info(sfa_portal_finance_entries)").all().results.some(column=>column.name==="due_date"),"finance migration adds deadlines to existing databases safely");
assert.equal((await financeCall("","PUT",undefined,{action:"save",entryDate:pakistanToday,kind:"fee_charge",studentId:"s1",description:"Missing deadline",amount:"1000"})).status,400,"fee charges require an owner-entered deadline");
const feeCharge=await financeCall("","PUT",undefined,{action:"save",entryDate:pakistanToday,kind:"fee_charge",studentId:"s1",dueDate:pakistanToday,description:"December tuition",amount:"1000",category:"Tuition",reference:"INV-01"});
const feePayment=await financeCall("","PUT",undefined,{action:"save",entryDate:pakistanToday,kind:"fee_payment",studentId:"s1",description:"Tuition received",amount:"400.50",reference:"RCPT-01"});
const expense=await financeCall("","PUT",undefined,{action:"save",entryDate:pakistanToday,kind:"expense",description:"Classroom stationery",amount:"25.25",category:"Supplies"});
assert.deepEqual([feeCharge.status,feePayment.status,expense.status],[200,200,200],"owner can create fee, payment, and expense entries");
let finance=await financeCall("?from="+pakistanToday+"&to="+pakistanToday);
assert.equal(finance.data.summary.charged,100000,"finance charges are stored as exact paisa values");
assert.equal(finance.data.summary.received,40050);
assert.equal(finance.data.summary.outstanding,59950);
assert.equal(finance.data.summary.expenses,2525);
assert.equal(finance.data.summary.net,37525);
assert.equal(finance.data.academy.activeStudents,5,"finance dashboard includes active academy counts");
assert.equal(finance.data.academy.activeTeachers,2);
assert.equal(finance.data.academy.classes.find(item=>item.className==="9th").count,3,"owner can see active student strength by class");
assert.equal(finance.data.allTime.charged,100000,"the second finance dashboard reports lifetime totals independent of date filters");
const dueSoonCharge=await financeCall("","PUT",undefined,{action:"save",entryDate:pakistanToday,kind:"fee_charge",studentId:"s2",dueDate:shiftDay(pakistanToday,3),description:"Upcoming tuition",amount:"500"});
assert.equal(dueSoonCharge.status,200,"owner can record a student fee with a future deadline");
finance=await financeCall("?from="+pakistanToday+"&to="+pakistanToday);
assert.ok(finance.data.reminders.entries.some(item=>item.studentId==="s2"&&item.nextDueDate===shiftDay(pakistanToday,3)&&item.dueSoonMinor>0),"fees due within seven days appear in the owner reminders");
assert.equal((await financeCall("?className=9th&search=Student%20One")).data.total,2,"finance lists can filter a student's account and class");
assert.equal((await financeCall("?search=s1%27%20OR%201%3D1%20--")).data.total,0,"SQL-shaped finance filters are escaped and bound as text");
assert.equal((await financeCall("","PUT",undefined,{action:"save",id:feeCharge.data.id,entryDate:pakistanToday,kind:"fee_charge",studentId:"s1",dueDate:shiftDay(pakistanToday,-1),description:"December tuition revised",amount:"1100",category:"Tuition",reference:"INV-01"})).status,200,"owner can edit an existing finance entry and deadline");
assert.equal((await financeCall("?from="+pakistanToday+"&to="+pakistanToday)).data.reminders.entries.filter(item=>item.overdueMinor>0).length,1,"overdue fee deadlines appear in the owner reminders");
assert.equal((await financeCall("?from="+pakistanToday+"&to="+pakistanToday)).data.reminders.entries.find(item=>item.overdueMinor>0).earliestOverdueDate,shiftDay(pakistanToday,-1));
assert.equal((await financeCall("?auditId="+encodeURIComponent(feeCharge.data.id))).data.audit.length,2,"finance creation and edits keep an audit record");
assert.equal((await financeCall("","PUT",undefined,{action:"void",id:feePayment.data.id,reason:"Duplicate receipt entry"})).status,200,"owner can void a mistaken entry with a reason");
finance=await financeCall("?from="+pakistanToday+"&to="+pakistanToday);
assert.equal(finance.data.summary.received,0,"voided entries are removed from active totals");
assert.equal(finance.data.entries.some(item=>item.id===feePayment.data.id),false,"voided entries stay out of the default finance list");
const voidedFinance=await financeCall("?from="+pakistanToday+"&to="+pakistanToday+"&includeVoided=1");
assert.equal(voidedFinance.data.entries.find(item=>item.id===feePayment.data.id)?.active,0,"owner can include voided rows and see their status");
assert.equal(voidedFinance.data.summary.received,0,"including voided rows never changes active totals");
assert.equal((await financeCall("","PUT",undefined,{action:"restore",id:feePayment.data.id})).status,200,"owner can restore a voided finance entry");
finance=await financeCall("?from="+pakistanToday+"&to="+pakistanToday);
assert.equal(finance.data.summary.received,40050,"restoring a receipt returns it to active totals");
assert.equal(finance.data.entries.some(item=>item.id===feePayment.data.id),true,"restored entries return to the default finance list");
assert.deepEqual((await financeCall("?auditId="+encodeURIComponent(feePayment.data.id))).data.audit.map(item=>item.action),["restore","void","create"],"void and restore operations remain visible in the record audit history");
for(let index=0;index<52;index++)db.sqlite.prepare(`INSERT INTO sfa_portal_finance_entries(id,entry_date,kind,category,description,amount_minor,created_by,updated_by) VALUES(?,?,'expense','test','Pagination test',100,'owner','owner')`).run("finance-page-"+index,pakistanToday);
assert.equal((await financeCall("?from="+pakistanToday+"&to="+pakistanToday+"&page=2")).data.entries.length,10,"finance records are paginated ten rows at a time");

assert.equal((await call("tests","PUT",teacher,{date,className:"8",subjectId:subject.id,totalMarks:50,marks:[]})).status,400,"non-test-session class is rejected server-side");
assert.equal((await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:50,marks:[["s1",60],["s2",37]]})).status,400,"marks above total are rejected server-side");
assert.equal((await call("owner","GET",{role:"teacher",username:"teacher.one",teacherId:"t1"})).status,403,"teacher cannot change owner settings");

await assert.rejects(()=>changeOwnerPassword(env,{currentPassword:"wrong",newPassword:"new-owner-passphrase"}),/Current password/);
await changeOwnerPassword(env,{currentPassword:"original-owner-password",newPassword:"new-owner-passphrase"});
const login=async password=>handlePortalAuth(new Request("https://portal.test/portal/api/login",{
  method:"POST",headers:{origin:"https://portal.test","content-type":"application/json"},body:JSON.stringify({username:"owner",password})
}),env,async()=>new Response("{}"));
assert.equal((await login("original-owner-password")).status,401,"old password is no longer valid after change");
assert.equal((await login("new-owner-passphrase")).status,200,"owner can sign in with the changed password");
const recoverySession=await login("new-owner-passphrase");
const recoveryCookie=recoverySession.headers.get("Set-Cookie").split(";")[0];
const recover=async(code,password)=>handlePortalAuth(new Request("https://portal.test/portal/api/owner/password/recover",{
  method:"POST",headers:{origin:"https://portal.test","content-type":"application/json"},body:JSON.stringify({recoveryCode:code,newPassword:password})
}),env,async()=>new Response("{}"));
assert.equal((await recover("wrong-recovery-code","recovered-owner-passphrase")).status,401,"owner recovery rejects an incorrect code");
assert.equal((await recover(env.SFA_OWNER_RECOVERY_CODE,"recovered-owner-passphrase")).status,200,"owner can recover access with a configured one-time code");
const revokedOwnerSession=await handlePortalAuth(new Request("https://portal.test/portal/api/session",{headers:{cookie:recoveryCookie}}),env,async()=>new Response("{}"));
assert.equal((await revokedOwnerSession.json()).user,null,"password recovery revokes all existing owner sessions");
assert.equal((await recover(env.SFA_OWNER_RECOVERY_CODE,"another-owner-passphrase")).status,401,"a recovery code can only be used once");
assert.equal((await login("new-owner-passphrase")).status,401,"the previous owner password is invalid after recovery");
assert.equal((await login("recovered-owner-passphrase")).status,200,"owner can sign in with the recovered password");

const stressStudentIds=Array.from({length:1000},(_,index)=>"stress-student-"+String(index).padStart(4,"0"));
const stressDays=[],stressAttendanceJson=new Map();
let stressTestId="stress-test-disposable",stressDate="2020-02-01",stressTestCreated=false;
try{
  for(let index=0;index<stressStudentIds.length;index++){
    const id=stressStudentIds[index];
    db.prepare("INSERT INTO sfa_students(id,name,class_name,teacher_id,active) VALUES(?,?, '11th','t1',1)").bind(id,"Stress Student "+String(index+1).padStart(4,"0")).run();
    db.prepare("INSERT INTO sfa_portal_student_subjects(student_id,subject_id) VALUES(?,?)").bind(id,"subject-english").run();
  }
  let cursor="2020-01-02";
  while(stressDays.length<10){
    if(new Date(cursor+"T00:00:00Z").getUTCDay()!==0&&!db.prepare("SELECT 1 FROM sfa_submissions WHERE day=? AND teacher_id='t1'").bind(cursor).first())stressDays.push(cursor);
    cursor=shiftDay(cursor,1);
  }
  for(const day of stressDays){
    const marks=stressStudentIds.map((id,index)=>[id,index%5===0?"A":"P"]),serialized=JSON.stringify(marks);
    db.prepare("INSERT INTO sfa_submissions(day,teacher_id,marks_json,submitted_by_helper) VALUES(?,'t1',?,0)").bind(day,serialized).run();
    stressAttendanceJson.set(day,serialized);
  }
  const stressFrom=stressDays[0],stressTo=stressDays.at(-1);
  const stressInsightUrl=new URL("https://portal.test/portal/api/attendance-insights");
  stressInsightUrl.searchParams.set("from",stressFrom);stressInsightUrl.searchParams.set("to",stressTo);stressInsightUrl.searchParams.set("className","11th");
  const stressInsightsResponse=await handlePortalData(new Request(stressInsightUrl),env,teacher,{}),stressInsights=await stressInsightsResponse.json();
  assert.equal(stressInsightsResponse.status,200,"teacher dashboard handles a seeded ten-thousand-mark attendance history");
  assert.equal(stressInsights.rows.length,10000,"attendance insights paginate and aggregate a large teacher roster without dropping rows");
  const helperAttendanceUrl=new URL("https://portal.test/portal/api/attendance?date="+stressDays[0]+"&teacherId=t1");
  const helperAttendance=await handlePortalData(new Request(helperAttendanceUrl),env,{role:"helper",username:"helper.stress"},{});
  assert.equal(helperAttendance.status,200,"helper dashboard can open a large class roster");
  const helperAttendanceData=await helperAttendance.json();
  assert.equal(helperAttendanceData.marks.length,1000,"helper dashboard sees the full authorized teacher roster");
  while(db.prepare("SELECT 1 FROM sfa_portal_tests WHERE test_date=? AND class_name='11th' AND subject_id='subject-english'").bind(stressDate).first())stressDate=shiftDay(stressDate,1);
  db.prepare("INSERT INTO sfa_portal_tests(id,test_date,class_name,subject_id,total_marks,created_by) VALUES(?,?,'11th','subject-english',100,'owner')").bind(stressTestId,stressDate).run();
  stressTestCreated=true;
  for(let index=0;index<stressStudentIds.length;index++){
    const id=stressStudentIds[index];
    db.prepare("INSERT INTO sfa_portal_test_marks(test_id,student_id,obtained,updated_by) VALUES(?,?,?,'teacher.one')").bind(stressTestId,id,index%101).run();
  }
  const stressTeacherTests=await call("tests?date="+stressDate+"&className=11th&subjectId=subject-english","GET",teacher);
  assert.equal(stressTeacherTests.status,200,"teacher marks dashboard loads a thousand assigned students");
  assert.equal(stressTeacherTests.data.students.length,1000,"teacher marks dashboard returns each assigned student once");
  const stressHelperTests=await call("tests?date="+stressDate+"&className=11th&subjectId=subject-english","GET",{role:"helper",username:"helper.stress"});
  assert.equal(stressHelperTests.status,200,"helper marks dashboard loads across the teacher roster");
  assert.equal(stressHelperTests.data.students.length,1000,"helper can manage the entire class test roster");
  const stressStudentReport=await call("tests/report?from="+stressDate+"&to="+stressDate,"GET",{role:"student",username:"student.stress",studentId:stressStudentIds[0]});
  assert.equal(stressStudentReport.status,200,"student results dashboard loads for a student in the large test session");
  assert.equal(stressStudentReport.data.rows.length,1,"student results stay scoped to the individual student in the large session");
  assert.equal(stressStudentReport.data.classSummary,null,"class comparison stays hidden until the owner enables it");
  const stressAllTimeReport=await call("tests/report?allTime=1","GET",{role:"student",username:"student.stress",studentId:stressStudentIds[0]});
  assert.equal(stressAllTimeReport.status,200,"all-time reports are not blocked by the ordinary ten-year range limit");
  assert.equal(stressAllTimeReport.data.rows.length,1,"all-time student report stays scoped to their saved result");
  assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"student_class_results",enabled:true})).status,200,"owner can enable anonymized class result comparisons");
  const anonymousClassReport=await call("tests/report?from="+stressDate+"&to="+stressDate+"&reportMode=class&className=11th","GET",{role:"student",username:"student.stress",studentId:stressStudentIds[0]});
  assert.equal(anonymousClassReport.status,200,"a student can download an owner-enabled anonymous report for their own class");
  assert.deepEqual(anonymousClassReport.data.rows,[],"anonymous class report never returns individual student marks");
  assert.deepEqual(anonymousClassReport.data.students,[],"anonymous class report never returns classmates' names");
  assert.equal(anonymousClassReport.data.classReportSummaries[0].participants,1000,"anonymous date report shows aggregate counts only after five participants");
  const comparedStudentReport=await call("tests/report?from="+stressDate+"&to="+stressDate,"GET",{role:"student",username:"student.stress",studentId:stressStudentIds[0]});
  assert.deepEqual(comparedStudentReport.data.rows.map(row=>row.studentId),[stressStudentIds[0]],"enabling class analytics never exposes named classmates' marks");
  assert.equal(comparedStudentReport.data.classSummary.participants,1000,"class comparison returns an anonymized count only after five or more participants");
  assert.equal(comparedStudentReport.data.classSummary.averagePercent,49.5,"class average is calculated as an aggregate percentage");
  assert.equal((await call("owner","PUT",undefined,{action:"policy",key:"student_class_results",enabled:false})).status,200,"owner can disable anonymized result comparisons");
  const stressOwnerReport=await call("tests/report?from="+stressDate+"&to="+stressDate+"&className=11th","GET");
  assert.equal(stressOwnerReport.status,200,"owner results dashboard handles the large class test session");
  assert.equal(stressOwnerReport.data.rows.length,1000,"owner report includes all test-session students");
}finally{
  if(stressTestCreated){db.prepare("DELETE FROM sfa_portal_test_absences WHERE test_id=?").bind(stressTestId).run();db.prepare("DELETE FROM sfa_portal_test_marks WHERE test_id=?").bind(stressTestId).run();db.prepare("DELETE FROM sfa_portal_tests WHERE id=?").bind(stressTestId).run();}
  for(const [day,serialized] of stressAttendanceJson)db.prepare("DELETE FROM sfa_submissions WHERE day=? AND teacher_id='t1' AND marks_json=?").bind(day,serialized).run();
  db.prepare("DELETE FROM sfa_portal_student_subjects WHERE student_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(stressStudentIds)).run();
  db.prepare("DELETE FROM sfa_students WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(stressStudentIds)).run();
}
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sfa_students WHERE id LIKE 'stress-student-%'").first().count,0,"all synthetic student fixtures are removed after stress testing");
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sfa_submissions WHERE marks_json LIKE '%stress-student-%'").first().count,0,"all synthetic attendance submissions are removed after stress testing");
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sfa_portal_tests WHERE id='stress-test-disposable'").first().count,0,"all synthetic test records are removed after stress testing");

const {handlePortalAcademics: failingAcademicHandler}=await import("../worker/src/portal/portal-academics.mjs?failure-case");
const logged=[];
const previousConsoleError=console.error;
console.error=(...values)=>logged.push(values.join(" "));
let failedSchemaResponse;
try{
  failedSchemaResponse=await failingAcademicHandler(new Request("https://portal.test/portal/api/access"),{
    DB:{prepare(){return {run(){throw new Error("no such column: sfa_portal_tab_settings.enabled")}}}}
  },{role:"owner",username:"owner"},{});
}finally{console.error=previousConsoleError;}
assert.equal(failedSchemaResponse.status,500,"schema errors keep a generic server response");
assert.equal((await failedSchemaResponse.json()).error,"The portal could not complete this request. Check the database setup and try again.","schema details are not sent to the browser");
assert.ok(logged.some(line=>line.includes("no such column: sfa_portal_tab_settings.enabled")),"server logs include the sanitized D1 failure detail");

db.sqlite.close();
console.log("Academic portal checks passed: owner controls, multi-teacher grants, per-student subjects, mark edits, audit and server validation.");
