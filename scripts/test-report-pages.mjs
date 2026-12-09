import assert from "node:assert/strict";
import fs from "node:fs/promises";

const html=await fs.readFile(new URL("../worker/src/portal/index.html",import.meta.url),"utf8");
const publicPhone=["03095","219898"].join("");
const start=html.indexOf("    function buildAcademicReportPages(data,filters){");
const end=html.indexOf("\n    async function exportAcademicReport",start);
assert.ok(start>=0&&end>start,"report-page builder is present in the portal");
const source=html.slice(start,end).trim();
const asNode=item=>item!=null&&typeof item==="object"?item:item==null?null:String(item);
const make=(tag,props={},...children)=>({tag,props,children:children.flat(Infinity).map(asNode).filter(child=>child!=null),append(...items){this.children.push(...items.flat(Infinity).map(asNode).filter(item=>item!=null));}});
const document={querySelector:()=>({src:"data:image/png;base64,academy-logo"}),createElement:tag=>make(tag)};
const build=new Function("make","document","academyInfo","academySignature","displayDate",`return (${source});`)(
  make,document,{name:"Secure Future Academy",address:"Hadi Town, Defence Road, Sialkot",phone:["03095","219898"].join("")},"data:image/png;base64,signature",value=>value
);
const find=(node,predicate)=>{
  if(!node||typeof node!=="object")return null;
  if(predicate(node))return node;
  for(const child of node.children||[]){const match=find(child,predicate);if(match)return match;}
  return null;
};
const textContent=node=>!node?"":(typeof node==="string"?node:(node.children||[]).map(textContent).join(" "));
const verifyBranding=sheet=>{
  assert.ok(find(sheet,node=>node.tag==="header"&&node.props.class==="academic-report-head"),"every report page has the academy header");
  assert.ok(html.includes("content:'Secure Future Academy ("+publicPhone+")'"),"export styling applies the requested academy text watermark");
  assert.equal(find(sheet,node=>node.tag==="img"&&node.className==="academic-report-watermark"),null,"the academy logo image is not used as a report watermark");
  assert.match(textContent(sheet),/Owner’s Signature/,"every report page has the signature footer");
  assert.match(textContent(sheet),/Hadi Town, Defence Road, Sialkot/,"every report page has the academy address in its footer");
  assert.ok(textContent(sheet).includes(publicPhone),"every report page has the clickable academy WhatsApp number in its footer");
};

const individualRows=Array.from({length:21},(_,index)=>({studentId:"s1",testId:"individual-"+index,date:`2026-01-${String(index+1).padStart(2,"0")}`,
  className:"9th",subjectName:"Mathematics",obtained:index<10?60:40,totalMarks:100,absent:index===20}));
const individual=build({rows:individualRows,tests:[],students:[{id:"s1",name:"Student One",className:"9th"}],passPercent:50},
  {mode:"individual",studentId:"s1",subjectName:"All subjects",from:"2026-01-01",to:"2026-01-21"});
assert.equal(individual.length,3,"individual reports create one page per ten tests");
assert.deepEqual(individual.map(sheet=>find(sheet,node=>node.tag==="tbody").children.length),[10,10,1],"individual pages contain no more than ten tests");
assert.deepEqual(individual.map(sheet=>Boolean(find(sheet,node=>node.props.class==="academic-report-summary"))),[false,false,true],"individual summary appears only on the last page");
for(const page of individual)verifyBranding(page);
const summary=find(individual[2],node=>node.props.class==="academic-report-summary");
assert.match(textContent(summary),/Total tests 21/);
assert.match(textContent(summary),/Passed tests 10/);
assert.match(textContent(summary),/Poor tests 10/);
assert.match(textContent(summary),/Absent \/ missed 1/);

const dates=Array.from({length:7},(_,index)=>`2026-02-${String(index+1).padStart(2,"0")}`);
const classTests=dates.flatMap((date,dateIndex)=>[0,1].map(subjectIndex=>({id:`class-${dateIndex}-${subjectIndex}`,date,className:"9th",subjectName:subjectIndex?"English":"Mathematics",totalMarks:100})));
const classRows=classTests.flatMap((test,index)=>["s1","s2"].map((studentId,studentIndex)=>({studentId,testId:test.id,date:test.date,className:"9th",
  subjectName:test.subjectName,obtained:70-index-studentIndex,totalMarks:100,absent:false})));
const classPages=build({rows:classRows,tests:classTests,students:[{id:"s1",name:"Student One",className:"9th"},{id:"s2",name:"Student Two",className:"9th"},{id:"s3",name:"Student Three",className:"9th"}],passPercent:50},
  {mode:"class",className:"9th",subjectName:"All subjects",from:dates[0],to:dates.at(-1)});
assert.equal(classPages.length,3,"whole-class reports create one page per three test dates");
assert.deepEqual(classPages.map(sheet=>find(sheet,node=>node.tag==="thead").children[0].children.length-1),[3,3,1],"class pages contain no more than three test dates");
for(const page of classPages){
  const body=find(page,node=>node.tag==="tbody");
  assert.equal(body.children.length,3,"class reports include every active student in the class");
  verifyBranding(page);
}

assert.match(html,/@page\{size:A4 portrait/,"PDF printing uses A4 portrait pages");
assert.match(html,/page-break-after:always/,"PDF printing preserves one report page per print page");
assert.match(html,/canvas\.toBlob\(blob=>/,"PNG export encodes each report page as an image");
console.log("Report page checks passed: 10-test individual pagination, three-date class pagination, summary, absent counts, branding, PNG, and PDF.");
