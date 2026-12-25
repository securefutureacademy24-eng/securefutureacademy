
const portalEncoder = new TextEncoder();
const portalCookie = "sfa_session";
const portalSessionSeconds = 8 * 60 * 60;
const portalUsername = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const portalIterations = 100000;
const portalSecretMinimum = 7;
let ownerCredentialSchemaReady=false;
let studentCredentialSchemaReady=false;
let ownerRecoverySchemaReady=false;

function portalJson(value, status = 200, extraHeaders = {}) {
  return Response.json(value, {
    status,
    headers: {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extraHeaders}
  });
}

function portalHex(bytes) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function portalRandom(length) {
  return portalHex(crypto.getRandomValues(new Uint8Array(length)));
}

async function portalDigest(value) {
  return portalHex(await crypto.subtle.digest("SHA-256", portalEncoder.encode(value)));
}

async function portalHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", portalEncoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {name: "PBKDF2", hash: "SHA-256", salt: portalEncoder.encode(salt), iterations: portalIterations}, key, 256
  );
  return portalHex(bits);
}

function equalHex(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let different = 0;
  for (let i = 0; i < left.length; i++) different |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return different === 0;
}

function credentialError(message) {
  const error = new Error(message);
  error.status = 400;
  error.expose = true;
  return error;
}

export async function prepareCredentialChange(db, {username, name, role, teacherId = null, password, active, previousUsername = ""}) {
  if (typeof username !== "string" || !portalUsername.test(username) || username === "owner") {
    throw credentialError("Use a username with 3–40 lowercase letters, numbers, dots, hyphens or underscores.");
  }
  if (!["teacher", "helper"].includes(role) || (role === "teacher" && !teacherId)) {
    throw credentialError("Invalid staff role.");
  }

  await db.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_student_users (username TEXT PRIMARY KEY, student_id TEXT NOT NULL UNIQUE REFERENCES sfa_students(id) ON DELETE CASCADE, salt TEXT NOT NULL, password_hash TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const studentAccount=await db.prepare("SELECT username FROM sfa_portal_student_users WHERE username=?").bind(username).first();
  if(studentAccount)throw credentialError("That username is already assigned to a student.");
  const requested = await db.prepare("SELECT username, role, teacher_id FROM sfa_portal_users WHERE username = ?")
    .bind(username).first();
  if (requested && (requested.role !== role || (requested.teacher_id ?? null) !== teacherId)) {
    throw credentialError("That username is already assigned.");
  }

  const previous = previousUsername && previousUsername !== username
    ? await db.prepare("SELECT username, role, teacher_id FROM sfa_portal_users WHERE username = ?")
      .bind(previousUsername).first()
    : requested;
  if (previousUsername && previousUsername !== username &&
      (!previous || previous.role !== role || (previous.teacher_id ?? null) !== teacherId)) {
    throw credentialError("The existing sign-in no longer matches this account. Refresh and try again.");
  }

  if (!previous && (password === undefined || password === "")) throw credentialError("Enter a password for this new login.");
  if (password === undefined || password === "") {
    return db.prepare("UPDATE sfa_portal_users SET username=?,name=?,active=? WHERE username=? AND role=? AND teacher_id IS ?")
      .bind(username, name, Number(active), previous.username, role, teacherId);
  }
  if (typeof password !== "string" || password.length < 7 || password.length > 160) {
    throw credentialError("Use a password with 7–160 characters.");
  }
  const salt = portalRandom(24);
  const hash = await portalHash(password, salt);
  if (previous) {
    return db.prepare("UPDATE sfa_portal_users SET username=?,name=?,salt=?,password_hash=?,active=? WHERE username=? AND role=? AND teacher_id IS ?")
      .bind(username, name, salt, hash, Number(active), previous.username, role, teacherId);
  }
  return db.prepare(
    "INSERT INTO sfa_portal_users(username,name,role,teacher_id,salt,password_hash,active) VALUES (?,?,?,?,?,?,?) " +
    "ON CONFLICT(username) DO UPDATE SET name=excluded.name,salt=excluded.salt,password_hash=excluded.password_hash,active=excluded.active " +
    "WHERE sfa_portal_users.role=excluded.role AND sfa_portal_users.teacher_id IS excluded.teacher_id"
  ).bind(username, name, role, teacherId, salt, hash, Number(active));
}

function portalToken(request) {
  const match = /(?:^|;\s*)sfa_session=([a-f0-9]{64})(?:;|$)/.exec(request.headers.get("Cookie") || "");
  return match?.[1] || null;
}

async function portalAccount(env, username) {
  if (username === "owner") {
    if (!ownerCredentialSchemaReady) {
      await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS sfa_portal_owner_credentials (username TEXT PRIMARY KEY CHECK(username='owner'), salt TEXT NOT NULL, password_hash TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
      ).run();
      ownerCredentialSchemaReady=true;
    }
    const saved = await env.DB.prepare("SELECT salt,password_hash FROM sfa_portal_owner_credentials WHERE username='owner'").first();
    return saved
      ? {username, name: "Academy Owner", role: "owner", salt: saved.salt, password_hash: saved.password_hash}
      : {username, name: "Academy Owner", role: "owner", salt: null, password_hash: await portalDigest(env.SFA_OWNER_PASSWORD)};
  }
  const staff = await env.DB.prepare(
    "SELECT u.* FROM sfa_portal_users u WHERE u.username = ? AND u.active = 1 AND " +
    "(u.role = 'helper' OR EXISTS(SELECT 1 FROM sfa_teachers t WHERE t.id = u.teacher_id AND t.active = 1))"
  ).bind(username).first();
  if (staff) return staff;
  if (!studentCredentialSchemaReady) {
    await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS sfa_portal_student_users (username TEXT PRIMARY KEY, student_id TEXT NOT NULL UNIQUE REFERENCES sfa_students(id) ON DELETE CASCADE, salt TEXT NOT NULL, password_hash TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    ).run();
    studentCredentialSchemaReady=true;
  }
  return env.DB.prepare(
    "SELECT u.username,s.name,'student' AS role,s.id AS student_id,NULL AS teacher_id,u.salt,u.password_hash " +
    "FROM sfa_portal_student_users u JOIN sfa_students s ON s.id=u.student_id " +
    "WHERE u.username=? AND u.active=1 AND s.active=1"
  ).bind(username).first();
}

function portalIdentity(account) {
  return {username: account.username, name: account.name, role: account.role, teacherId: account.teacher_id, studentId: account.student_id};
}

async function portalSession(request, env) {
  await env.DB.prepare("SELECT 1 AS portal_db_health").first();
  const token = portalToken(request);
  if (!token) return null;
  const session = await env.DB.prepare(
    "SELECT username, auth_stamp FROM sfa_portal_sessions WHERE token_hash=? AND expires_at>?"
  ).bind(await portalDigest(token), Date.now()).first();
  if (!session) return null;
  const account = await portalAccount(env, session.username);
  return account && equalHex(account.password_hash, session.auth_stamp) ? portalIdentity(account) : null;
}

function portalSetCookie(token = "", age = 0) {
  return portalCookie + "=" + token + "; Path=/portal; Max-Age=" + age + "; Secure; HttpOnly; SameSite=Strict";
}

async function portalLogin(request, env, body) {
  const username = typeof body?.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!portalUsername.test(username) || !password || password.length > 160) {
    return portalJson({error: "Invalid username or password."}, 401);
  }
  const now = Date.now();
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const bucket = Math.floor(now / 600000);
  const key = await portalDigest(ip + "\n" + bucket);
  await env.DB.prepare("DELETE FROM sfa_portal_attempts WHERE expires_at <= ?").bind(now).run();
  const attempt = await env.DB.prepare(
    "INSERT INTO sfa_portal_attempts(bucket_key,expires_at,attempts) VALUES(?,?,1) " +
    "ON CONFLICT(bucket_key) DO UPDATE SET attempts=attempts+1 RETURNING attempts"
  ).bind(key, (bucket + 1) * 600000).first();
  if (attempt.attempts > 12) {
    return portalJson({error: "Too many sign-in attempts. Try again in a few minutes."}, 429);
  }

  const account = await portalAccount(env, username);
  const hash = account?.salt ? await portalHash(password, account.salt)
    : username === "owner" ? await portalDigest(password) : await portalHash(password, account?.salt || "sfa-unused-login-salt");
  if (!account || !equalHex(hash, account.password_hash)) {
    return portalJson({error: "Invalid username or password."}, 401);
  }

  const token = portalRandom(32);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sfa_portal_sessions WHERE expires_at <= ?").bind(now),
    env.DB.prepare("INSERT INTO sfa_portal_sessions(token_hash,username,auth_stamp,expires_at) VALUES(?,?,?,?)")
      .bind(await portalDigest(token), username, account.password_hash, now + portalSessionSeconds * 1000)
  ]);
  return portalJson({user: portalIdentity(account)}, 200, {"Set-Cookie": portalSetCookie(token, portalSessionSeconds)});
}

export async function changeOwnerPassword(env, body) {
  const current = typeof body?.currentPassword === "string" ? body.currentPassword : "";
  const next = typeof body?.newPassword === "string" ? body.newPassword : "";
  if (next.length < portalSecretMinimum || next.length > 160) throw credentialError("Use a new password with 7–160 characters.");
  const account = await portalAccount(env, "owner");
  const currentHash = account.salt ? await portalHash(current, account.salt) : await portalDigest(current);
  if (!current || !equalHex(currentHash, account.password_hash)) throw credentialError("Current password is incorrect.");
  const salt = portalRandom(24);
  const passwordHash = await portalHash(next, salt);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sfa_portal_owner_credentials(username,salt,password_hash) VALUES('owner',?,?) ON CONFLICT(username) DO UPDATE SET salt=excluded.salt,password_hash=excluded.password_hash,changed_at=CURRENT_TIMESTAMP").bind(salt,passwordHash),
    env.DB.prepare("DELETE FROM sfa_portal_sessions WHERE username='owner'")
  ]);
}

export async function recoverOwnerPassword(request, env, body) {
  const recoveryCode=typeof body?.recoveryCode==="string"?body.recoveryCode:"";
  const next=typeof body?.newPassword==="string"?body.newPassword:"";
  if(typeof env.SFA_OWNER_RECOVERY_CODE!=="string"||env.SFA_OWNER_RECOVERY_CODE.length<24||env.SFA_OWNER_RECOVERY_CODE.length>160)
    return portalJson({error:"Owner recovery is not configured. Add a one-time recovery code in the Worker secret settings."},503);
  if(next.length<portalSecretMinimum||next.length>160)return portalJson({error:"Use a new password with 7–160 characters."},400);
  const now=Date.now(),ip=request.headers.get("CF-Connecting-IP")||"local",bucket=Math.floor(now/600000);
  const key=await portalDigest("owner-recovery\n"+ip+"\n"+bucket);
  await env.DB.prepare("DELETE FROM sfa_portal_attempts WHERE expires_at<=?").bind(now).run();
  const attempt=await env.DB.prepare("INSERT INTO sfa_portal_attempts(bucket_key,expires_at,attempts) VALUES(?,?,1) ON CONFLICT(bucket_key) DO UPDATE SET attempts=attempts+1 RETURNING attempts")
    .bind(key,(bucket+1)*600000).first();
  if(Number(attempt?.attempts||0)>5)return portalJson({error:"Too many recovery attempts. Try again in a few minutes."},429);
  if(!recoveryCode||recoveryCode.length>160||!equalHex(await portalDigest(recoveryCode),await portalDigest(env.SFA_OWNER_RECOVERY_CODE)))
    return portalJson({error:"The recovery code is invalid or has already been used."},401);
  if(!ownerRecoverySchemaReady){
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS sfa_portal_owner_recovery_uses(code_hash TEXT PRIMARY KEY,used_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    ownerRecoverySchemaReady=true;
  }
  const codeHash=await portalDigest(env.SFA_OWNER_RECOVERY_CODE);
  const claim=await env.DB.prepare("INSERT INTO sfa_portal_owner_recovery_uses(code_hash) VALUES(?) ON CONFLICT(code_hash) DO NOTHING").bind(codeHash).run();
  if(!claim.meta?.changes)return portalJson({error:"The recovery code is invalid or has already been used."},401);
  const salt=portalRandom(24),passwordHash=await portalHash(next,salt);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sfa_portal_owner_credentials(username,salt,password_hash) VALUES('owner',?,?) ON CONFLICT(username) DO UPDATE SET salt=excluded.salt,password_hash=excluded.password_hash,changed_at=CURRENT_TIMESTAMP").bind(salt,passwordHash),
    env.DB.prepare("DELETE FROM sfa_portal_sessions WHERE username='owner'")
  ]);
  return portalJson({reset:true,signInAgain:true},200,{"Set-Cookie":portalSetCookie()});
}

export async function handlePortalAuth(request, env, handleData) {
  if (!env.DB || typeof env.SFA_OWNER_PASSWORD !== "string" ||
      env.SFA_OWNER_PASSWORD.length < portalSecretMinimum || env.SFA_OWNER_PASSWORD.length > 160) {
    return portalJson({error: "Ask the academy owner to finish dashboard setup."}, 503);
  }
  const url = new URL(request.url);
  const path = url.pathname;
  let body;
  if (request.method !== "GET") {
    if (!["POST", "PUT", "DELETE"].includes(request.method)) return portalJson({error: "Method unavailable."}, 405);
    if (request.headers.get("Origin") !== url.origin) return portalJson({error: "Open the dashboard and try again."}, 403);
    const contentType=request.headers.get("Content-Type")||"";
    const multipart=/^multipart\/form-data(?:\s*;|$)/i.test(contentType)&&request.method==="POST"&&
      ["/portal/api/messages","/portal/api/learning/upload"].includes(path);
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)&&!multipart) {
      return portalJson({error: "Expected JSON."}, 415);
    }
    const reader = request.body?.getReader();
    if (!reader) return portalJson({error: "Missing request data."}, 400);
    let size = 0;
    const chunks=[];
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > (multipart?1_100_000:64000)) {
        await reader.cancel();
        return portalJson({error: multipart?"Each upload must be 1 MB or smaller.":"Request is too large."}, 413);
      }
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    if(multipart){
      try{
        const form=await new Request(request.url,{method:request.method,headers:request.headers,body:bytes}).formData();
        const file=form.get("file");
        body={studentId:form.get("studentId"),text:form.get("text"),tabId:form.get("tabId"),title:form.get("title"),description:form.get("description"),
          file:file&&typeof file.arrayBuffer==="function"?{name:file.name,type:file.type,size:file.size,bytes:await file.arrayBuffer()}:null};
      }catch{return portalJson({error:"The uploaded form or file could not be read."},400);}
    }else{
      try { body = JSON.parse(new TextDecoder().decode(bytes)); }
      catch { return portalJson({error: "Invalid request data."}, 400); }
    }
  }

  if (path === "/portal/api/login" && request.method === "POST") return portalLogin(request, env, body);
  if (path === "/portal/api/owner/password/recover" && request.method === "POST") return recoverOwnerPassword(request,env,body);
  if (path === "/portal/api/logout" && request.method === "POST") {
    const token = portalToken(request);
    if (token) await env.DB.prepare("DELETE FROM sfa_portal_sessions WHERE token_hash=?").bind(await portalDigest(token)).run();
    return portalJson({}, 200, {"Set-Cookie": portalSetCookie()});
  }
  const user = await portalSession(request, env);
  if (path === "/portal/api/session" && request.method === "GET") return portalJson({user});
  if (!user) return portalJson({error: "Sign in to continue."}, 401);
  return handleData(request, env, user, body);
}
