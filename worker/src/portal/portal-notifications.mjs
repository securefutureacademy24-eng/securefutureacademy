const notificationKinds = ["absences", "reminders", "fees"];
const notificationDefaults = {
  absences: "Dear Parent, {student} was marked {status} at Secure Future Academy on {date}. Please contact the academy if this is incorrect.",
  reminders: "Dear {teacher}, please submit your Secure Future Academy attendance for {date}. Thank you.",
  fees: "Dear Parent, the fee period {period} for {student} is due. Outstanding periods: {summary}. Please contact Secure Future Academy if you have already paid."
};
const notificationFields = {
  absences: ["student", "status", "date"], reminders: ["teacher", "date"], fees: ["student", "period", "summary"]
};

export async function notificationSettings(env) {
  // Create only the new settings table so existing deployments need no roster reseed.
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS sfa_notification_settings (id INTEGER PRIMARY KEY CHECK(id=1), settings_json TEXT NOT NULL)").run();
  const row = await env.DB.prepare("SELECT settings_json FROM sfa_notification_settings WHERE id=1").first();
  if (row) {
    const stored = JSON.parse(row.settings_json);
    stored.templates = {...notificationDefaults, ...(stored.templates || {})};
    delete stored.templates.weekly;
    stored.weekly = {sms: false, whatsapp: false};
    for(const kind of notificationKinds)stored[kind]={sms:false,whatsapp:false,draft:stored[kind]?.draft!==false};
    return stored;
  }
  return {
    startDate: env.SFA_START_DATE || pakistanTime(Date.now()).day,
    templates: {...notificationDefaults},
    absences: {sms: false, whatsapp: false, draft: true},
    reminders: {sms: false, whatsapp: false, draft: true},
    fees: {sms:false,whatsapp:false,draft:true},
    weekly: {sms: false, whatsapp: false}
  };
}

async function ensureSmsDeviceTables(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS sfa_sms_pair_codes(code_hash TEXT PRIMARY KEY,expires_at INTEGER NOT NULL,used_at INTEGER)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS sfa_sms_pair_attempts(ip_hash TEXT NOT NULL,window_start INTEGER NOT NULL,attempt_count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(ip_hash,window_start))").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS sfa_sms_devices(device_hash TEXT PRIMARY KEY,label TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_seen TEXT)").run();
}

function smsRandomToken(bytes=32) { return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), b=>b.toString(16).padStart(2,"0")).join(""); }

async function handleSmsDevice(request, env, ownerDataHandler) {
  const path=new URL(request.url).pathname;
  if(!path.startsWith("/portal/api/device/")) return null;
  if(!env.DB) return portalJson({error:"Device service unavailable."},503);
  await ensureSmsDeviceTables(env.DB);
  const body=request.method==="POST"?await request.json().catch(()=>({})):{};
  if(path==="/portal/api/device/pair"&&request.method==="POST") {
    const windowStart=Math.floor(Date.now()/600000)*600000;
    const ipHash=await portalDigest(request.headers.get("CF-Connecting-IP")||"unknown");
    await env.DB.prepare("DELETE FROM sfa_sms_pair_attempts WHERE window_start<?").bind(windowStart).run();
    await env.DB.prepare("INSERT INTO sfa_sms_pair_attempts(ip_hash,window_start,attempt_count) VALUES(?,?,1) ON CONFLICT(ip_hash,window_start) DO UPDATE SET attempt_count=attempt_count+1").bind(ipHash,windowStart).run();
    const attempts=await env.DB.prepare("SELECT attempt_count FROM sfa_sms_pair_attempts WHERE ip_hash=? AND window_start=?").bind(ipHash,windowStart).first();
    if(attempts?.attempt_count>20) return portalJson({error:"Too many pairing attempts. Wait ten minutes and create a fresh code."},429);
    const code=String(body.code||"");
    if(!/^\d{8}$/.test(code)) return portalJson({error:"Enter the eight-digit code shown in the owner dashboard."},400);
    const hash=await portalDigest(code);
    const now=Date.now();
    const row=await env.DB.prepare("SELECT code_hash FROM sfa_sms_pair_codes WHERE code_hash=? AND used_at IS NULL AND expires_at>? ").bind(hash,now).first();
    if(!row) return portalJson({error:"Pairing code expired or incorrect. Create a new code in the owner dashboard."},401);
    const token=smsRandomToken();
    const deviceHash=await portalDigest(token);
    const claimed=await env.DB.prepare("UPDATE sfa_sms_pair_codes SET used_at=? WHERE code_hash=? AND used_at IS NULL AND expires_at>?").bind(now,hash,now).run();
    if(!claimed.meta.changes) return portalJson({error:"Pairing code was already used. Create another code."},409);
    await env.DB.prepare("INSERT INTO sfa_sms_devices(device_hash,label,active,last_seen) VALUES(?,?,1,CURRENT_TIMESTAMP)").bind(deviceHash,String(body.label||"Owner Android phone").slice(0,80)).run();
    return portalJson({token});
  }
  const auth=request.headers.get("Authorization")||"";
  const token=/^Bearer ([a-f0-9]{64})$/.exec(auth)?.[1];
  if(!token) return portalJson({error:"Device authentication required."},401);
  const hash=await portalDigest(token);
  const device=await env.DB.prepare("SELECT device_hash FROM sfa_sms_devices WHERE device_hash=? AND active=1").bind(hash).first();
  if(!device) return portalJson({error:"This phone has been disconnected. Pair again from the owner dashboard."},401);
  await env.DB.prepare("UPDATE sfa_sms_devices SET last_seen=CURRENT_TIMESTAMP WHERE device_hash=?").bind(hash).run();
  if(path==="/portal/api/device/drafts"&&request.method==="GET") return notificationDrafts(env,new URL(request.url));
  const deviceRoutes={
    "/portal/api/device/owner/roster":{target:"/portal/api/roster",methods:["GET"]},
    "/portal/api/device/owner/attendance":{target:"/portal/api/attendance",methods:["GET","POST"]},
    "/portal/api/device/owner/finance":{target:"/portal/api/finance",methods:["GET","PUT"]},
    "/portal/api/device/owner/tests":{target:"/portal/api/tests",methods:["GET","PUT"]},
    "/portal/api/device/owner/tests/review":{target:"/portal/api/tests/review",methods:["GET"]},
    "/portal/api/device/owner/teacher-attendance":{target:"/portal/api/teacher-attendance",methods:["GET","PUT"]}
  };
  const deviceRoute=deviceRoutes[path];
  if(deviceRoute){
    if(!ownerDataHandler||!deviceRoute.methods.includes(request.method))return portalJson({error:"Owner action unavailable."},405);
    const target=new URL(request.url);target.pathname=deviceRoute.target;
    const proxied=new Request(target.toString(),{method:request.method,headers:{"Content-Type":"application/json"},...(request.method==="GET"?{}:{body:JSON.stringify(body)})});
    const response=await ownerDataHandler(proxied,env,{role:"owner",username:"paired-owner-app",name:"Owner"},body);
    if(path!=="/portal/api/device/owner/roster"||!response.ok)return response;
    const roster=await response.json();
    return portalJson({teachers:(roster.teachers||[]).map(({id,name,active})=>({id,name,active})),
      students:(roster.students||[]).map(({id,name,class_name,teacher_id,active,section_name})=>({id,name,class_name,teacher_id,active,section_name})),
      classes:roster.classes||[],testClasses:roster.testClasses||[],subjectClasses:roster.subjectClasses||[],sectionParents:roster.sectionParents||[]});
  }
  if(path==="/portal/api/device/disconnect"&&request.method==="POST") {
    await env.DB.prepare("UPDATE sfa_sms_devices SET active=0 WHERE device_hash=? AND active=1").bind(hash).run();
    return portalJson({ok:true});
  }
  if(path==="/portal/api/device/next"&&request.method==="GET") {
    return portalJson({job:null});
  }
  if(path==="/portal/api/device/result"&&request.method==="POST") {
    return portalJson({error:"SMS sending is disabled for this academy app."},410);
  }
  return portalJson({error:"Device endpoint unavailable."},404);
}

function smsConfig(env) {
  const templates = {
    absences: env.SFA_SMS_ABSENCE_TEMPLATE,
    reminders: env.SFA_SMS_REMINDER_TEMPLATE,
  };
  const configured = env.SFA_SMS_PROVIDER === "sim" || env.SFA_SMS_PROVIDER === "sendpk" && Boolean(env.SENDPK_API_KEY?.trim()) && Boolean(env.SFA_SMS_SENDER?.trim());
  return {configured, templates, enabled: configured && env.SFA_SMS_SEND === "live"};
}

function simSmsNumber(value) {
  let number=String(value||"").trim().replace(/[\s().-]/g,"");
  if(/^03\d{9}$/.test(number)) number="+92"+number.slice(1);
  else if(/^3\d{9}$/.test(number)) number="+92"+number;
  else if(/^0092\d{10}$/.test(number)) number="+"+number.slice(2);
  return /^\+[1-9]\d{7,14}$/.test(number)?number:null;
}

function notificationReadiness(env) {
  const wa = portalMessagingConfig(env);
  const sms = smsConfig(env);
  return {
    whatsapp: {configured: wa.configured, available: wa.configured && !wa.sandbox && env.SFA_SEND === "live",
      reason: !wa.configured ? "WhatsApp sender setup required" : wa.sandbox ? "Test sender only" : env.SFA_SEND !== "live" ? "Live WhatsApp activation required after verification and delivery testing" : "Live sender configured"},
    sms: {configured: sms.configured, available: sms.enabled,
      reason: !sms.configured ? "SMS account, approved sender and API key required" : env.SFA_SMS_SEND !== "live" ? "SMS activation required after delivery testing" : "SMS sender configured",
      templates: Object.fromEntries(notificationKinds.map(kind => [kind, env.SFA_SMS_PROVIDER==="sim" || Boolean(sms.templates[kind])]))}
  };
}

async function notificationAllowed(env) {
  if (!env.notificationKind) return true;
  const settings = await notificationSettings(env);
  const channel = env.notificationChannel || "whatsapp";
  if (channel === "draft") return false;
  const ready = notificationReadiness(env);
  return Boolean(settings[env.notificationKind]?.[channel] && ready[channel].available &&
    (channel !== "sms" || ready.sms.templates[env.notificationKind]));
}

function notificationText(settings, kind, values) {
  const template = settings.templates?.[kind] || notificationDefaults[kind];
  return template.replace(/\{(student|teacher|date|status|period|part|summary)\}/g, (token, key) => {
    const index = notificationFields[kind].indexOf(key);
    return index < 0 ? token : String(values[index] ?? "");
  });
}

function notificationArguments(kind, values) {
  if (kind === "absences") return {student:values[0],status:values[1],date:values[2]};
  if (kind === "reminders") return {teacher:values[0],date:values[1]};
  if (kind === "fees") return {student:values[0],period:values[1],summary:values[2]};
  return {period:values[0],part:values[1],summary:values[2]};
}

async function configuredSend(env,id,to,template,values) {
  return env.notificationChannel === "sms"
    ? smsSend(env,to,template,values) : providerSend(env,id,to,template,values);
}

async function smsSend(env, to, template, values, outboundId="") {
  return {state:"disabled",language:"sms",detail:"SMS sending is disabled for this academy."};
  const kind = ({sfa_student_absence: "absences", sfa_attendance_reminder: "reminders", sfa_weekly_report: "weekly"})[template];
  const config = smsConfig(env);
  if (!config.configured || env.SFA_SMS_PROVIDER!=="sim" && !config.templates[kind]) return {state: "not_configured", language: "sms", detail: ""};
  if(env.SFA_SMS_PROVIDER==="sim") {
    const recipient=simSmsNumber(to);
    if(!recipient) return {state:"invalid_recipient",language:"sms",detail:"Use a valid international phone number (Pakistan local numbers are supported)."};
    const settings=await notificationSettings(env);
    const message=notificationText(settings,kind,values);
    const id=String(outboundId||smsRandomToken(12)).replace(/^sms-/,"");
    await ensureSmsDeviceTables(env.DB);
    await env.DB.prepare("INSERT INTO sfa_sms_queue(id,recipient,message,status) VALUES(?,?,?,'queued') ON CONFLICT(id) DO NOTHING").bind(id,recipient,message).run();
    return {state:"queued",providerId:"sim:"+id,language:"sms",detail:""};
  }
  const message = Object.fromEntries(values.map((value, index) => ["value" + (index + 1), value]));
  try {
    const response = await fetch("https://sendpk.com/api/sms.php", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
      body: new URLSearchParams({api_key: env.SENDPK_API_KEY.trim(), sender: env.SFA_SMS_SENDER.trim(),
        mobile: to.replace(/^\+/, ""), template_id: config.templates[kind], message: JSON.stringify(message), format: "plain"})
    });
    const result = (await response.text()).trim();
    const accepted = /^OK\s+ID:\s*([\w-]+)$/i.exec(result);
    if (response.ok && accepted) return {state: "accepted", providerId: "sms:" + accepted[1], language: "sms", detail: ""};
    const code = /^(\d{1,3})(?:\s|$)/.exec(result)?.[1];
    return {state: response.status >= 500 ? "uncertain_" + response.status : code ? "rejected_sms_" + code : "uncertain",
      language: "sms", detail: ""};
  } catch {
    // An ambiguous response may follow acceptance, so retain the send claim.
    return {state: "uncertain", language: "sms", detail: ""};
  }
}

async function absenceRecipients(db, day) {
  await ensureStudentLeaveSchema(db);
  const {results} = await db.prepare(
    "SELECT DISTINCT s.id,s.name,g.phone,g.approved_phone,CASE WHEN l.student_id IS NOT NULL THEN 'L' ELSE 'A' END AS attendanceStatus FROM sfa_submissions a CROSS JOIN json_each(a.marks_json) m " +
    "JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]') AND s.active=1 " +
    "LEFT JOIN sfa_guardians g ON g.student_id=s.id LEFT JOIN sfa_portal_student_leaves l ON l.student_id=s.id AND l.day=a.day " +
    "WHERE a.day=? AND (json_extract(m.value,'$[1]')='A' OR l.student_id IS NOT NULL) ORDER BY s.name,s.id"
  ).bind(day).all();
  return results;
}

async function portalSendAbsences(env, day) {
  const prefix = env.notificationChannel === "sms" ? "sms-" : "";
  let count = 0;
  for (const student of await absenceRecipients(env.DB, day)) {
    if (!student.phone || student.approved_phone !== student.phone) continue;
    const id = "absence-" + day + "-" + student.id;
    if (await env.DB.prepare("SELECT 1 FROM sfa_outbound WHERE message_key=?").bind(prefix + id).first()) continue;
    const templateValues = [student.name, displayDate(day)];
    await sendOnce(env, id, student.phone, "sfa_student_absence", templateValues, async () => {
      if (await closed(env.DB, day)) return false;
      return Boolean(await env.DB.prepare(
        "SELECT 1 FROM sfa_submissions a CROSS JOIN json_each(a.marks_json) m " +
        "JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]') AND s.active=1 " +
        "JOIN sfa_guardians g ON g.student_id=s.id AND g.approved_phone=g.phone " +
        "WHERE a.day=? AND s.id=? AND g.phone=? AND json_extract(m.value,'$[1]')='A'"
      ).bind(day, student.id, student.phone).first());
    }, async () => configuredSend(env,id,student.phone,"sfa_student_absence",templateValues));
    if (++count >= 10) break;
  }
}

async function portalScheduledAttendance() { /* WhatsApp automation and SMS are intentionally disabled. */ }

async function notificationDrafts(env, url) {
  const day = url.searchParams.get("date") || pakistanTime(Date.now()).day;
  const kind = url.searchParams.get("kind") || "absences";
  if (!/^20\d\d-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10) !== day ||
      day > pakistanTime(Date.now()).day || !["absences", "reminders", "fees"].includes(kind)) {
    return portalJson({error: "Choose a valid date and message type."}, 400);
  }
  const settings = await notificationSettings(env);
  if (!settings[kind].draft) return portalJson({drafts: [], reason: "Draft WhatsApp is off for this message type."});
  if (kind !== "fees" && (new Date(day).getUTCDay() === 0 || await closed(env.DB, day))) return portalJson({drafts: [], reason: "This is a closed school day."});
  let recipients;
  if (kind === "absences") recipients = await absenceRecipients(env.DB, day);
  else if(kind==="reminders") {
    const {results} = await env.DB.prepare("SELECT id,name,phone FROM sfa_teachers WHERE active=1 ORDER BY name").all();
    recipients = [];
    for (const teacher of results) if (await eligibleReminder(env.DB, day, teacher.id, teacher.phone)) recipients.push(teacher);
  } else {
    recipients=await feeDraftRecipients(env.DB,day);
  }
  const drafts = [];
  for (const person of recipients) {
    const approved = kind === "reminders" || person.phone && person.approved_phone === person.phone;
    const validPhone = /^\+\d{8,15}$/.test(person.phone || "");
    const text = kind==="fees"?notificationText(settings,kind,[person.name,person.periodLabel,person.summary]):kind==="absences"
      ?notificationText(settings,kind,[person.name,person.attendanceStatus==="L"?"on leave":"absent",displayDate(day)])
      :notificationText(settings, kind, [person.name, displayDate(day)]);
    const key = "absence-" + day + "-" + person.id;
    const {results: sends} = kind === "absences" ? await env.DB.prepare(
      "SELECT message_key,status FROM sfa_outbound WHERE message_key IN (?,?)"
    ).bind(key,"sms-" + key).all() : {results: []};
    drafts.push({id: person.id, name: person.name, phone: person.phone || "", text,
      url: approved && validPhone ? "https://wa.me/" + person.phone.slice(1) + "?text=" + encodeURIComponent(text) : null,
      issue: !validPhone ? "Add a valid guardian WhatsApp number in Students." : !approved
        ? "Save the guardian number in Students to verify it for attendance notices." : "", sends});
  }
  return portalJson({drafts, reason: drafts.length ? "" : kind === "absences"
    ? "No absent students are recorded for this date. Check Reports or confirm attendance was submitted for that day."
    : kind==="reminders"?"No teachers are missing attendance for this date.":"No unpaid fee period has reached its deadline."});
}

async function feeDraftRecipients(db,day){
  await ensureFeeTrackerSchema(db);
  const schedules=(await db.prepare(`SELECT s.id,s.name,fs.cycle_start AS cycleStart,fs.monthly_amount_minor AS amountMinor,
    g.phone,g.approved_phone FROM sfa_students s JOIN sfa_portal_fee_schedules fs ON fs.student_id=s.id AND fs.active=1
    LEFT JOIN sfa_guardians g ON g.student_id=s.id WHERE s.active=1 ORDER BY s.name COLLATE NOCASE`).all()).results;
  const paid=(await db.prepare("SELECT student_id AS studentId,period_start AS periodStart FROM sfa_portal_fee_period_payments").all()).results;
  const paidSet=new Set(paid.map(row=>row.studentId+"|"+row.periodStart)),out=[];
  for(const person of schedules){
    const offset=feeOffsetAt(person.cycleStart,day),due=[];
    for(let n=Math.max(0,offset-119);n<=offset;n++){
      const period=feePeriodFor(person.cycleStart,n);
      if(period.start<=day&&!paidSet.has(person.id+"|"+period.start))due.push({...period,amountMinor:Number(person.amountMinor)});
    }
    if(!due.length)continue;
    const total=due.reduce((sum,item)=>sum+item.amountMinor,0);
    out.push({id:person.id,name:person.name,phone:person.phone||"",approved_phone:person.approved_phone,
      periodLabel:due.map(item=>displayDate(item.start)+" to "+displayDate(item.end)).join(", "),
      summary:due.length+" unpaid period"+(due.length===1?"":"s")+" · PKR "+(total/100).toLocaleString("en-PK",{minimumFractionDigits:2,maximumFractionDigits:2})});
  }
  return out;
}

async function handleNotificationSettings(request, env, body) {
  const url = new URL(request.url);
  if (url.pathname === "/portal/api/messaging/drafts" && request.method === "GET") return notificationDrafts(env, url);
  if (url.pathname !== "/portal/api/messaging/settings" || request.method !== "PUT") return portalJson({error: "Method unavailable."},405);
  const current = await notificationSettings(env);
  const {action} = body || {};
  if (action === "template") {
    const {kind, template} = body || {};
    if (!notificationKinds.includes(kind) || typeof template !== "string" || template.trim().length < 8 || template.length > 1000) {
      return portalJson({error: "Enter a template between 8 and 1,000 characters."},400);
    }
    const allowed = new Set(notificationFields[kind]);
    const placeholders = [...template.matchAll(/\{([^{}]+)\}/g)].map(match => match[1]);
    if (/[{}]/.test(template.replace(/\{[^{}]+\}/g, "")) || placeholders.some(name => !allowed.has(name)) ||
        notificationFields[kind].some(name => !placeholders.includes(name))) {
      return portalJson({error: "Use every listed placeholder exactly in braces and do not add others."},400);
    }
    await env.DB.prepare("INSERT INTO sfa_notification_settings(id,settings_json) VALUES(1,?) ON CONFLICT DO NOTHING")
      .bind(JSON.stringify(current)).run();
    current.templates ||= {...notificationDefaults};
    current.templates[kind] = template.trim();
    await env.DB.prepare("UPDATE sfa_notification_settings SET settings_json=? WHERE id=1")
      .bind(JSON.stringify(current)).run();
    return portalJson({settings: await notificationSettings(env)});
  }
  const {kind, channel, enabled} = body || {};
  if (!notificationKinds.includes(kind) || !Object.hasOwn(current[kind], channel) || typeof enabled !== "boolean") {
    return portalJson({error: "Choose a valid messaging switch."},400);
  }
  if(channel!=="draft")return portalJson({error:"Automatic SMS and WhatsApp sending are disabled. Use editable WhatsApp drafts instead."},409);
  const ready = notificationReadiness(env);
  if (enabled && channel !== "draft" && (!ready[channel].available || channel === "sms" && !ready.sms.templates[kind])) {
    return portalJson({error: channel === "sms" ? "Complete SMS sender, template and activation setup first." : ready.whatsapp.reason},409);
  }
  // Update only the selected switch to preserve simultaneous edits to other channels.
  await env.DB.prepare("INSERT INTO sfa_notification_settings(id,settings_json) VALUES(1,?) ON CONFLICT DO NOTHING")
    .bind(JSON.stringify(current)).run();
  await env.DB.prepare("UPDATE sfa_notification_settings SET settings_json=json_set(settings_json,?,json(?)) WHERE id=1")
    .bind("$." + kind + "." + channel, JSON.stringify(enabled)).run();
  return portalJson({settings: await notificationSettings(env)});
}
