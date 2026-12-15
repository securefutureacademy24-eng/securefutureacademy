import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {notificationSettings} from "../worker/src/portal/portal-notifications.mjs";

const workerConfig = JSON.parse(await fs.readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
assert.ok(workerConfig.triggers?.crons?.includes("*/10 * * * *"),"Worker runs often enough to catch the Pakistan-time reminder slots");

const stored = {value:null};
const db = {
  prepare(sql) {
    return {
      bind(value) { stored.value=value; return this; },
      async run() { return {meta:{changes:1}}; },
      async first() { return stored.value ? {settings_json:stored.value} : null; }
    };
  }
};

const fresh = await notificationSettings({DB:db,SFA_SEND:"live",SFA_START_DATE:"2026-12-01"});
assert.equal(fresh.absences.whatsapp,false,"a fresh database does not start automatic parent WhatsApp sends");
assert.equal(fresh.reminders.whatsapp,false,"a fresh database does not start automatic teacher WhatsApp sends");
assert.equal(fresh.absences.sms,false,"a fresh database does not start automatic parent SMS sends");
assert.equal(fresh.reminders.sms,false,"a fresh database does not start automatic teacher SMS sends");
assert.equal(fresh.absences.draft,true,"manual drafts remain available by default");
assert.equal(fresh.fees.draft,true,"overdue fee drafts are available by default");

stored.value=JSON.stringify({absences:{sms:false,whatsapp:true,draft:true},reminders:{sms:true,whatsapp:false,draft:false}});
const existing = await notificationSettings({DB:db,SFA_SEND:"live",SFA_START_DATE:"2026-12-01"});
assert.equal(existing.absences.whatsapp,false,"legacy automatic WhatsApp switches are forced off");
assert.equal(existing.reminders.sms,false,"legacy SMS switches are forced off");
assert.equal(existing.reminders.draft,false,"an owner's saved draft choice remains disabled");
assert.equal(existing.fees.draft,true,"fee drafts default on when migrating old notification settings");

console.log("Notification configuration checks passed: automation is disabled and editable draft defaults are preserved.");
