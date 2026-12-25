import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { handlePortalData } from "../worker/src/portal/portal-data.mjs";
import { handlePortalLearning } from "../worker/src/portal/portal-learning.mjs";
import automation from "../worker/src/automation.mjs";

class Statement {
  constructor(db,sql,values=[]){this.db=db;this.sql=sql;this.values=values;}
  bind(...values){return new Statement(this.db,this.sql,values);}
  first(){return this.db.prepare(this.sql).get(...this.values)||null;}
  all(){return {results:this.db.prepare(this.sql).all(...this.values)};}
  run(){const result=this.db.prepare(this.sql).run(...this.values);return {meta:{changes:Number(result.changes)}};}
}
class TestD1 {
  constructor(){this.sqlite=new DatabaseSync(":memory:");}
  prepare(sql){return new Statement(this.sqlite,sql);}
  batch(statements){this.sqlite.exec("BEGIN");try{const result=statements.map(item=>item.run());this.sqlite.exec("COMMIT");return result;}catch(error){this.sqlite.exec("ROLLBACK");throw error;}}
}
const db=new TestD1();
db.sqlite.exec(`CREATE TABLE sfa_teachers(id TEXT PRIMARY KEY,name TEXT,phone TEXT,active INTEGER);
CREATE TABLE sfa_students(id TEXT PRIMARY KEY,name TEXT,class_name TEXT,teacher_id TEXT,active INTEGER);
CREATE TABLE sfa_submissions(day TEXT,teacher_id TEXT,marks_json TEXT,submitted_by_helper INTEGER DEFAULT 0,PRIMARY KEY(day,teacher_id));
CREATE TABLE sfa_day_controls(day TEXT,target TEXT,enabled INTEGER,changed_at TEXT,PRIMARY KEY(day,target));
CREATE TABLE sfa_portal_roster_snapshot(day TEXT,teacher_id TEXT,student_id TEXT,student_name TEXT,class_name TEXT,teacher_name TEXT,PRIMARY KEY(day,teacher_id,student_id));
CREATE TABLE sfa_outbound(message_key TEXT PRIMARY KEY,status TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE sfa_guardians(student_id TEXT PRIMARY KEY,phone TEXT,approved_phone TEXT);
CREATE TABLE sfa_portal_student_profiles(student_id TEXT PRIMARY KEY,student_phone TEXT,guardian_name TEXT);`);
db.sqlite.exec(`INSERT INTO sfa_teachers VALUES('t1','Teacher One','teacher-phone-1',1),('t2','Teacher Two','teacher-phone-2',1);
INSERT INTO sfa_students VALUES('s1','Student One','9th','t1',1),('s2','Student Two','9th','t2',1);`);

const owner={role:"owner",username:"owner",name:"Academy Owner"};
const teacher1={role:"teacher",username:"teacher.one",name:"Teacher One",teacherId:"t1"};
const teacher2={role:"teacher",username:"teacher.two",name:"Teacher Two",teacherId:"t2"};
const helper={role:"helper",username:"helper",name:"Helper"};
const env={DB:db};
async function docs(user,method="GET",body={},query=""){
  const response=await handlePortalLearning(new Request("https://portal.test/portal/api/student-documents"+query,{method}),env,user,body);
  return {status:response.status,data:await response.json()};
}
async function data(user,path,method="GET",body={},query=""){
  const response=await handlePortalData(new Request("https://portal.test/portal/api/"+path+query,{method}),env,user,body);
  return {status:response.status,data:await response.json()};
}

let result=await docs(owner,"PUT",{action:"node",studentId:"s1",nodeType:"category",title:"Academic records"});
assert.equal(result.status,200);const root=result.data.id;
result=await docs(owner,"PUT",{action:"node",studentId:"s1",nodeType:"category",parentId:root,title:"Exams"});
assert.equal(result.status,200);const nested=result.data.id;
result=await docs(owner,"PUT",{action:"node",studentId:"s1",nodeType:"link",parentId:nested,title:"Term report",url:"https://drive.google.com/file/d/example/view",description:"Latest report"});
assert.equal(result.status,200);const link=result.data.id;
const assignedDocuments=await docs(teacher1,"GET",{},"?studentId=s1");
assert.equal(assignedDocuments.status,200,"assigned teacher can view the student's document cards");
assert.equal(assignedDocuments.data.student.teacherName,"Teacher One","document detail identifies the assigned teacher by name");
assert.equal((await docs(teacher2,"GET",{},"?studentId=s1")).status,403,"other teachers cannot open an unshared student's cards");
assert.equal((await docs(owner,"PUT",{action:"grantTeacher",studentId:"s1",teacherId:"t2",enabled:true})).status,200);
assert.equal((await docs(teacher2,"GET",{},"?studentId=s1")).status,200,"owner-granted teachers can open the student's cards");
const helperRoster=await docs(helper);
assert.equal(helperRoster.status,200);assert.equal(helperRoster.data.students.length,2,"helpers see the full active academy roster");
assert.equal((await docs(helper,"GET",{},"?teacherId=t2")).data.students.map(student=>student.id).join(","),"s2","helpers can filter student cards by teacher");
assert.equal((await docs({role:"student",studentId:"s1"})).status,403,"students cannot see staff-only document records");
assert.equal((await docs(owner,"PUT",{action:"node",studentId:"s1",nodeType:"link",title:"Unsafe",url:"javascript:alert(1)"})).status,400,"unsafe/non-Drive links are rejected");
assert.equal((await docs(owner,"PUT",{action:"deleteNode",studentId:"s1",id:root})).status,200);
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM sfa_portal_student_document_nodes WHERE id=? OR id=?").get(nested,link).n,0,"deleting a category deletes its nested cards");

result=await data(owner,"exam-reminders","PUT",{action:"save",studentId:"s1",examName:"Midterm",startDate:"2026-12-12",endDate:"2026-12-11"});
assert.equal(result.status,400,"an exam cannot end before it starts");
result=await data(owner,"exam-reminders","PUT",{action:"save",studentId:"s1",examName:"Midterm",startDate:"2026-12-12"});
assert.equal(result.status,200);const reminderId=result.data.id;
assert.equal((await data(teacher1,"exam-reminders")).status,403,"staff cannot view or manage the owner reminder list");
const onboarding=await data(teacher1,"profile","PUT",{values:{currentAddress:"Sialkot"}});
assert.equal(onboarding.data.completed,true,"teacher onboarding requires only self-service details before staff dashboard use");
const attendance=await data(teacher1,"attendance","GET",{},"?date=2026-12-12&teacherId=t1");
assert.equal(attendance.status,200);assert.equal(attendance.data.examReminders[0].id,reminderId,"attendance reads include active reminders for the assigned teacher");
assert.equal((await data(owner,"exam-reminders")).data.reminders.length,1,"owner can review active reminders");
assert.equal((await data(owner,"exam-reminders","PUT",{action:"delete",id:reminderId})).status,200);
assert.equal(db.sqlite.prepare("SELECT action FROM sfa_portal_exam_reminder_audit ORDER BY id DESC LIMIT 1").get().action,"delete","manual reminder deletion is audited");
db.sqlite.prepare(`INSERT INTO sfa_portal_exam_reminders(id,student_id,exam_name,start_date,end_date,note,created_by,updated_by)
  VALUES('expired-default','s1','Old exam','2026-01-01',NULL,'','owner','owner'),('expired-ended','s2','Ended exam','2026-01-01','2026-01-05','','owner','owner')`).run();
await automation.scheduled({scheduledTime:Date.now()},env);
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM sfa_portal_exam_reminders WHERE id IN ('expired-default','expired-ended')").get().n,0,"scheduled expiry cleanup physically removes ended or default-expired reminders");
assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM sfa_portal_exam_reminder_audit WHERE action='expire'").get().n,2,"automatic expiry is recorded in the owner audit feed");

const html=await (await import("node:fs/promises")).readFile(new URL("../worker/src/portal/index.html",import.meta.url),"utf8");
assert.match(html,/\["student_documents", "Student documents"\]/,"student documents are a portal tab");
assert.match(html,/\["exam_reminders", "Exam reminders"\]/,"owner exam reminders have a portal tab");
assert.match(html,/async function renderStudentDocuments\(/,"student documents render as nested card navigation");
assert.match(html,/async function renderExamReminders\(/,"owner has an exam reminder manager");
db.sqlite.close();
console.log("Student-document and exam-reminder checks passed: authorization, nested CRUD, safe links, helper filters, expiry dates, attendance reminders and audit.");
