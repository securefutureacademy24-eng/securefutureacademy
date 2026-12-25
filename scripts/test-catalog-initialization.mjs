import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

// Yield between database calls to model D1's asynchronous requests.
const turn=()=>new Promise(resolve=>setImmediate(resolve));
class Statement {
  constructor(sqlite,sql,args=[]){this.sqlite=sqlite;this.sql=sql;this.args=args;}
  bind(...args){return new Statement(this.sqlite,this.sql,args);}
  async run(){await turn();return this.sqlite.prepare(this.sql).run(...this.args);}
  async all(){await turn();return {results:this.sqlite.prepare(this.sql).all(...this.args)};}
  async first(){await turn();return this.sqlite.prepare(this.sql).get(...this.args)||null;}
}
const sqlite=new DatabaseSync(":memory:");
sqlite.exec("CREATE TABLE sfa_students(id TEXT,class_name TEXT,active INTEGER)");
const db={prepare:sql=>new Statement(sqlite,sql),async batch(statements){
  await turn();
  sqlite.exec("BEGIN");
  try{
    const results=statements.map(s=>sqlite.prepare(s.sql).run(...s.args));
    sqlite.exec("COMMIT");return results;
  }catch(error){sqlite.exec("ROLLBACK");throw error;}
}};
const modules=await Promise.all(Array.from({length:3},(_,i)=>import("../worker/src/portal/portal-academics.mjs?isolate="+i)));
await Promise.all(modules.map(module=>module.getPortalClasses(db)));
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM sfa_portal_classes").get().n,16);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM sfa_portal_subjects").get().n,23);
sqlite.close();
console.log("Concurrent catalog initialization checks passed.");
