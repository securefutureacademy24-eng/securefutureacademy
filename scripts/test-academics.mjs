import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { changeOwnerPassword, handlePortalAuth } from "../worker/src/portal/portal-auth.mjs";
import { handlePortalAcademics } from "../worker/src/portal/portal-academics.mjs";
import { handlePortalData } from "../worker/src/portal/portal-data.mjs";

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
db.exec(`CREATE TABLE sfa_teachers(id TEXT PRIMARY KEY,name TEXT,active INTEGER);
  CREATE TABLE sfa_students(id TEXT PRIMARY KEY,name TEXT,class_name TEXT,teacher_id TEXT,active INTEGER);
  CREATE TABLE sfa_portal_users(username TEXT PRIMARY KEY,name TEXT,role TEXT,teacher_id TEXT,salt TEXT,password_hash TEXT,active INTEGER);
  INSERT INTO sfa_teachers VALUES('t1','Teacher One',1),('t2','Teacher Two',1);
  INSERT INTO sfa_students VALUES('s1','Student One','9th','t1',1),('s2','Student Two','9th','t2',1),('s3','Student Other Subject','9th','t1',1),('s4','Student Lower Class','8','t1',1);`);
const env={DB:db,SFA_OWNER_PASSWORD:"original-owner-password"};
db.rejectExec=true;
const ownerLogin=await handlePortalAuth(new Request("https://portal.test/portal/api/login",{
  method:"POST",headers:{origin:"https://portal.test","content-type":"application/json"},body:JSON.stringify({username:"owner",password:"original-owner-password"})
}),env,async()=>new Response("{}"));
assert.equal(ownerLogin.status,200,"owner can sign in before changing the initial password");
const ownerCookie=ownerLogin.headers.get("Set-Cookie").split(";")[0];
const ownerSession=await handlePortalAuth(new Request("https://portal.test/portal/api/session",{headers:{cookie:ownerCookie}}),env,async()=>new Response("{}"));
assert.equal((await ownerSession.json()).user.role,"owner","owner session can be read after the credential table is created");
const call=async(path,method="GET",user={role:"owner",username:"owner"},body={})=>{
  const request=new Request("https://portal.test/portal/api/"+path,{method});
  const result=await handlePortalAcademics(request,env,user,body);
  assert.ok(result instanceof Response,"expected API response");
  return {status:result.status,data:await result.json()};
};
const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);
const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(yesterday);

let result=await call("owner","PUT",undefined,{action:"subject",name:"Statistics"});
assert.equal(result.status,200);
const subject=(await call("owner")).data.subjects[0];
for(const studentId of ["s1","s2"]) assert.equal((await call("owner","PUT",undefined,{action:"studentSubjects",studentId,subjectIds:[subject.id]})).status,200);
await call("owner","PUT",undefined,{action:"studentSubjects",studentId:"s3",subjectIds:[]});
for(const teacherId of ["t1","t2"]) await call("owner","PUT",undefined,{action:"testPermission",teacherId,enabled:true});

const teacher={role:"teacher",username:"teacher.one",teacherId:"t1"};
let roleAccess=await call("access","GET",teacher);
assert.deepEqual(roleAccess.data.features,{attendance:true,students:true,tests:true},"teacher access is explicit and defaults to attendance, classwise directory and test tab");
const teacherRoster=await handlePortalData(new Request("https://portal.test/portal/api/roster"),env,teacher,{});
const teacherRosterData=await teacherRoster.json();
assert.equal(teacherRosterData.students.length,4,"teacher directory lists students classwise across assigned teachers");
assert.equal(teacherRosterData.teachers.length,2,"classwise directory resolves every assigned teacher name");
await call("owner","PUT",undefined,{action:"tab",role:"teacher",tabId:"students",enabled:false});
roleAccess=await call("access","GET",teacher);
assert.equal(roleAccess.data.features.students,false,"owner can revoke teacher directory permission");
const privateRoster=await handlePortalData(new Request("https://portal.test/portal/api/roster"),env,teacher,{});
assert.equal((await privateRoster.json()).students.length,3,"without directory access a teacher roster stays limited to assigned students");
await call("owner","PUT",undefined,{action:"tab",role:"teacher",tabId:"students",enabled:true});
await call("owner","PUT",undefined,{action:"testPermission",teacherId:"t1",enabled:false});
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",teacher)).status,403,"revoking one teacher does not grant access to another");
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",{role:"teacher",username:"teacher.two",teacherId:"t2"})).status,200,"other permitted teachers retain access");
await call("owner","PUT",undefined,{action:"testPermission",teacherId:"t1",enabled:true});
let listing=await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",teacher);
assert.equal(listing.status,200);
assert.deepEqual(listing.data.students.map(student=>student.id),["s1","s2"],"test roster includes all class students enrolled in the subject");
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",{role:"teacher",username:"unapproved",teacherId:"missing"})).status,403);

let saved=await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:50,marks:[["s1",41],["s2",37]]});
assert.equal(saved.status,200);
saved=await call("tests","PUT",{...teacher,username:"teacher.two",teacherId:"t2"},{date,className:"9th",subjectId:subject.id,totalMarks:50,marks:[["s1",42],["s2",37]]});
assert.equal(saved.status,200,"a second owner-authorized teacher can revise a prior date");
await call("tests","PUT",teacher,{date,className:"9th",subjectId:subject.id,totalMarks:60,marks:[["s1",42],["s2",37]]});
listing=await call("tests?date="+date+"&className=9th&subjectId="+subject.id);
assert.equal(listing.data.marks.s1,42);
assert.ok(listing.data.audit.some(row=>row.studentName==="Student One"&&row.changedBy==="teacher.two"&&row.previousMarks===41&&row.newMarks===42));
assert.ok(listing.data.audit.some(row=>row.studentName==="Test total marks"&&row.previousMarks===50&&row.newMarks===60),"total-mark corrections are audited too");

const ownerReport=await call("tests/report?from="+date+"&to="+date);
assert.equal(ownerReport.status,200);
assert.equal(ownerReport.data.rows.length,2,"owner report returns the saved subject marks");
assert.equal(ownerReport.data.passPercent,40,"pass threshold has an owner-controlled default");
assert.equal((await call("tests/report?from="+date+"&to="+date+"&studentId=s1")).data.rows.length,1,"owner can filter reports to one student");
assert.equal((await call("tests/report?from="+date+"&to="+date+"&className=8%27%20OR%201%3D1--")).status,400,"report filters reject unapproved classes and stay parameterized");
assert.equal((await call("tests/report?from="+date+"&to="+date,"GET",{role:"teacher",username:"teacher.one",teacherId:"t1"})).status,403,"teachers cannot access owner reports");
assert.equal((await call("owner","PUT",undefined,{action:"studentLogin",studentId:"s1",username:"student.one",password:"student-secret-123",active:true})).status,200,"owner can create a student sign-in");
const student={role:"student",username:"student.one",studentId:"s1"};
assert.equal((await call("access","GET",student)).data.features.results,true,"student results access is represented in the role access API");
const studentLogin=await handlePortalAuth(new Request("https://portal.test/portal/api/login",{method:"POST",headers:{origin:"https://portal.test","content-type":"application/json"},body:JSON.stringify({username:"student.one",password:"student-secret-123"})}),env,async()=>new Response("{}"));
assert.equal(studentLogin.status,200,"student can sign in with the owner-created credentials");
assert.deepEqual((await studentLogin.json()).user,{username:"student.one",name:"Student One",role:"student",teacherId:null,studentId:"s1"});
const sessionCookie=studentLogin.headers.get("Set-Cookie").split(";")[0];
const studentSession=await handlePortalAuth(new Request("https://portal.test/portal/api/session",{headers:{cookie:sessionCookie}}),env,async()=>new Response("{}"));
assert.equal((await studentSession.json()).user.studentId,"s1","student session remains scoped to its roster identity");
const studentReport=await call("tests/report?from="+date+"&to="+date, "GET", student);
assert.equal(studentReport.status,200);
assert.deepEqual(studentReport.data.rows.map(row=>row.studentId),["s1"],"student report is restricted to the signed-in student's own marks");
assert.equal((await call("tests/report?from="+date+"&to="+date+"&studentId=s2","GET",student)).status,403,"student cannot request another student's marks");
assert.equal((await call("tests?date="+date+"&className=9th&subjectId="+subject.id,"GET",student)).status,403,"student cannot use the teacher mark-entry endpoint");
assert.equal((await call("owner","PUT",undefined,{action:"passPercent",value:65})).data.passPercent,65,"owner can set the pass threshold");
assert.equal((await call("tests/report?from="+date+"&to="+date,"GET",student)).data.passPercent,65,"student report uses the configured pass threshold");
await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"results",enabled:false});
assert.equal((await call("tests/report?from="+date+"&to="+date,"GET",student)).status,403,"owner can disable student results access");
await call("owner","PUT",undefined,{action:"tab",role:"student",tabId:"results",enabled:true});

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

db.sqlite.close();
console.log("Academic portal checks passed: owner controls, multi-teacher grants, per-student subjects, mark edits, audit and server validation.");
