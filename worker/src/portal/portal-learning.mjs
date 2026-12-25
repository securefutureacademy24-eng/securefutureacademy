import { portalFeatureAllowed, getPortalClasses, getSelectablePortalClasses, portalClasses } from "./portal-academics.mjs";

let learningSchemaReady = false;
const maxFileBytes=1_000_000;
const extensionTypes={
  pdf:"application/pdf",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",txt:"text/plain",
  docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation"
};
const learningSchema=`
CREATE TABLE IF NOT EXISTS sfa_portal_learning_tabs (
  id TEXT PRIMARY KEY,title TEXT NOT NULL,class_name TEXT NOT NULL DEFAULT '*',class_names_json TEXT,active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0,created_by TEXT NOT NULL,parent_id TEXT REFERENCES sfa_portal_learning_tabs(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sfa_portal_learning_items (
  id TEXT PRIMARY KEY,tab_id TEXT NOT NULL REFERENCES sfa_portal_learning_tabs(id) ON DELETE CASCADE,title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',url TEXT,file_name TEXT,file_type TEXT,file_size INTEGER,file_data BLOB,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),created_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sfa_portal_learning_items_tab ON sfa_portal_learning_items(tab_id,active,title COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS sfa_portal_student_document_nodes (
  id TEXT PRIMARY KEY,student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES sfa_portal_student_document_nodes(id) ON DELETE CASCADE,
  node_type TEXT NOT NULL CHECK(node_type IN ('category','link')),title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',url TEXT,
  position INTEGER NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK((node_type='category' AND url IS NULL) OR (node_type='link' AND url IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS sfa_portal_student_document_tree ON sfa_portal_student_document_nodes(student_id,parent_id,position,title COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS sfa_portal_student_document_access (
  student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,teacher_id TEXT NOT NULL REFERENCES sfa_teachers(id) ON DELETE CASCADE,
  granted_by TEXT NOT NULL,granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(student_id,teacher_id)
);
CREATE TABLE IF NOT EXISTS sfa_portal_student_document_audit (
  id INTEGER PRIMARY KEY,student_id TEXT NOT NULL,student_name TEXT NOT NULL,node_id TEXT,action TEXT NOT NULL,resource_title TEXT NOT NULL,
  changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sfa_portal_student_document_audit_recent ON sfa_portal_student_document_audit(changed_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS sfa_portal_messages (
  id TEXT PRIMARY KEY,student_id TEXT NOT NULL REFERENCES sfa_students(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK(sender_role IN ('owner','student')),sender_username TEXT NOT NULL,message_text TEXT NOT NULL DEFAULT '',
  file_name TEXT,file_type TEXT,file_size INTEGER,file_data BLOB,owner_read_at TEXT,student_read_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sfa_portal_messages_thread ON sfa_portal_messages(student_id,id DESC);
CREATE TABLE IF NOT EXISTS sfa_portal_conversation_state (
  student_id TEXT PRIMARY KEY REFERENCES sfa_students(id) ON DELETE CASCADE,archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sfa_portal_conversation_state_archived ON sfa_portal_conversation_state(archived,changed_at DESC);
CREATE TABLE IF NOT EXISTS sfa_portal_conversation_audit (
  id INTEGER PRIMARY KEY,student_id TEXT NOT NULL,action TEXT NOT NULL CHECK(action IN ('archive','restore','reopen')),
  changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS sfa_portal_conversation_audit_student ON sfa_portal_conversation_audit(student_id,id DESC);
`;
const json=(value,status=200,headers={})=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers}});
class LearningError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(message,status)=>{throw new LearningError(message,status);};
const bind=(db,sql,...values)=>db.prepare(sql).bind(...values);
const idFor=prefix=>prefix+"-"+crypto.randomUUID();

async function ensureLearningSchema(db){
  if(learningSchemaReady)return;
  for(const statement of learningSchema.split(";").map(value=>value.trim()).filter(Boolean))await db.prepare(statement).run();
  for(const [name,type] of [["parent_id","TEXT"],["class_names_json","TEXT"]]){
    try{await db.prepare("ALTER TABLE sfa_portal_learning_tabs ADD COLUMN "+name+" "+type).run();}
    catch(error){if(!String(error?.message||"").toLowerCase().includes("duplicate column name"))throw error;}
  }
  learningSchemaReady=true;
}
export async function ensurePortalLearningSchema(db){return ensureLearningSchema(db);}
function cleanText(value,label,max,optional=false){
  const text=typeof value==="string"?value.trim():"";
  if(!text&&optional)return "";
  if(!text||text.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))fail(label+" is required and must be "+max+" characters or fewer.");
  return text;
}
function safeLink(value){
  if(!value)return null;
  if(typeof value!=="string"||value.length>2048)fail("Resource links must be secure https links.");
  let url;try{url=new URL(value);}catch{fail("Resource links must be secure https links.");}
  if(url.protocol!=="https:"||url.username||url.password)fail("Resource links must be secure https links.");
  return url.href;
}
async function classScope(db,value,legacyValue="*"){
  const raw=Array.isArray(value)?value:(typeof value==="string"?[value]:[legacyValue]);
  if(!raw.length)fail("Choose at least one class or select All classes.");
  const activeClasses=new Set((await getSelectablePortalClasses(db)).map(item=>item.className));
  if(raw.some(scope=>typeof scope!=="string"||(scope!=="*"&&!activeClasses.has(scope))))fail("Choose valid academy classes.");
  const classes=[...new Set(raw)];
  if(classes.includes("*"))return {legacy:"*",classes:["*"]};
  return {legacy:classes.length===1?classes[0]:"*",classes};
}
function learningClassNames(tab){
  if(typeof tab.classNamesJson==="string"){
    try{
      const parsed=JSON.parse(tab.classNamesJson);
      if(Array.isArray(parsed)&&parsed.length&&parsed.every(value=>typeof value==="string"&&(value==="*"||portalClasses.includes(value))))return parsed;
    }catch{}
  }
  return [tab.className||"*"];
}
function learningTab(tab){return {...tab,classNames:learningClassNames(tab)};}
function classVisible(alias){
  return "(("+alias+".class_names_json IS NULL AND ("+alias+".class_name='*' OR "+alias+".class_name=?)) OR ("+alias+".class_names_json IS NOT NULL AND EXISTS(SELECT 1 FROM json_each("+alias+".class_names_json) class_scope WHERE class_scope.value='*' OR class_scope.value=?)))";
}
function fileRecord(file){
  if(!file||!file.bytes)fail("Choose a file to upload.");
  const bytes=file.bytes instanceof ArrayBuffer?new Uint8Array(file.bytes):file.bytes instanceof Uint8Array?file.bytes:null;
  if(!bytes||!bytes.byteLength||bytes.byteLength>maxFileBytes)fail("Files must be between 1 byte and 1 MB. For larger books, add a secure https link.");
  const name=typeof file.name==="string"?file.name.split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f]/g,"").trim().slice(0,160):"";
  const extension=name.includes(".")?name.split(".").at(-1).toLowerCase():"";
  const type=extensionTypes[extension];
  if(!name||!type)fail("Upload a PDF, image, text, DOCX, XLSX or PPTX file.");
  const exact=bytes.slice();
  return {name,type,size:bytes.byteLength,bytes:exact};
}
function fileHeaders(name,type,size){
  const safe=name.replace(/["\\\r\n]/g,"_");
  return {"Content-Type":"application/octet-stream","Content-Disposition":"attachment; filename=\""+safe+"\"; filename*=UTF-8''"+encodeURIComponent(name),
    "Content-Length":String(size),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'"};
}
const owner=user=>user.role==="owner";
async function studentRecord(db,user){
  const id=user.studentId;
  if(!id)fail("Student sign-in is not linked to a student record.",403);
  const student=await bind(db,"SELECT id,name,class_name FROM sfa_students WHERE id=? AND active=1",id).first();
  if(!student)fail("This student account is inactive.",403);
  return student;
}
async function listLearning(db,user){
  if(owner(user)){
    const [tabs,items]=await Promise.all([
      bind(db,"SELECT id,title,class_name AS className,class_names_json AS classNamesJson,active,position,parent_id AS parentId,created_at AS createdAt,updated_at AS updatedAt FROM sfa_portal_learning_tabs ORDER BY position,title COLLATE NOCASE").all(),
      bind(db,`SELECT id,tab_id AS tabId,title,description,url,file_name AS fileName,file_type AS fileType,file_size AS fileSize,active,created_at AS createdAt,updated_at AS updatedAt
        FROM sfa_portal_learning_items ORDER BY tab_id,title COLLATE NOCASE`).all()
    ]);
    return {owner:true,tabs:tabs.results.map(learningTab),items:items.results.map(item=>({...item,fileUrl:item.fileName?"/portal/api/learning/file?id="+encodeURIComponent(item.id):null}))};
  }
  if(user.role!=="student"&&user.role!=="teacher")fail("Only teachers, students, and the owner can open learning materials.",403);
  if(!(await portalFeatureAllowed(db,user,"learning")))fail("The owner has disabled learning-material access.",403);
  const student=user.role==="student"?await studentRecord(db,user):null;
  const scope=classVisible("sfa_portal_learning_tabs");
  const visibleTree=student?`WITH RECURSIVE visible(id,title,class_name,class_names_json,parent_id,position) AS (
    SELECT id,title,class_name,class_names_json,parent_id,position FROM sfa_portal_learning_tabs
      WHERE parent_id IS NULL AND active=1 AND ${scope}
    UNION ALL
    SELECT child.id,child.title,child.class_name,child.class_names_json,child.parent_id,child.position FROM sfa_portal_learning_tabs child
      JOIN visible parent ON child.parent_id=parent.id
      WHERE child.active=1 AND ${classVisible("child")}
  ) `:`WITH RECURSIVE visible(id,title,class_name,class_names_json,parent_id,position) AS (
    SELECT id,title,class_name,class_names_json,parent_id,position FROM sfa_portal_learning_tabs WHERE parent_id IS NULL AND active=1
    UNION ALL
    SELECT child.id,child.title,child.class_name,child.class_names_json,child.parent_id,child.position FROM sfa_portal_learning_tabs child
      JOIN visible parent ON child.parent_id=parent.id WHERE child.active=1
  ) `;
  const scopeArgs=student?[student.class_name,student.class_name,student.class_name,student.class_name]:[];
  const [tabs,items]=await Promise.all([
    bind(db,visibleTree+"SELECT id,title,class_name AS className,class_names_json AS classNamesJson,position,parent_id AS parentId FROM visible ORDER BY position,title COLLATE NOCASE",...scopeArgs).all(),
    bind(db,visibleTree+`SELECT r.id,r.tab_id AS tabId,r.title,r.description,r.url,r.file_name AS fileName,r.file_type AS fileType,r.file_size AS fileSize
      FROM sfa_portal_learning_items r JOIN visible t ON t.id=r.tab_id WHERE r.active=1 ORDER BY t.position,t.title COLLATE NOCASE,r.title COLLATE NOCASE`,...scopeArgs).all()
  ]);
  return {owner:false,student:student?{id:student.id,name:student.name,className:student.class_name}:null,tabs:tabs.results.map(learningTab),
    items:items.results.filter(item=>item.url).map(item=>({...item,fileUrl:null}))};
}
async function saveLearning(db,user,body){
  if(!owner(user))fail("Only the owner can manage learning materials.",403);
  const actor=user.username||user.name||"owner";
  if(body.action==="deleteTab"){
    const id=typeof body.id==="string"?body.id.trim():"";
    if(!id||id.length>160)fail("Choose a valid learning section.");
    const current=await bind(db,"SELECT id FROM sfa_portal_learning_tabs WHERE id=?",id).first();
    if(!current)fail("Learning section not found.",404);
    const descendants=await bind(db,`WITH RECURSIVE tree(id,depth) AS (
      SELECT id,0 FROM sfa_portal_learning_tabs WHERE id=? UNION ALL
      SELECT child.id,tree.depth+1 FROM sfa_portal_learning_tabs child JOIN tree ON child.parent_id=tree.id
    ) SELECT id,depth FROM tree ORDER BY depth DESC`,id).all();
    const ids=descendants.results.map(tab=>tab.id),marks=ids.map(()=>"?").join(",");
    const items=await bind(db,"SELECT id FROM sfa_portal_learning_items WHERE tab_id IN ("+marks+") ORDER BY id",...ids).all();
    const statements=[bind(db,"DELETE FROM sfa_portal_learning_items WHERE tab_id IN ("+marks+")",...ids),
      ...descendants.results.map(tab=>bind(db,"DELETE FROM sfa_portal_learning_tabs WHERE id=?",tab.id))];
    const remaining=await bind(db,"SELECT id,parent_id AS parentId FROM sfa_portal_learning_tabs WHERE id NOT IN ("+marks+") ORDER BY parent_id,position,title COLLATE NOCASE",...ids).all();
    const positions=new Map();
    for(const tab of remaining.results){const parentKey=tab.parentId||"",position=(positions.get(parentKey)||0)+1;positions.set(parentKey,position);statements.push(bind(db,"UPDATE sfa_portal_learning_tabs SET position=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",position,tab.id));}
    await db.batch(statements);
    return {deleted:true,id,deletedItems:items.results.length};
  }
  if(body.action==="deleteItem"){
    const id=typeof body.id==="string"?body.id.trim():"";
    if(!id||id.length>160)fail("Choose a valid learning resource.");
    const current=await bind(db,"SELECT id FROM sfa_portal_learning_items WHERE id=?",id).first();
    if(!current)fail("Learning material not found.",404);
    await bind(db,"DELETE FROM sfa_portal_learning_items WHERE id=?",id).run();
    return {deleted:true,id};
  }
  if(body.action==="tab"){
    const title=cleanText(body.title,"Section title",60),scope=await classScope(db,body.classNames,body.className);
    const active=body.active===false?0:1;
    const parentId=typeof body.parentId==="string"&&body.parentId.trim()?body.parentId.trim():null;
    if(parentId){if(parentId.length>160)fail("Choose a valid parent category.");if(!(await bind(db,"SELECT id FROM sfa_portal_learning_tabs WHERE id=?",parentId).first()))fail("Parent category not found.",404);}
    if(typeof body.id==="string"){
      const current=await bind(db,"SELECT id,position FROM sfa_portal_learning_tabs WHERE id=?",body.id).first();
      if(!current)fail("Learning section not found.",404);
      if(parentId){
        if(parentId===body.id)fail("A category cannot be its own parent.");
        const descendant=await bind(db,`WITH RECURSIVE tree(id) AS (
          SELECT id FROM sfa_portal_learning_tabs WHERE id=? UNION ALL
          SELECT child.id FROM sfa_portal_learning_tabs child JOIN tree ON child.parent_id=tree.id
        ) SELECT id FROM tree WHERE id=? LIMIT 1`,body.id,parentId).first();
        if(descendant)fail("A category cannot be moved inside one of its own child categories.");
      }
      const statements=[bind(db,"UPDATE sfa_portal_learning_tabs SET title=?,class_name=?,class_names_json=?,active=?,parent_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",title,scope.legacy,JSON.stringify(scope.classes),active,parentId,body.id)];
      if(body.position!==undefined){
        const position=body.position,max=await bind(db,"SELECT COALESCE(MAX(position),0) AS position FROM sfa_portal_learning_tabs WHERE parent_id IS ?",parentId).first();
        if(!Number.isSafeInteger(position)||position<1||position>max.position)fail("Choose a valid learning-section order.");
        if(position!==current.position){
          const target=await bind(db,"SELECT id FROM sfa_portal_learning_tabs WHERE position=? AND id<>? AND parent_id IS ? ORDER BY title COLLATE NOCASE LIMIT 1",position,body.id,parentId).first();
          if(target)statements.push(bind(db,"UPDATE sfa_portal_learning_tabs SET position=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",current.position,target.id));
          statements.push(bind(db,"UPDATE sfa_portal_learning_tabs SET position=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",position,body.id));
        }
      }
      await db.batch(statements);
      return {saved:true,id:body.id};
    }
    const id=idFor("learning");
    const max=await bind(db,"SELECT COALESCE(MAX(position),0)+1 AS position FROM sfa_portal_learning_tabs WHERE parent_id IS ?",parentId).first();
    await bind(db,"INSERT INTO sfa_portal_learning_tabs(id,title,class_name,class_names_json,active,position,created_by,parent_id) VALUES(?,?,?,?,?,?,?,?)",id,title,scope.legacy,JSON.stringify(scope.classes),active,max.position,actor,parentId).run();
    return {saved:true,id};
  }
  if(body.action==="item"){
    const title=cleanText(body.title,"Material title",120),description=cleanText(body.description,"Description",2000,true),url=safeLink(body.url);
    const active=body.active===false?0:1;
    const tab=await bind(db,"SELECT id FROM sfa_portal_learning_tabs WHERE id=?",body.tabId).first();
    if(!tab)fail("Choose an existing learning section.");
    if(typeof body.id==="string"){
      const previous=await bind(db,"SELECT id FROM sfa_portal_learning_items WHERE id=? AND tab_id=?",body.id,tab.id).first();
      if(!previous)fail("Learning material not found.",404);
      if(!url)fail("Add a secure Drive or other https link. Direct uploads are disabled.");
      await bind(db,"UPDATE sfa_portal_learning_items SET title=?,description=?,url=?,active=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND tab_id=?",title,description,url,active,body.id,tab.id).run();
      return {saved:true,id:body.id};
    }
    if(!url)fail("Add a secure Drive or other https link. Direct uploads are disabled.");
    const id=idFor("resource");
    await bind(db,"INSERT INTO sfa_portal_learning_items(id,tab_id,title,description,url,active,created_by) VALUES(?,?,?,?,?,?,?)",id,tab.id,title,description,url,active,actor).run();
    return {saved:true,id};
  }
  fail("Unknown learning-material action.");
}
async function uploadLearning(db,user,body){
  if(!owner(user))fail("Only the owner can upload learning materials.",403);
  const tab=await bind(db,"SELECT id FROM sfa_portal_learning_tabs WHERE id=?",body.tabId).first();
  if(!tab)fail("Choose an existing learning section.");
  const title=cleanText(body.title,"Material title",120),description=cleanText(body.description,"Description",2000,true),file=fileRecord(body.file);
  const id=idFor("resource"),actor=user.username||user.name||"owner";
  await bind(db,`INSERT INTO sfa_portal_learning_items(id,tab_id,title,description,file_name,file_type,file_size,file_data,created_by)
    VALUES(?,?,?,?,?,?,?,?,?)`,id,tab.id,title,description,file.name,file.type,file.size,file.bytes,actor).run();
  return {saved:true,id};
}
async function getLearningFile(db,user,url){
  const id=url.searchParams.get("id")||"";
  if(id.length>160)fail("The file reference is invalid.");
  const file=await bind(db,`SELECT r.file_name AS name,r.file_type AS type,r.file_size AS size,r.file_data AS data,t.class_name AS className,t.class_names_json AS classNamesJson,t.active AS tabActive,r.active
    FROM sfa_portal_learning_items r JOIN sfa_portal_learning_tabs t ON t.id=r.tab_id WHERE r.id=?`,id).first();
  if(!file?.data)fail("Learning file not found.",404);
  if(!owner(user)){
    if(user.role!=="student")fail("Only the owner and student can download learning files.",403);
    if(!(await portalFeatureAllowed(db,user,"learning")))fail("The owner has disabled learning-material access.",403);
    const student=await studentRecord(db,user);
    if(!file.active)fail("This learning file is not available to your class.",403);
    const visibility=await bind(db,`WITH RECURSIVE chain(id,parent_id,class_name,class_names_json,active) AS (
      SELECT t.id,t.parent_id,t.class_name,t.class_names_json,t.active FROM sfa_portal_learning_items r JOIN sfa_portal_learning_tabs t ON t.id=r.tab_id WHERE r.id=?
      UNION ALL
      SELECT parent.id,parent.parent_id,parent.class_name,parent.class_names_json,parent.active FROM sfa_portal_learning_tabs parent JOIN chain child ON parent.id=child.parent_id
    ) SELECT COUNT(*) AS blocked FROM chain WHERE active<>1
      OR (class_names_json IS NULL AND class_name<>'*' AND class_name<>?)
      OR (class_names_json IS NOT NULL AND NOT EXISTS(SELECT 1 FROM json_each(chain.class_names_json) allowed WHERE allowed.value='*' OR allowed.value=?))`,id,student.class_name,student.class_name).first();
    if(Number(visibility?.blocked||0)>0)fail("This learning file is not available to your class.",403);
  }
  return new Response(file.data,{headers:fileHeaders(file.name,file.type,file.size)});
}
async function conversationList(db,user,params=new URLSearchParams()){
  if(!owner(user))fail("Only the owner can view all student conversations.",403);
  const historyStudentId=params.get("historyStudentId")||"";
  if(historyStudentId){
    if(historyStudentId.length>160)fail("Choose a valid student conversation.");
    const exists=await bind(db,"SELECT id FROM sfa_students WHERE id=?",historyStudentId).first();
    if(!exists)fail("Student not found.",404);
    const audit=await bind(db,"SELECT action,changed_by AS changedBy,changed_at AS changedAt FROM sfa_portal_conversation_audit WHERE student_id=? ORDER BY id DESC LIMIT 100",historyStudentId).all();
    return {studentId:historyStudentId,audit:audit.results};
  }
  const rawPage=Number(params.get("page")||1),page=Number.isSafeInteger(rawPage)&&rawPage>0?rawPage:1;
  if(page>100000)fail("Choose a lower conversation page.");
  const [count,rows]=await Promise.all([bind(db,"SELECT COUNT(DISTINCT student_id) AS total FROM sfa_portal_messages").first(),bind(db,`SELECT s.id AS studentId,s.name,s.class_name AS className,
      COUNT(m.id) AS messageCount,
      SUM(CASE WHEN m.sender_role='student' AND m.owner_read_at IS NULL THEN 1 ELSE 0 END) AS unread,
      MAX(m.id) AS lastId,
      (SELECT message_text FROM sfa_portal_messages x WHERE x.student_id=s.id ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS lastMessage,
      (SELECT created_at FROM sfa_portal_messages x WHERE x.student_id=s.id ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS lastAt
    FROM sfa_students s JOIN sfa_portal_messages m ON m.student_id=s.id
    LEFT JOIN sfa_portal_conversation_state c ON c.student_id=s.id
    GROUP BY s.id ORDER BY lastAt DESC,s.class_name COLLATE NOCASE,s.name COLLATE NOCASE LIMIT 10 OFFSET ?`,(page-1)*10).all()]);
  return {page,pageSize:10,total:count.total,pages:Math.max(1,Math.ceil(count.total/10)),conversations:rows.results.map(row=>({...row,unread:Number(row.unread||0)}))};
}
async function unreadMessageCount(db,user){
  if(owner(user)){
    const row=await bind(db,"SELECT COUNT(*) AS total FROM sfa_portal_messages WHERE sender_role='student' AND owner_read_at IS NULL").first();
    return {unread:Number(row?.total||0)};
  }
  if(user.role!=="student")fail("Only the owner and students can use student conversations.",403);
  if(!(await portalFeatureAllowed(db,user,"conversation")))fail("The owner has disabled student messages.",403);
  const student=await studentRecord(db,user);
  const row=await bind(db,"SELECT COUNT(*) AS total FROM sfa_portal_messages WHERE student_id=? AND sender_role='owner' AND student_read_at IS NULL",student.id).first();
  return {unread:Number(row?.total||0)};
}
async function setConversationArchived(db,user,body){
  if(!owner(user))fail("Only the owner can archive or restore student conversations.",403);
  const studentId=typeof body.studentId==="string"?body.studentId.trim():"";
  if(!studentId||studentId.length>160)fail("Choose a valid student conversation.");
  const student=await bind(db,"SELECT id FROM sfa_students WHERE id=?",studentId).first();
  if(!student)fail("Student not found.",404);
  if(!(await bind(db,"SELECT 1 FROM sfa_portal_messages WHERE student_id=? LIMIT 1",studentId).first()))fail("Conversation not found.",404);
  const action=body.action,archived=action==="archive"?1:action==="restore"?0:null;
  if(archived===null)fail("Choose whether to archive or restore this conversation.");
  const current=await bind(db,"SELECT archived FROM sfa_portal_conversation_state WHERE student_id=?",studentId).first();
  if(Number(current?.archived||0)===archived)return {saved:true,changed:false,archived:Boolean(archived)};
  const actor=user.username||user.name||"owner";
  await db.batch([
    bind(db,`INSERT INTO sfa_portal_conversation_state(student_id,archived,changed_by,changed_at) VALUES(?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(student_id) DO UPDATE SET archived=excluded.archived,changed_by=excluded.changed_by,changed_at=CURRENT_TIMESTAMP`,studentId,archived,actor),
    bind(db,"INSERT INTO sfa_portal_conversation_audit(student_id,action,changed_by) VALUES(?,?,?)",studentId,action,actor)
  ]);
  return {saved:true,changed:true,archived:Boolean(archived)};
}
async function readThread(db,user,url){
  let studentId;
  if(owner(user)){
    studentId=url.searchParams.get("studentId")||"";
    if(studentId.length>160)fail("Choose a valid student conversation.");
    const student=await bind(db,"SELECT id FROM sfa_students WHERE id=?",studentId).first();
    if(!student)fail("Student not found.",404);
  }else{
    if(user.role!=="student")fail("Only the owner and students can use student conversations.",403);
    if(!(await portalFeatureAllowed(db,user,"conversation")))fail("The owner has disabled student messages.",403);
    studentId=(await studentRecord(db,user)).id;
    const requested=url.searchParams.get("studentId");
    if(requested&&requested!==studentId)fail("You can only open your own conversation.",403);
  }
  const rawPage=Number(url.searchParams.get("page")||1),page=Number.isSafeInteger(rawPage)&&rawPage>0?rawPage:1;
  if(page>100000)fail("Choose a lower message-history page.");
  const [count,data]=await Promise.all([bind(db,"SELECT COUNT(*) AS total FROM sfa_portal_messages WHERE student_id=?",studentId).first(),bind(db,`SELECT id,sender_role AS senderRole,sender_username AS senderUsername,message_text AS text,
      owner_read_at AS ownerReadAt,student_read_at AS studentReadAt,created_at AS createdAt
    FROM sfa_portal_messages WHERE student_id=? ORDER BY created_at DESC,id DESC LIMIT 10 OFFSET ?`,studentId,(page-1)*10).all()]);
  const rows=data.results.reverse();
  if(rows.length){
    const ids=rows.map(row=>row.id),marks=ids.map(()=>"?").join(","),now=new Date().toISOString();
    if(owner(user))await bind(db,`UPDATE sfa_portal_messages SET owner_read_at=? WHERE student_id=? AND sender_role='student' AND owner_read_at IS NULL AND id IN (${marks})`,now,studentId,...ids).run();
    else await bind(db,`UPDATE sfa_portal_messages SET student_read_at=? WHERE student_id=? AND sender_role='owner' AND student_read_at IS NULL AND id IN (${marks})`,now,studentId,...ids).run();
  }
  return {studentId,page,pageSize:10,total:count.total,pages:Math.max(1,Math.ceil(count.total/10)),messages:rows};
}
async function sendMessage(db,user,body){
  let studentId;
  if(owner(user)){
    studentId=typeof body.studentId==="string"?body.studentId:"";
    const student=await bind(db,"SELECT id FROM sfa_students WHERE id=?",studentId).first();
    if(!student)fail("Choose a valid student.");
  }else{
    if(user.role!=="student")fail("Only the owner and students can send student messages.",403);
    if(!(await portalFeatureAllowed(db,user,"conversation")))fail("The owner has disabled student messages.",403);
    studentId=(await studentRecord(db,user)).id;
    if(body.studentId&&body.studentId!==studentId)fail("You can only message the academy owner in your own conversation.",403);
  }
  if(body.file)fail("File attachments are not supported. Paste a Drive link in your message instead.",415);
  const text=cleanText(body.text,"Message",4000,true);
  if(!text)fail("Write a message before sending.");
  const senderRole=owner(user)?"owner":"student",sender=user.username||user.name||senderRole,id=idFor("message"),createdAt=new Date().toISOString();
  const statements=[bind(db,`INSERT INTO sfa_portal_messages(id,student_id,sender_role,sender_username,message_text,created_at)
    VALUES(?,?,?,?,?,?)`,id,studentId,senderRole,sender,text,createdAt)];
  if(senderRole==="student")statements.push(
    bind(db,"UPDATE sfa_portal_conversation_state SET archived=0,changed_by=?,changed_at=CURRENT_TIMESTAMP WHERE student_id=? AND archived=1",sender,studentId),
    bind(db,"INSERT INTO sfa_portal_conversation_audit(student_id,action,changed_by) SELECT ?,'reopen',? WHERE changes()>0",studentId,sender)
  );
  await db.batch(statements);
  return {saved:true,id};
}
async function getMessageFile(db,user,url){
  const id=url.searchParams.get("id")||"";
  if(id.length>160)fail("The file reference is invalid.");
  const row=await bind(db,"SELECT student_id AS studentId,file_name AS name,file_type AS type,file_size AS size,file_data AS data FROM sfa_portal_messages WHERE id=?",id).first();
  if(!row?.data)fail("Message file not found.",404);
  if(!owner(user)){
    if(user.role!=="student")fail("Only the owner and conversation participant can download message files.",403);
    if(!(await portalFeatureAllowed(db,user,"conversation")))fail("The owner has disabled student messages.",403);
    if(row.studentId!==user.studentId)fail("You can only download files in your own conversation.",403);
  }
  return new Response(row.data,{headers:fileHeaders(row.name,row.type,row.size)});
}

async function studentDocumentAccess(db,user,studentId){
  if(owner(user))return true;
  if(user.role==="student")return user.studentId===studentId&&await portalFeatureAllowed(db,user,"student_documents");
  if(user.role==="helper")return await portalFeatureAllowed(db,user,"student_documents");
  if(user.role!=="teacher"||!(await portalFeatureAllowed(db,user,"student_documents")))return false;
  return Boolean(await bind(db,`SELECT 1 FROM sfa_students s WHERE s.id=? AND s.active=1 AND
    (s.teacher_id=? OR EXISTS(SELECT 1 FROM sfa_portal_student_document_access a WHERE a.student_id=s.id AND a.teacher_id=?))`,studentId,user.teacherId,user.teacherId).first());
}
function driveLink(value){
  if(typeof value!=="string"||value.length>2048)fail("Add a valid Google Drive or Google Docs link.");
  let url;try{url=new URL(value);}catch{fail("Add a valid Google Drive or Google Docs link.");}
  if(url.protocol!=="https:"||url.username||url.password||! ["drive.google.com","docs.google.com"].includes(url.hostname.toLowerCase()))fail("Document cards must use secure Google Drive or Google Docs links.");
  return url.href;
}
async function listStudentDocuments(db,user,params){
  if(!["owner","teacher","helper","student"].includes(user.role))fail("Student documents are not available to this account.",403);
  if(!owner(user)&&!(await portalFeatureAllowed(db,user,"student_documents")))fail("The owner has disabled student-document access.",403);
  let teacherFilter=params.get("teacherId")||"";
  if(user.role==="teacher"&&teacherFilter&&teacherFilter!==user.teacherId)fail("You can only open your own assigned students.",403);
  if(user.role==="teacher")teacherFilter=user.teacherId;
  const selectedId=params.get("studentId")||"";
  if(user.role==="student"&&selectedId!==user.studentId)fail("Students can open only their own document cards.",403);
  if(selectedId){
    if(selectedId.length>160||!(await studentDocumentAccess(db,user,selectedId)))fail("You do not have access to this student's documents.",403);
    const student=await bind(db,"SELECT s.id,s.name,s.class_name AS className,s.teacher_id AS teacherId,t.name AS teacherName FROM sfa_students s LEFT JOIN sfa_teachers t ON t.id=s.teacher_id WHERE s.id=? AND s.active=1",selectedId).first();
    if(!student)fail("Student not found or inactive.",404);
    const nodes=await bind(db,`SELECT id,student_id AS studentId,parent_id AS parentId,node_type AS nodeType,title,description,url,
      position,active,created_at AS createdAt,updated_at AS updatedAt FROM sfa_portal_student_document_nodes
      WHERE student_id=? AND active=1 ORDER BY parent_id,position,title COLLATE NOCASE`,student.id).all();
    const [teachers,access]=owner(user)?await Promise.all([
      bind(db,"SELECT id,name,active FROM sfa_teachers ORDER BY active DESC,name COLLATE NOCASE").all(),
      bind(db,"SELECT teacher_id AS teacherId FROM sfa_portal_student_document_access WHERE student_id=?",student.id).all()
    ]):[{results:[]},{results:[]}];
    return {owner:owner(user),student,nodes:nodes.results,teachers:teachers.results,documentAccess:access.results.map(item=>item.teacherId)};
  }
  let sql=`SELECT s.id,s.name,s.class_name AS className,s.teacher_id AS teacherId,t.name AS teacherName
    FROM sfa_students s LEFT JOIN sfa_teachers t ON t.id=s.teacher_id WHERE s.active=1`;
  const values=[];
  if(user.role==="teacher"){
    sql+=" AND (s.teacher_id=? OR EXISTS(SELECT 1 FROM sfa_portal_student_document_access a WHERE a.student_id=s.id AND a.teacher_id=?))";
    values.push(user.teacherId,user.teacherId);
  }else if(teacherFilter){
    sql+=" AND s.teacher_id=?";values.push(teacherFilter);
  }
  sql+=" ORDER BY s.class_name COLLATE NOCASE,s.name COLLATE NOCASE";
  const [students,teachers]=await Promise.all([bind(db,sql,...values).all(),user.role==="helper"||owner(user)?bind(db,"SELECT id,name,active FROM sfa_teachers WHERE active=1 ORDER BY name COLLATE NOCASE").all():Promise.resolve({results:[]})]);
  return {owner:owner(user),students:students.results,teachers:teachers.results};
}
async function saveStudentDocument(db,user,body){
  if(!owner(user))fail("Only the owner can manage student document cards and teacher access.",403);
  const actor=user.username||user.name||"owner",studentId=typeof body.studentId==="string"?body.studentId.trim():"";
  if(!studentId||studentId.length>160)fail("Choose a student.");
  const student=await bind(db,"SELECT id,name FROM sfa_students WHERE id=? AND active=1",studentId).first();
  if(!student)fail("Choose an active student.",404);
  if(body.action==="grantTeacher"){
    const teacherId=typeof body.teacherId==="string"?body.teacherId:"",enabled=body.enabled===true;
    const teacher=await bind(db,"SELECT id FROM sfa_teachers WHERE id=? AND active=1",teacherId).first();
    if(!teacher)fail("Choose an active teacher.");
    if(enabled)await bind(db,`INSERT INTO sfa_portal_student_document_access(student_id,teacher_id,granted_by) VALUES(?,?,?)
      ON CONFLICT(student_id,teacher_id) DO UPDATE SET granted_by=excluded.granted_by,granted_at=CURRENT_TIMESTAMP`,student.id,teacher.id,actor).run();
    else await bind(db,"DELETE FROM sfa_portal_student_document_access WHERE student_id=? AND teacher_id=?",student.id,teacher.id).run();
    await bind(db,`INSERT INTO sfa_portal_student_document_audit(student_id,student_name,action,resource_title,changed_by)
      VALUES(?,?,?, ?,?)`,student.id,student.name,enabled?"grant_teacher":"revoke_teacher","Teacher document access",actor).run();
    return {saved:true};
  }
  if(body.action==="deleteNode"){
    const nodeId=typeof body.id==="string"?body.id.trim():"";
    const node=await bind(db,"SELECT id,title,node_type AS nodeType FROM sfa_portal_student_document_nodes WHERE id=? AND student_id=?",nodeId,student.id).first();
    if(!node)fail("That student-document card no longer exists.",404);
    if(node.nodeType==="category")await bind(db,`WITH RECURSIVE tree(id) AS (
      SELECT id FROM sfa_portal_student_document_nodes WHERE id=? AND student_id=?
      UNION ALL SELECT child.id FROM sfa_portal_student_document_nodes child JOIN tree parent ON child.parent_id=parent.id WHERE child.student_id=?
    ) DELETE FROM sfa_portal_student_document_nodes WHERE id IN (SELECT id FROM tree)`,node.id,student.id,student.id).run();
    else await bind(db,"DELETE FROM sfa_portal_student_document_nodes WHERE id=? AND student_id=?",node.id,student.id).run();
    await bind(db,"INSERT INTO sfa_portal_student_document_audit(student_id,student_name,node_id,action,resource_title,changed_by) VALUES(?,?,?,?,?,?)",student.id,student.name,node.id,"delete",node.title,actor).run();
    return {deleted:true};
  }
  if(body.action!=="node")fail("Choose a valid student-document action.");
  const nodeType=body.nodeType;
  if(!["category","link"].includes(nodeType))fail("Choose a category or link card.");
  const title=cleanText(body.title,"Card name",nodeType==="category"?60:120),description=cleanText(body.description,"Description",1000,true);
  const url=nodeType==="link"?driveLink(body.url):null;
  const parentId=typeof body.parentId==="string"&&body.parentId.trim()?body.parentId.trim():null;
  if(parentId){
    const parent=await bind(db,"SELECT id,node_type AS nodeType FROM sfa_portal_student_document_nodes WHERE id=? AND student_id=?",parentId,student.id).first();
    if(!parent||parent.nodeType!=="category")fail("Nested cards must be placed inside an existing category.");
  }
  const id=typeof body.id==="string"&&body.id.trim()?body.id.trim():idFor("student-doc");
  const previous=body.id?await bind(db,"SELECT id,node_type AS nodeType,parent_id AS parentId,position,title FROM sfa_portal_student_document_nodes WHERE id=? AND student_id=?",id,student.id).first():null;
  if(body.id&&!previous)fail("That student-document card no longer exists.",404);
  if(previous&&previous.nodeType!==nodeType)fail("A card cannot change between category and link types.");
  if(parentId===id)fail("A category cannot be placed inside itself.");
  if(previous&&nodeType==="category"&&parentId){
    const descendant=await bind(db,`WITH RECURSIVE tree(id) AS (SELECT id FROM sfa_portal_student_document_nodes WHERE id=? UNION ALL
      SELECT child.id FROM sfa_portal_student_document_nodes child JOIN tree parent ON child.parent_id=parent.id)
      SELECT id FROM tree WHERE id=? LIMIT 1`,id,parentId).first();
    if(descendant)fail("A category cannot be nested inside one of its own child categories.");
  }
  const active=body.active===false?0:1;
  const position=previous?previous.position:Number((await bind(db,"SELECT COALESCE(MAX(position),0)+1 AS next FROM sfa_portal_student_document_nodes WHERE student_id=? AND parent_id IS ?",student.id,parentId).first())?.next||1);
  if(previous)await bind(db,`UPDATE sfa_portal_student_document_nodes SET parent_id=?,title=?,description=?,url=?,position=?,active=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND student_id=?`,parentId,title,description,url,position,active,actor,id,student.id).run();
  else await bind(db,`INSERT INTO sfa_portal_student_document_nodes(id,student_id,parent_id,node_type,title,description,url,position,active,created_by,updated_by)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`,id,student.id,parentId,nodeType,title,description,url,position,active,actor,actor).run();
  await bind(db,`INSERT INTO sfa_portal_student_document_audit(student_id,student_name,node_id,action,resource_title,changed_by)
    VALUES(?,?,?,?,?,?)`,student.id,student.name,id,previous?"edit":"create",title,actor).run();
  return {saved:true,id};
}

export async function handlePortalLearning(request,env,user,body={}){
  const url=new URL(request.url),path=url.pathname,method=request.method;
  if(["/portal/api/learning/file","/portal/api/learning/upload","/portal/api/messages/file"].includes(path))return json({error:"File attachments and uploads are disabled. Add a secure Drive link instead."},410);
  if(!["/portal/api/learning","/portal/api/student-documents","/portal/api/conversations","/portal/api/messages","/portal/api/messages/unread"].includes(path))return null;
  try{
    await ensureLearningSchema(env.DB);
    await getPortalClasses(env.DB);
    if(path==="/portal/api/learning"){
      if(method==="GET")return json(await listLearning(env.DB,user));
      if(method==="PUT")return json(await saveLearning(env.DB,user,body));
    }
    if(path==="/portal/api/student-documents"){
      if(method==="GET")return json(await listStudentDocuments(env.DB,user,url.searchParams));
      if(method==="PUT")return json(await saveStudentDocument(env.DB,user,body));
    }
    if(path==="/portal/api/learning/upload"&&method==="POST")return json(await uploadLearning(env.DB,user,body));
    if(path==="/portal/api/learning/file"&&method==="GET")return await getLearningFile(env.DB,user,url);
    if(path==="/portal/api/conversations"&&method==="GET")return json(await conversationList(env.DB,user,url.searchParams));
    if(path==="/portal/api/conversations"&&method==="PUT")return json(await setConversationArchived(env.DB,user,body));
    if(path==="/portal/api/messages/unread"&&method==="GET")return json(await unreadMessageCount(env.DB,user));
    if(path==="/portal/api/messages"&&method==="GET")return json(await readThread(env.DB,user,url));
    if(path==="/portal/api/messages"&&method==="POST")return json(await sendMessage(env.DB,user,body));
    return json({error:"Method unavailable."},405);
  }catch(error){
    if(error instanceof LearningError)return json({error:error.message},error.status);
    if(error?.message?.includes("UNIQUE constraint failed"))return json({error:"A section or resource with that name already exists."},409);
    console.error("SFA portal learning operation failed",error?.message||"unknown error");
    return json({error:"The portal could not complete this learning or message request. Check the database setup and try again."},500);
  }
}
