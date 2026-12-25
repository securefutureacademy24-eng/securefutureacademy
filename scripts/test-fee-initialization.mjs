import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";

const turn=()=>new Promise(resolve=>setImmediate(resolve));
class Statement {
  constructor(db,sql,args=[]){this.db=db;this.sql=sql;this.args=args;}
  bind(...args){return new Statement(this.db,this.sql,args);}
  async run(){await turn();return this.db.prepare(this.sql).run(...this.args);}
  async all(){await turn();return {results:this.db.prepare(this.sql).all(...this.args)};}
  async first(){await turn();return this.db.prepare(this.sql).get(...this.args)||null;}
}
const sqlite=new DatabaseSync(":memory:");
sqlite.exec("CREATE TABLE sfa_students(id TEXT PRIMARY KEY,name TEXT,active INTEGER); INSERT INTO sfa_students VALUES('s1','Student',1); CREATE TABLE sfa_portal_finance_entries(id TEXT); CREATE TABLE sfa_portal_finance_audit(id TEXT);");
const db={prepare:sql=>new Statement(sqlite,sql),async batch(statements){
  await turn();sqlite.exec("BEGIN");
  try{const result=statements.map(s=>sqlite.prepare(s.sql).run(...s.args));sqlite.exec("COMMIT");return result;}
  catch(error){sqlite.exec("ROLLBACK");throw error;}
}};
const modules=await Promise.all(Array.from({length:4},(_,i)=>import("../worker/src/portal/portal-data.mjs?fee-isolate="+i)));
const request=()=>new Request("https://portal.test/portal/api/finance?historyStudentId=s1");
const results=await Promise.all(modules.map(module=>module.handlePortalData(request(),{DB:db},{role:"owner",username:"owner"},{})));
for(const response of results)assert.equal(response.status,200,"concurrent fee initialization must not fail");
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM sfa_portal_fee_migration_state").get().n,1);
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM sfa_portal_fee_note_migration_state").get().n,1);
sqlite.close();
console.log("Concurrent fee initialization checks passed.");
