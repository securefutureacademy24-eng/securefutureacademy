
const cloudApiProviders = {
  meta: "https://graph.facebook.com/v24.0/",
  kapso: "https://api.kapso.ai/meta/whatsapp/v24.0/"
};

function portalMessagingConfig(env) {
  const provider = typeof env.SFA_WHATSAPP_PROVIDER === "string" ? env.SFA_WHATSAPP_PROVIDER.trim().toLowerCase() : "";
  const credential = ({
    meta: env.META_WHATSAPP_TOKEN,
    kapso: env.KAPSO_API_KEY,
    ycloud: env.YCLOUD_API_KEY
  })[provider];
  const phoneId = env.SFA_WHATSAPP_PHONE_ID;
  const academyNumber = configuredE164(env.SFA_ACADEMY_NUMBER);
  const configured = ["meta", "kapso", "ycloud"].includes(provider) &&
    typeof credential === "string" && Boolean(credential.trim()) &&
    (provider === "ycloud" || (typeof phoneId === "string" && /^\d{5,25}$/.test(phoneId)));
  return {provider: provider || "none", configured, credential: configured ? credential.trim() : "", phoneId, academyNumber,
    sandbox: env.SFA_WHATSAPP_SANDBOX === "1"};
}

async function providerSend(env, id, to, template, values, sandbox = false) {
  return {state:"disabled",language:"whatsapp",detail:"Automatic WhatsApp sending is disabled. Use a manual draft."};
  const language = env.SFA_TEMPLATE_LANGUAGE === "en_GB" ? "en_GB" : "en_US";
  const config = portalMessagingConfig(env);
  if (!config.configured || (config.sandbox && !sandbox)) return {state: "not_configured", language};
  const parameters = values.map(text => ({type: "text", text}));
  const templateData = {name: template, language: {code: language}};
  if (parameters.length) templateData.components = [{type: "body", parameters}];

  let url;
  let headers;
  let body;
  if (config.provider === "ycloud") {
    if (!config.academyNumber) return {state: "not_configured", language};
    url = ycloudUrl;
    headers = {"X-API-Key": config.credential};
    templateData.language.policy = "deterministic";
    body = {from: config.academyNumber, to, externalId: id, type: "template", template: templateData};
  } else {
    url = cloudApiProviders[config.provider] + config.phoneId + "/messages";
    headers = config.provider === "meta" ? {Authorization: "Bearer " + config.credential} : {"X-API-Key": config.credential};
    body = {messaging_product: "whatsapp", recipient_type: "individual", to: to.replace(/^\+/, ""),
      biz_opaque_callback_data: id, type: "template", template: templateData};
    if (sandbox && config.provider === "meta") {
      body.template = {name: "hello_world", language: {code: "en_US"}};
    } else if (sandbox && config.provider === "kapso") {
      body.type = "text";
      body.text = {body: "Secure Future Academy WhatsApp test"};
      delete body.template;
    }
  }

  let state = "uncertain";
  let providerId = null;
  let detail = "";
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {"Content-Type": "application/json", ...headers},
      signal: AbortSignal.timeout(12000),
      redirect: "error",
      body: JSON.stringify(body)
    });
    const payload = await response.json().catch(() => null);
    if (response.ok) {
      providerId = payload?.id || payload?.messages?.[0]?.id || null;
      state = String(payload?.status || "").toLowerCase() === "failed" ? "failed"
        : providerId ? "accepted" : "uncertain";
    } else {
      state = response.status < 500 ? "rejected_" + response.status : "uncertain_" + response.status;
    }
    const error = payload?.error;
    const codes = [error?.code, error?.error_subcode, error?.whatsappApiError?.code,
      error?.whatsappApiError?.error_subcode, payload?.errorCode];
    const safe = codes.map(code => String(code ?? "")).filter(code => /^[A-Z_0-9]{1,80}$/.test(code));
    if (safe.length) detail = " codes=" + [...new Set(safe)].join(",");
  } catch {
    // Timeouts may follow acceptance. Keep the database claim to avoid sending twice.
  }
  return {state, providerId, detail, language};
}

async function handlePortalMessaging(request, env, user, handleData, body) {
  const path = new URL(request.url).pathname;
  if (path !== "/portal/api/messaging" && !path.startsWith("/portal/api/messaging/")) {
    return handleData(request, env, user, body);
  }
  if (user.role !== "owner") return portalJson({error: "Owner access is required."}, 403);
  const config = portalMessagingConfig(env);
  if(path==="/portal/api/messaging/device-code"&&request.method==="POST") {
    await ensureSmsDeviceTables(env.DB);
    const random=crypto.getRandomValues(new Uint32Array(1))[0];
    const code=String(10000000+(random%90000000));
    await env.DB.prepare("DELETE FROM sfa_sms_pair_codes WHERE expires_at<=? OR used_at IS NOT NULL").bind(Date.now()).run();
    await env.DB.prepare("INSERT INTO sfa_sms_pair_codes(code_hash,expires_at) VALUES(?,?)").bind(await portalDigest(code),Date.now()+10*60*1000).run();
    return portalJson({code,expiresInSeconds:600});
  }
  if(path==="/portal/api/messaging/devices"&&request.method==="GET") {
    await ensureSmsDeviceTables(env.DB);
    const {results}=await env.DB.prepare("SELECT label,active,created_at AS createdAt,last_seen AS lastSeen FROM sfa_sms_devices ORDER BY created_at DESC").all();
    return portalJson({devices:results});
  }
  if (path === "/portal/api/messaging/settings" || path === "/portal/api/messaging/drafts") {
    return handleNotificationSettings(request, env, body);
  }
  if (path === "/portal/api/messaging" && request.method === "GET") {
    const params=new URL(request.url).searchParams,channel=params.get("channel")||"all",statusFilter=params.get("status")||"all",rawPage=Number(params.get("page")||1),page=Number.isSafeInteger(rawPage)&&rawPage>0&&rawPage<=100000?rawPage:1;
    if(!["all","sms","whatsapp"].includes(channel)||statusFilter.length>40)return portalJson({error:"Choose valid message activity filters."},400);
    const filters="(?='all' OR (?='sms' AND message_key LIKE 'sms-%') OR (?='whatsapp' AND message_key NOT LIKE 'sms-%')) AND (?='all' OR status=?)";
    const [activityCount,recent]=await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS total FROM sfa_outbound WHERE "+filters).bind(channel,channel,channel,statusFilter,statusFilter).first(),
      env.DB.prepare("SELECT message_key AS key,status,created_at AS createdAt FROM sfa_outbound WHERE "+filters+" ORDER BY rowid DESC LIMIT 10 OFFSET ?").bind(channel,channel,channel,statusFilter,statusFilter,(page-1)*10).all()
    ]);
    const settings = await notificationSettings(env);
    await ensureSmsDeviceTables(env.DB);
    const {results:devices}=await env.DB.prepare("SELECT label,active,created_at AS createdAt,last_seen AS lastSeen FROM sfa_sms_devices ORDER BY created_at DESC").all();
    return portalJson({settings, readiness: notificationReadiness(env),devices,activity:{page,pageSize:10,total:Number(activityCount?.total||0),pages:Math.max(1,Math.ceil(Number(activityCount?.total||0)/10))},
      configured: config.configured, enabled: config.configured && !config.sandbox && env.SFA_SEND === "live",
      provider: config.provider, ready: config.configured, recent
    });
  }
  if (path === "/portal/api/messaging/test" && request.method === "POST") {
    return portalJson({error:"Outbound WhatsApp and SMS sending are disabled. Use editable WhatsApp drafts."},410);
    const channel = body?.channel || "whatsapp";
    const kind = body?.kind || "reminders";
    const day = body?.date || pakistanTime(Date.now()).day;
    if (!["sms","whatsapp"].includes(channel)) return portalJson({error: "Choose SMS or WhatsApp."},400);
    if (!/^20\d\d-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0,10) !== day || day > pakistanTime(Date.now()).day ||
        !["absences","reminders"].includes(kind)) {
      return portalJson({error: "Choose a valid past or current attendance date and message type."},400);
    }
    if (channel === "whatsapp" && !config.configured) return portalJson({error: "Configure a WhatsApp sender first."}, 409);
    if (channel === "sms" && (!smsConfig(env).configured || env.SFA_SMS_PROVIDER!=="sim" && !smsConfig(env).templates[kind])) {
      return portalJson({error: "Configure the SMS sender and selected message template first."},409);
    }
    const window = Math.floor(Date.now() / 60000);
    const id = (channel === "sms" ? "sms-" : "") + "portal-test-" + window;
    const claim = await env.DB.prepare(
      "INSERT INTO sfa_outbound (message_key,status) VALUES (?, 'sending') ON CONFLICT DO NOTHING"
    ).bind(id).run();
    if (!claim.meta.changes) return portalJson({error: "A test was sent in the past minute."}, 429);
    const values = [kind === "absences" ? "Sample Student" : "Sample Teacher", displayDate(day)];
    const template = kind === "absences" ? "sfa_student_absence" : "sfa_attendance_reminder";
    const {state, providerId, detail} = channel === "sms"
      ? await smsSend(env, configuredE164(env.SFA_OWNER_NUMBER), template, values,id)
      : await providerSend(env, id, configuredE164(env.SFA_OWNER_NUMBER), template, values, config.sandbox);
    await env.DB.prepare(
      "UPDATE sfa_outbound SET status=?, provider_id=COALESCE(provider_id,?) WHERE message_key=? AND status='sending'"
    ).bind(state, providerId || null, id).run();
    return state === "accepted" || state === "queued" ? portalJson({status: state}) : portalJson({
      error: "Message test failed: " + state + (detail || "")
    }, 502);
  }
  if (path === "/portal/api/messaging/absence-sms" && request.method === "POST") {
    return portalJson({error:"SMS sending is disabled for this academy."},410);
    const day = typeof body?.date === "string" ? body.date : "";
    const studentId = typeof body?.studentId === "string" ? body.studentId : "";
    if (!/^20\d\d-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0,10) !== day || day > pakistanTime(Date.now()).day || !studentId) {
      return portalJson({error: "Choose a valid past or current date and absent student."},400);
    }
    const settings = await notificationSettings(env);
    const ready = notificationReadiness(env);
    if (!settings.absences.sms || !ready.sms.available || !ready.sms.templates.absences) {
      return portalJson({error: "Turn on Parent absence notices → SMS and finish SMS setup before sending."},409);
    }
    if (new Date(day).getUTCDay() === 0 || await closed(env.DB, day)) {
      return portalJson({error: "SMS catch-up is unavailable for a Sunday or closed school day."},409);
    }
    const student = (await absenceRecipients(env.DB, day)).find(item => item.id === studentId);
    if (!student) return portalJson({error: "No absent attendance record was found for this student on that date."},404);
    if (!student.phone || student.approved_phone !== student.phone) {
      return portalJson({error: "Save the guardian number in Students to verify it before sending."},409);
    }
    const messageKey = "sms-absence-" + day + "-" + student.id;
    const existing = await env.DB.prepare("SELECT status FROM sfa_outbound WHERE message_key=?").bind(messageKey).first();
    if (existing) return portalJson({status: existing.status, alreadyProcessed: true});
    const delivery = {...env, notificationChannel: "sms", notificationKind: "absences"};
    await sendOnce(delivery, "absence-" + day + "-" + student.id, student.phone,
      "sfa_student_absence", [student.name, displayDate(day)], async () => {
        if (await closed(env.DB, day)) return false;
        return Boolean(await env.DB.prepare(
          "SELECT 1 FROM sfa_submissions a CROSS JOIN json_each(a.marks_json) m " +
          "JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]') " +
          "JOIN sfa_guardians g ON g.student_id=s.id AND g.phone=? AND g.approved_phone=g.phone " +
          "WHERE a.day=? AND s.id=? AND json_extract(m.value,'$[1]')='A'"
        ).bind(student.phone, day, student.id).first());
      });
    const result = await env.DB.prepare("SELECT status FROM sfa_outbound WHERE message_key=?").bind(messageKey).first();
    return result ? portalJson({status: result.status}) : portalJson({error: "The SMS was not queued. Check the selected date and SMS settings."},409);
  }
  return portalJson({error: "Method unavailable."}, 405);
}

async function metaDeliveryWebhook(request, env) {
  const kapso = new URL(request.url).pathname === "/kapso-status";
  const secret = kapso ? env.KAPSO_WEBHOOK_SECRET : env.META_APP_SECRET;
  if (!secret || !env.DB) return new Response(null,{status:404});
  if (request.method === "GET" && !kapso && env.META_WEBHOOK_VERIFY_TOKEN) {
    const query = new URL(request.url).searchParams;
    const verifyToken = query.get("hub.verify_token") || "";
    if (query.get("hub.mode") !== "subscribe" ||
        !equalHex(await portalDigest(verifyToken), await portalDigest(env.META_WEBHOOK_VERIFY_TOKEN))) {
      return new Response(null,{status:403});
    }
    return new Response(query.get("hub.challenge") || "");
  }
  if (request.method !== "POST") return new Response(null,{status:405});
  const headerValue = request.headers.get(kapso ? "X-Webhook-Signature" : "X-Hub-Signature-256") || "";
  const signaturePattern = kapso ? /^([a-f0-9]{64})$/i : /^sha256=([a-f0-9]{64})$/i;
  const signature = signaturePattern.exec(headerValue);
  if (!signature) return new Response(null,{status:401});
  const raw = await request.arrayBuffer();
  const key = await crypto.subtle.importKey("raw", portalEncoder.encode(secret),
    {name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const bytes = Uint8Array.from(signature[1].match(/../g), byte => parseInt(byte,16));
  if (!(await crypto.subtle.verify("HMAC",key,bytes,raw))) return new Response(null,{status:401});
  let event;
  try { event = JSON.parse(new TextDecoder().decode(raw)); }
  catch { return new Response(null,{status:400}); }
  for (const entry of event.entry || []) {
    for (const change of entry.changes || []) {
      if (change.value?.metadata?.phone_number_id !== env.SFA_WHATSAPP_PHONE_ID) continue;
      for (const update of change.value.statuses || []) {
        const id = update.id;
        const callback = update.biz_opaque_callback_data;
        const status = update.status;
        if (typeof id !== "string" || !["sent","delivered","read","failed"].includes(status)) continue;
        const error = update.errors?.[0]?.code;
        const next = status === "failed" && Number.isSafeInteger(error) ? "failed_" + error : status;
        await env.DB.prepare(
          "UPDATE sfa_outbound SET status=?, provider_id=COALESCE(provider_id,?) " +
          "WHERE (provider_id=? OR (message_key=? AND status='sending')) AND status <> 'read' " +
          "AND (status <> 'delivered' OR ? = 'read') AND (status NOT LIKE 'failed%' OR ? IN ('delivered','read'))"
        ).bind(next,id,id,typeof callback==="string"?callback:null,status,status).run();
      }
    }
  }
  return new Response(null,{status:200});
}
