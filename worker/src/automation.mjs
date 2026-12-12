const encoder = new TextEncoder();

export default {
  async scheduled(controller, env) {
    await scheduledAttendance(controller, env);
  },
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/" && request.method === "GET") {
      return new Response("Secure Future Academy test receiver");
    }
    if (path !== "/ycloud") return new Response(null, { status: 404 });
    if (request.method !== "POST") return new Response(null, { status: 405 });
    if (!env.YCLOUD_WEBHOOK_SECRET) return new Response(null, { status: 503 });

    const fields = new URLSearchParams(
      (request.headers.get("YCloud-Signature") || "").replaceAll(",", "&")
    );
    const timestamp = fields.get("t") || "";
    const signature = fields.get("s") || "";
    if (!/^\d{10}$/.test(timestamp) || !/^[a-f\d]{64}$/i.test(signature) ||
        Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
      return new Response(null, { status: 401 });
    }

    const body = await request.text();
    const key = await crypto.subtle.importKey(
      "raw", encoder.encode(env.YCLOUD_WEBHOOK_SECRET),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
    );
    const signatureBytes = Uint8Array.from(signature.match(/../g), byte => parseInt(byte, 16));
    const valid = await crypto.subtle.verify(
      "HMAC", key, signatureBytes, encoder.encode(timestamp + "." + body)
    );
    if (!valid) return new Response(null, { status: 401 });

    let event;
    try {
      event = JSON.parse(body);
    } catch {
      return new Response(null, { status: 400 });
    }
    const message = event?.whatsappInboundMessage;
    if (event?.type === "whatsapp.inbound_message.received") {
      try {
        if (!(await ownerDeliveryCheck(message, env)) &&
            !(await ownerBillingCheck(message, env)) &&
            !(await ownerOutboundTest(message, env, event)) &&
            !(await ownerCommand(message, env, event.createTime))) {
          await receiveAttendance(message, env);
        }
      } catch {
        console.error("Attendance receiver failed: check the DB binding and roster setup");
        return new Response(null, { status: 500 });
      }
    }

    if (event?.type === "whatsapp.inbound_message.received" &&
        message?.type === "text" &&
        typeof message.text?.body === "string" && canonical(message.text.body) === "sfa webhook test") {
      console.log("Verified SFA webhook test received");
    }
    return new Response(null, { status: 204 });
  }
};


const canonical = text => text.trim().replace(/\s+/g, " ").toLowerCase();
const fullMonths = ["january","february","march","april","may","june","july","august","september","october","november","december"];
const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];

function parseDate(line) {
  const parts = /^Date:\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/i.exec(line || "");
  if (!parts) return null;
  const [, dayText, monthText, yearText] = parts;
  const month = months.indexOf(monthText.toLowerCase().slice(0, 3));
  if (monthText.length !== 3 && monthText.toLowerCase() !== fullMonths[month]) return null;
  const day = Number(dayText);
  const year = Number(yearText);
  if (month < 0 || year < 2000) return null;
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCDate() !== day || date.getUTCMonth() !== month || date.getUTCDay() === 0) return null;
  return date.toISOString().slice(0, 10);
}

async function receiveAttendance(message, env) {
  const db = env.DB;
  if (message?.to !== configuredE164(env.SFA_ACADEMY_NUMBER) || message.type !== "text" ||
      typeof message.text?.body !== "string" || typeof message.from !== "string") return;
  const text = message.text.body.trim();
  const delegated = /^For:/i.test(text);
  if (!delegated && !/^Date:/i.test(text)) return;
  if (!db) throw new Error("Missing DB binding");

  const phone = "+" + message.from.replace(/\D/g, "");
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const teacher = delegated
    ? await db.prepare(
      "SELECT id, name FROM sfa_teachers WHERE lower(name) = ? AND active = 1 " +
      "AND EXISTS (SELECT 1 FROM sfa_helpers WHERE phone = ? AND active = 1)"
    ).bind(canonical(lines.shift().slice(4)), phone).first()
    : await db.prepare(
      "SELECT id, name FROM sfa_teachers WHERE phone = ? AND active = 1"
    ).bind(phone).first();
  if (!teacher) return;
  const date = parseDate(lines.shift());
  const header = lines.shift();
  if (!date || !/^Attendance:?$/i.test(header || "")) {
    console.info("Attendance rejected: check date and Attendance heading (" + teacher.name + ")");
    return;
  }

  if (await closed(db, date)) {
    console.info("Attendance skipped: date is closed");
    return;
  }
  const { results: students } = await db.prepare(
    "SELECT id, name, class_name FROM sfa_students WHERE teacher_id = ? AND active = 1 ORDER BY id"
  ).bind(teacher.id).all();
  const groups = new Map();
  for (const student of students) {
    const group = canonical(student.class_name);
    if (!groups.has(group)) groups.set(group, new Map());
    const byName = groups.get(group);
    const name = canonical(student.name);
    if (byName.has(name)) throw new Error("Ambiguous roster");
    byName.set(name, student.id);
  }
  let group;
  const marks = new Map();
  for (const original of lines) {
    const line = original.replace(/\*/g, "").trim();
    const heading = canonical(line.replace(/:$/, ""));
    if (groups.has(heading)) {
      group = groups.get(heading);
      continue;
    }
    const entry = /^(?:\d+\.\s*)?(.+?)(?:\s*:\s*|\s+)([PA🅿🅰])\uFE0F?$/iu.exec(line);
    const id = entry && group?.get(canonical(entry[1]));
    if (!id || marks.has(id)) {
      console.info("Attendance rejected: unmatched or repeated student (" + teacher.name + ")");
      return;
    }
    marks.set(id, ["P", "🅿"].includes(entry[2].toUpperCase()) ? "P" : "A");
  }
  if (!students.length || marks.size !== students.length) {
    console.info("Attendance rejected: " + marks.size + " of " + students.length + " marks (" + teacher.name + ")");
    return;
  }

  const savedMarks = JSON.stringify(students.map(student => [student.id, marks.get(student.id)]));
  await db.prepare(
    "INSERT INTO sfa_submissions (day, teacher_id, marks_json, submitted_by_helper) " +
    "VALUES (?, ?, ?, ?) ON CONFLICT (day, teacher_id) DO NOTHING"
  ).bind(date, teacher.id, savedMarks, delegated ? 1 : 0).run();
  const saved = await db.prepare(
    "SELECT marks_json FROM sfa_submissions WHERE day = ? AND teacher_id = ?"
  ).bind(date, teacher.id).first();
  if (!saved) throw new Error("Attendance read-back failed");
  if (saved.marks_json !== savedMarks) {
    console.info("Attendance flagged: different marks already saved for " + date + " (" + teacher.name + ")");
    return;
  }
  const absent = [...marks.values()].filter(mark => mark === "A").length;
  console.info("Attendance saved: " + teacher.name + ", " + marks.size + " marks, " + absent + " absent" +
    (delegated ? " (submitted by helper)" : ""));
}

function configuredE164(value) {
  return typeof value === "string" && /^\+[1-9]\d{7,14}$/.test(value) ? value : "";
}
const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC", day: "numeric", month: "long", year: "numeric"
});
const ycloudUrl = "https://api.ycloud.com/v2/whatsapp/messages/sendDirectly";

function pakistanTime(ms) {
  const time = new Date(ms + 5 * 60 * 60 * 1000);
  return { day: time.toISOString().slice(0, 10), weekday: time.getUTCDay(),
    minutes: time.getUTCHours() * 60 + time.getUTCMinutes() };
}

function displayDate(day) {
  return dateFormatter.format(new Date(day + "T00:00:00Z"));
}

function offsetDay(day, offset) {
  return new Date(Date.parse(day + "T00:00:00Z") + offset * 86_400_000).toISOString().slice(0, 10);
}

async function ownerCommand(message, env, eventTime) {
  const db = env.DB;
  if (message?.from !== configuredE164(env.SFA_OWNER_NUMBER) ||
      message.to !== configuredE164(env.SFA_ACADEMY_NUMBER) || message.type !== "text" ||
      typeof message.text?.body !== "string") return false;
  const match = /^(CLOSE|REOPEN|STOP)\s+(.+)$/i.exec(message.text.body.trim());
  if (!match) return false;
  const [ , actionText, argument ] = match;
  const action = actionText.toUpperCase();
  const timestamp = Date.parse(message.sendTime || eventTime || "");
  if (!Number.isFinite(timestamp)) return true;
  const current = pakistanTime(timestamp);
  let day = current.day;
  let target = "*";
  let enabled = 1;
  if (action === "STOP") {
    if (canonical(argument) === "all") target = "all";
    else {
      const teacher = await db.prepare(
        "SELECT id FROM sfa_teachers WHERE lower(name) = ? AND active = 1"
      ).bind(canonical(argument)).first();
      target = teacher?.id;
    }
  } else {
    day = parseDate("Date: " + argument);
    enabled = action === "CLOSE" ? 1 : 0;
  }
  if (!day || !target || day < current.day || (action === "STOP" && current.weekday === 0)) {
    console.info("SFA owner command rejected: check teaching date or teacher name");
    return true;
  }
  const result = await db.prepare(
    "INSERT INTO sfa_day_controls (day,target,enabled,changed_at) VALUES (?,?,?,?) " +
    "ON CONFLICT (day,target) DO UPDATE SET enabled=excluded.enabled, changed_at=excluded.changed_at " +
    "WHERE excluded.changed_at > sfa_day_controls.changed_at"
  ).bind(day, target, enabled, new Date(timestamp).toISOString()).run();
  if (result.meta.changes) console.info("SFA owner command applied: " + action + " " + day + " " + target);
  return true;
}

async function sendOnce(env, id, to, template, values, guard = async () => true) {
  const academyNumber = configuredE164(env.SFA_ACADEMY_NUMBER);
  if (!academyNumber || !/^\+\d{8,15}$/.test(to) || !(await guard())) return;
  const db = env.DB;
  const claimed = await db.prepare(
    "INSERT INTO sfa_outbound (message_key,status) VALUES (?, 'sending') ON CONFLICT DO NOTHING"
  ).bind(id).run();
  if (!claimed.meta.changes) return;
  if (!(await guard())) {
    await db.prepare("DELETE FROM sfa_outbound WHERE message_key = ? AND status = 'sending'").bind(id).run();
    return;
  }
  let state = "uncertain";
  const language = env.SFA_TEMPLATE_LANGUAGE === "en_GB" ? "en_GB" : "en_US";
  let providerId = null;
  let detail = "";
  try {
    const response = await fetch(ycloudUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": env.YCLOUD_API_KEY.trim() },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        from: configuredE164(env.SFA_ACADEMY_NUMBER), to, externalId: id, type: "template",
        template: {
          name: template, language: { code: language, policy: "deterministic" },
          components: [{ type: "body", parameters: values.map(text => ({ type: "text", text })) }]
        }
      })
    });
    const payload = await response.json().catch(() => null);
    if (response.ok) {
      providerId = payload?.id || null;
      state = String(payload?.status || "").toLowerCase() === "failed"
        ? "failed" : providerId ? "accepted" : "uncertain";
    } else {
      state = response.status < 500 ? "rejected_" + response.status : "uncertain_" + response.status;
    }
    const error = payload?.error;
    const codes = [error?.code, error?.whatsappApiError?.code, error?.whatsappApiError?.error_subcode,
      payload?.errorCode, payload?.whatsappApiError?.code];
    const safeCodes = codes.map(code => String(code ?? "")).filter(code => /^[A-Z_0-9]{1,80}$/.test(code));
    if (safeCodes.length) detail = " codes=" + [...new Set(safeCodes)].join(",");
  } catch {
    // A timeout can occur after acceptance. Keep the claim to prevent duplicate delivery.
  }
  await db.prepare("UPDATE sfa_outbound SET status = ?, provider_id = ? WHERE message_key = ?")
    .bind(state, providerId, id).run();
  if (state !== "accepted") console.error("SFA outbound needs review: " + template + " (" + language + ") " + state + detail + " [" + id + "]");
}

async function closed(db, day) {
  return Boolean(await db.prepare("SELECT 1 FROM sfa_day_controls WHERE day=? AND target='*' AND enabled=1")
    .bind(day).first());
}

async function eligibleReminder(db, day, id, number) {
  return Boolean(await db.prepare(
    "SELECT 1 FROM sfa_teachers t WHERE t.id=? AND t.phone=? AND t.active=1 " +
    "AND EXISTS (SELECT 1 FROM sfa_students s WHERE s.teacher_id=t.id AND s.active=1) " +
    "AND NOT EXISTS (SELECT 1 FROM sfa_submissions s WHERE s.day=? AND s.teacher_id=t.id) " +
    "AND NOT EXISTS (SELECT 1 FROM sfa_day_controls c WHERE c.day=? AND c.enabled=1 AND c.target IN ('*','all',t.id))"
  ).bind(id, number, day, day).first());
}

async function sendReminders(env, day, minutes) {
  if (minutes < 990 || (minutes - 990) % 20 !== 0) return;
  const { results } = await env.DB.prepare("SELECT id,name,phone FROM sfa_teachers WHERE active=1").all();
  for (const teacher of results) {
    await sendOnce(env, "reminder-" + day + "-" + minutes + "-" + teacher.id, teacher.phone,
      "sfa_attendance_reminder", [teacher.name, displayDate(day)],
      () => eligibleReminder(env.DB, day, teacher.id, teacher.phone));
    if (minutes === 990) {
      const ownerId = "owner-missed-" + day + "-" + teacher.id;
      const values = [teacher.name, displayDate(day)];
      await sendOnce(env, ownerId, configuredE164(env.SFA_OWNER_NUMBER), "sfa_attendance_reminder", values,
        () => eligibleReminder(env.DB, day, teacher.id, teacher.phone));
    }
  }
}

async function sendAbsences(env, day) {
  const db = env.DB;
  const { results } = await db.prepare(
    "SELECT DISTINCT s.id,s.name,g.phone FROM sfa_submissions a CROSS JOIN json_each(a.marks_json) m " +
    "JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]') AND s.active=1 " +
    "JOIN sfa_guardians g ON g.student_id=s.id AND g.approved_phone=g.phone " +
    "WHERE a.day=? AND json_extract(m.value,'$[1]')='A' " +
    "AND NOT EXISTS (SELECT 1 FROM sfa_outbound o WHERE o.message_key='absence-' || a.day || '-' || s.id) " +
    "ORDER BY s.id LIMIT 10"
  ).bind(day).all();
  for (const student of results) {
    await sendOnce(env, "absence-" + day + "-" + student.id, student.phone, "sfa_student_absence",
      [student.name, displayDate(day)], async () => !(await closed(db, day)) && Boolean(
        await db.prepare("SELECT 1 FROM sfa_guardians WHERE student_id=? AND phone=? AND approved_phone=phone")
          .bind(student.id, student.phone).first()
      ));
  }
}

async function scheduledAttendance(controller, env) {
  const {day, weekday, minutes} = pakistanTime(controller.scheduledTime);
  await expireExamReminders(env.DB,day);
  if (env.SFA_SEND !== "live" || !env.YCLOUD_API_KEY || !/^\d{4}-\d{2}-\d{2}$/.test(env.SFA_START_DATE || "")) return;
  // Ignore significantly delayed triggers so a stale reminder cannot arrive out of order.
  if (Date.now() - controller.scheduledTime > 5 * 60 * 1000 || day < env.SFA_START_DATE) return;
  if (weekday === 0) return;
  if (await closed(env.DB, day)) return;
  await sendReminders(env, day, minutes);
  await sendAbsences(env, day);
}

async function expireExamReminders(db,todayValue){
  try{
    const exists=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sfa_portal_exam_reminders'").first();
    if(!exists)return;
    await db.prepare(`INSERT INTO sfa_portal_exam_reminder_audit(reminder_id,student_id,student_name,exam_name,action,changed_by)
      SELECT r.id,r.student_id,COALESCE(s.name,'Former student'),r.exam_name,'expire','system'
      FROM sfa_portal_exam_reminders r LEFT JOIN sfa_students s ON s.id=r.student_id
      WHERE COALESCE(r.end_date,date(r.start_date,'+30 day'))<?`).bind(todayValue).run();
    await db.prepare("DELETE FROM sfa_portal_exam_reminders WHERE COALESCE(end_date,date(start_date,'+30 day'))<?").bind(todayValue).run();
  }catch(error){
    console.error("SFA exam reminder expiry cleanup failed",String(error?.message||"database error").slice(0,180));
  }
}

async function ownerOutboundTest(message, env, event) {
  if (message?.from !== configuredE164(env.SFA_OWNER_NUMBER) ||
      message.to !== configuredE164(env.SFA_ACADEMY_NUMBER) || message.type !== "text" ||
      typeof message.text?.body !== "string" || canonical(message.text.body) !== "test outbound") return false;
  if (!env.YCLOUD_API_KEY || !event.id) {
    console.info("SFA outbound test needs the YCloud API key and a live event ID");
    return true;
  }
  const { day } = pakistanTime(Date.now());
  const date = displayDate(day);
  const samples = [
    ["sfa_attendance_reminder", ["Sample Teacher", date]],
    ["sfa_student_absence", ["Sample Student", date]]
  ];
  for (const [i, [template, values]] of samples.entries()) {
    await sendOnce(env, "test-" + event.id + "-" + i, configuredE164(env.SFA_OWNER_NUMBER), template, values);
  }
  console.info("SFA outbound test finished: check the owner WhatsApp and outbound status");
  return true;
}


async function billingLookup(path, key, label, prefix = "SFA billing ") {
  try {
    const response = await fetch("https://api.ycloud.com/v2/" + path, {
      headers: { Accept: "application/json", "X-API-Key": key },
      signal: AbortSignal.timeout(8000),
      redirect: "manual"
    });
    if (response.status >= 300 && response.status < 400) {
      console.info(prefix + label + ": YCloud redirect HTTP " + response.status);
      return null;
    }
    const payload = await response.json().catch(() => null);
    if (response.ok && payload && typeof payload === "object") return payload;
    const code = billingCode(payload?.error?.code);
    console.info(prefix + label + ": HTTP " + response.status + " " + code);
  } catch (error) {
    const message = typeof error?.message === "string" ? error.message : "";
    let cause = "request_failed";
    if (error?.name === "TimeoutError" || error?.name === "AbortError") cause = "timeout";
    else if (/header|ByteString/i.test(message)) cause = "invalid_header";
    else if (/dns|resolve host/i.test(message)) cause = "dns_error";
    else if (/\btls\b|certificate|ssl/i.test(message)) cause = "tls_error";
    else if (/network|fetch failed|connection/i.test(message)) cause = "network_error";
    console.info(prefix + label + ": " + billingCode(error?.name) + " " + cause);
  }
  return null;
}

function billingCode(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value)
    ? value : "not_returned";
}

async function ownerBillingCheck(message, env) {
  if (message?.from !== configuredE164(env.SFA_OWNER_NUMBER) ||
      message.to !== configuredE164(env.SFA_ACADEMY_NUMBER) || message.type !== "text" ||
      typeof message.text?.body !== "string" || canonical(message.text.body) !== "check billing") return false;

  const key = typeof env.YCLOUD_API_KEY === "string" ? env.YCLOUD_API_KEY.trim() : "";
  if (!key || /[^!-~]/.test(key)) {
    console.info("SFA billing check: " + (key ? "key contains invalid characters" : "YCloud API key missing"));
    return true;
  }

  const accountId = typeof message.wabaId === "string" && /^\d{8,24}$/.test(message.wabaId)
    ? message.wabaId : "2164224638305238";
  const [account, wallet] = await Promise.all([
    billingLookup("whatsapp/businessAccounts/" + accountId, key, "account"),
    billingLookup("balance", key, "wallet")
  ]);
  if (account) {
    const restrictions = Array.isArray(account.restrictions)
      ? account.restrictions.map(item => ({
        type: billingCode(item?.restrictionType),
        expires: typeof item?.expiration === "string" && Number.isFinite(Date.parse(item.expiration))
          ? new Date(item.expiration).toISOString() : "not_returned"
      }))
      : "not_returned";
    console.info("SFA billing account " + JSON.stringify({
      paymentMethodAttached: typeof account.paymentMethodAttached === "boolean"
        ? account.paymentMethodAttached : "not_returned",
      accountReviewStatus: billingCode(account.accountReviewStatus),
      fundingIdPresent: typeof account.primaryFundingId === "string" && account.primaryFundingId.length > 0,
      restrictions
    }));
  }
  if (wallet) {
    console.info("SFA billing wallet " + JSON.stringify({
      amount: Number.isFinite(wallet.amount) ? wallet.amount : "not_returned",
      currency: billingCode(wallet.currency)
    }));
  }
  return true;
}


async function ownerDeliveryCheck(message, env) {
  if (message?.from !== configuredE164(env.SFA_OWNER_NUMBER) ||
      message.to !== configuredE164(env.SFA_ACADEMY_NUMBER) || message.type !== "text" ||
      typeof message.text?.body !== "string" || canonical(message.text.body) !== "check outbound") return false;
  const key = typeof env.YCLOUD_API_KEY === "string" ? env.YCLOUD_API_KEY.trim() : "";
  if (!key || /[^!-~]/.test(key)) {
    console.info("SFA delivery: YCloud key missing or invalid");
    return true;
  }
  const { results } = await env.DB.prepare(
    "WITH latest AS (SELECT substr(message_key,1,length(message_key)-1) AS prefix " +
    "FROM sfa_outbound WHERE message_key LIKE 'test-%' ORDER BY rowid DESC LIMIT 1) " +
    "SELECT message_key,status,provider_id FROM sfa_outbound, latest " +
    "WHERE message_key IN (prefix || '0',prefix || '1',prefix || '2') ORDER BY message_key"
  ).all();
  if (!results.length) console.info("SFA delivery: no outbound test recorded");
  const labels = ["reminder", "absence", "weekly report"];
  await Promise.all(results.map(async row => {
    const label = labels[Number(row.message_key.slice(-1))];
    if (typeof row.provider_id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(row.provider_id)) {
      console.info("SFA delivery " + label + ": no YCloud message ID, local status=" + billingCode(row.status));
      return;
    }
    const result = await billingLookup("whatsapp/messages/" + row.provider_id, key, label, "SFA delivery ");
    if (!result) return;
    const upstream = result.whatsappApiError?.code ?? result.error?.whatsappApiError?.code;
    console.info("SFA delivery " + label + " " + JSON.stringify({
      status: billingCode(result.status),
      errorCode: billingCode(String(result.errorCode ?? result.error?.code ?? "")),
      metaCode: billingCode(String(upstream ?? ""))
    }));
  }));
  return true;
}
