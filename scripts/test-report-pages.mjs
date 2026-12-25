import assert from "node:assert/strict";
import fs from "node:fs/promises";

const html=await fs.readFile(new URL("../worker/src/portal/index.html",import.meta.url),"utf8");
const academics=await fs.readFile(new URL("../worker/src/portal/portal-academics.mjs",import.meta.url),"utf8");
const publicPhone=["03095","219898"].join("");
const start=html.indexOf("    function buildAcademicReportPages(data,filters){");
const end=html.indexOf("\n    async function downloadReportSheetPng",start);
assert.ok(start>=0&&end>start,"report builder is present in the portal");
const source=html.slice(start,end).trim();
const asNode=item=>item!=null&&typeof item==="object"?item:item==null?null:String(item);
const make=(tag,props={},...children)=>({tag,props,children:children.flat(Infinity).map(asNode).filter(child=>child!=null),append(...items){this.children.push(...items.flat(Infinity).map(asNode).filter(item=>item!=null));}});
const document={querySelector:()=>({src:"data:image/png;base64,academy-logo"}),createElement:tag=>make(tag)};
const build=new Function("make","document","academyInfo","displayDate",`return (${source});`)(
  make,document,{name:"Secure Future Academy",address:"Hadi Town, Defence Road, Sialkot",phone:["03095","219898"].join("")},value=>value
);
const find=(node,predicate)=>{
  if(!node||typeof node!=="object")return null;
  if(predicate(node))return node;
  for(const child of node.children||[]){const match=find(child,predicate);if(match)return match;}
  return null;
};
const findAll=(node,predicate)=>!node||typeof node!=="object"?[]:[...(predicate(node)?[node]:[]),...(node.children||[]).flatMap(child=>findAll(child,predicate))];
const textContent=node=>!node?"":(typeof node==="string"?node:(node.children||[]).map(textContent).join(" "));
const verifyBranding=sheet=>{
  assert.ok(find(sheet,node=>node.tag==="header"&&node.props.class==="academic-report-head"),"report includes academy branding");
assert.ok(html.includes("content:'Secure Future Academy ("+publicPhone+")'"),"export style has the academy watermark");
assert.match(html,/academic-report-sheet:before\{[^}]*z-index:3/ ,"the watermark is layered over report text in the preview and export styles");
  assert.match(html,/font-size:42px/,"export watermark is large and visible");
  assert.match(html,/justify-items:center/,"academy logo is centered in the report header");
  assert.equal(find(sheet,node=>node.props?.class==="academic-report-signature"),null,"report does not include a signature");
  assert.doesNotMatch(textContent(sheet),/Last marked by/,"student report has no last-marked-by column");
  assert.match(textContent(sheet),/Hadi Town, Defence Road, Sialkot/,"footer includes the academy address");
  assert.ok(textContent(sheet).includes(publicPhone),"footer includes the academy phone number");
};

const dates=["2026-12-12","2026-12-13","2026-12-14"];
const individualRows=dates.flatMap((date,dateIndex)=>[0,1].map(subjectIndex=>({studentId:"s1",testId:`individual-${dateIndex}-${subjectIndex}`,date,
  className:"10th",subjectName:subjectIndex?"Urdu":"English",obtained:subjectIndex?42:44,totalMarks:50,absent:dateIndex===1&&subjectIndex===1})));
const individual=build({rows:individualRows,tests:[],students:[{id:"s1",name:"Musa Example",className:"10th"}],passPercent:50},
  {mode:"individual",studentId:"s1",subjectName:"All subjects",from:dates[0],to:dates.at(-1)});
assert.equal(individual.length,1,"student report is a single unpaginated report, not ten rows per sheet");
const individualSections=findAll(individual[0],node=>node.props?.class==="academic-report-date-section");
assert.equal(individualSections.length,3,"individual report groups tests under a heading for each date");
assert.match(textContent(individual[0]),/12 December 2026/);
assert.match(textContent(individual[0]),/13 December 2026/);
assert.match(textContent(individual[0]),/14 December 2026/);
assert.match(textContent(individual[0]),/threshold set by the owner: 50%/);
assert.equal(findAll(individual[0],node=>node.tag==="tbody").length,3,"each date has its own test table");
verifyBranding(individual[0]);

const classTests=dates.flatMap((date,dateIndex)=>["English","Mathematics"].map((subjectName,subjectIndex)=>({id:`class-${dateIndex}-${subjectIndex}`,date,className:"10th",subjectName,totalMarks:50})));
const classStudents=[{id:"s1",name:"Musa Example",className:"10th"},{id:"s2",name:"Aisha Example",className:"10th"},{id:"s3",name:"Hassan Example",className:"10th"}];
const classRows=classTests.flatMap((test,index)=>classStudents.map((student,studentIndex)=>({studentId:student.id,testId:test.id,date:test.date,className:"10th",
  subjectName:test.subjectName,obtained:40-index-studentIndex,totalMarks:50,absent:(test.date===dates[1]&&student.id==="s2")||(test.date===dates[2]&&student.id==="s3")})));
const classReport=build({rows:classRows,tests:classTests,students:classStudents,attendance:[
  {studentId:"s1",date:dates[0],status:"Present"},{studentId:"s2",date:dates[1],status:"Absent"},{studentId:"s3",date:dates[2],status:"Leave"}
],passPercent:50},
  {mode:"class",className:"10th",subjectName:"All subjects",from:dates[0],to:dates.at(-1)});
assert.equal(classReport.length,1,"class report is not split into arbitrary three-date pages");
const classSections=findAll(classReport[0],node=>node.props?.class==="academic-report-date-section");
assert.equal(classSections.length,3,"class report groups its table beneath each date");
assert.match(textContent(classReport[0]),/Absent/);
assert.match(textContent(classReport[0]),/Absent/);
assert.doesNotMatch(textContent(classReport[0]),/Attendance/,"whole-class test reports do not include an attendance column or totals");
verifyBranding(classReport[0]);

const secondClassReport=build({rows:classRows.map(row=>({...row,className:"9th"})),tests:classTests.map(test=>({...test,className:"9th"})),students:classStudents.map(student=>({...student,className:"9th"})),attendance:[],passPercent:50},
  {mode:"class",className:"9th",subjectName:"All subjects",from:dates[0],to:dates.at(-1)});
const multiClassPdfSheets=[...classReport,...secondClassReport];
assert.equal(multiClassPdfSheets.length,2,"multiple selected class reports become separate sheets in one PDF export");
assert.match(textContent(multiClassPdfSheets[0]),/Class: 10th/);
assert.match(textContent(multiClassPdfSheets[1]),/Class: 9th/);
assert.match(html,/Choose one or more classes/ ,"owner can select several classes for the combined whole-class PDF");
assert.match(html,/Promise\.all\(selectedClasses\.map\(loadClass\)\)/,"combined class export loads each selected class report");

const anonymousClass=build({rows:[],tests:[],students:[],classReportSummaries:[
  {id:"t1",date:dates[0],subjectName:"English",participants:8,averagePercent:68,passed:6,belowThreshold:2,absent:0}
],classAttendanceSummary:[{date:dates[0],present:7,absent:1,leave:0}],passPercent:50},
  {mode:"class-summary",className:"10th",subjectName:"All subjects",from:dates[0],to:dates[0]});
assert.equal(anonymousClass.length,1,"student can download an enabled anonymous class report");
assert.match(textContent(anonymousClass[0]),/Classmate names and individual marks are private/);
assert.doesNotMatch(textContent(anonymousClass[0]),/Musa Example|Aisha Example/);
verifyBranding(anonymousClass[0]);

assert.match(html,/@page\{size:A4 portrait/,"PDF print uses A4 portrait");
assert.match(html,/page-break-after:always/,"PDF report breaks between separate reports");
assert.match(html,/Download my student report PDF/,"student can print/save a PDF report");
assert.match(html,/function renderAssignedTeacherReports/,"assigned teachers have a report view");
assert.match(academics,/if\(teacherId\) \{ filters\.push\("s\.teacher_id=\?"\)/,"teacher and owner teacher filters are enforced by the report query");
assert.match(academics,/EXISTS\(SELECT 1 FROM sfa_portal_test_submissions submitted WHERE submitted\.test_id=t\.id\)/,"test reports include only submitted test lists");
assert.match(academics,/span > 29\) academicFail\("Test reports are limited to 30 days/,"test report API caps explicit ranges at 30 days");
assert.match(academics,/requestedFrom\?validDate\(requestedFrom\):defaultFrom/,"test report API defaults empty date filters to the latest 30 days");
assert.doesNotMatch(html,/All-time report/,"test report screens do not offer an unbounded all-time export");
assert.match(html,/eligibleStudentRows=state\.roster\.students\.filter\(item=>item\.active&&\(ownerView\|\|item\.teacher_id===state\.user\.teacherId\)&&reportClassNames\.includes\(item\.class_name\)\)/,"student report choices are restricted to active test-session students");
assert.match(html,/Choose a class or teacher, then select a student/,"test report filters require a class or teacher before a student can be selected");
assert.match(html,/action:"student-attendance-report"/,"owner attendance reports load through their dedicated endpoint");
assert.match(html,/action:"missing-attendance",date:missingDate\.value/,"missed attendance can be filtered by one date");
assert.match(html,/latest 30 days/,"attendance reports explain the default 30-day window");
assert.match(html,/button\("Download PNG"/,"attendance and test reports can be downloaded as PNG images");
assert.match(html,/\.report-preview-list,\.attendance-report-preview\{display:none!important\}/,"mobile report views hide previews and keep download controls visible");
assert.doesNotMatch(html,/submittedPanel=isOwner\(\)\?make\("section"/,"the redundant submitted-marks tab is removed from test entry");
assert.match(html,/row\.status==="blank"\?"Not entered"/,"blank submitted test entries remain distinct from missed or poor scores");
console.log("Report checks passed: submitted-only tests, class/teacher-scoped student filters, date-grouped output, no attendance column, missed absent/leave tests, 30-day attendance reports, anonymous summaries, watermark layering, branding and PDF output.");
