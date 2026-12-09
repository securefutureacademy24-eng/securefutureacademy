import { prepareCredentialChange, changeOwnerPassword } from "./portal-auth.mjs";
import { handlePortalAcademics, portalClasses, portalFeatureAllowed } from "./portal-academics.mjs";
import { handlePortalLearning } from "./portal-learning.mjs";

class PortalInputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function fail(message, status) {
  throw new PortalInputError(message, status);
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

function requiredText(value, label, max = 100) {
  const clean = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!clean || clean.length > max || /[\x00-\x1f\x7f]/.test(clean)) {
    fail(label + " is required and must be " + max + " characters or fewer.");
  }
  return clean;
}

function phone(value, label, optional = false) {
  let normalized = typeof value === "string" ? value.trim().replace(/[\s()-]+/g, "") : "";
  if (!normalized && optional) return "";
  if (/^0\d{10}$/.test(normalized)) normalized = "+92" + normalized.slice(1);
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) fail(label + " must include the country code, such as +92.");
  return normalized;
}

function validDay(value, label = "Date") {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d$/.test(value)) fail(label + " must be a valid date.");
  const time = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) fail(label + " must be a valid date.");
  return { value, time, sunday: new Date(time).getUTCDay() === 0 };
}

function dayInPakistan() {
  return new Date(Date.now() + 18_000_000).toISOString();
}

function bool(value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") fail("Use a true or false status.");
  return value;
}

function idFor(role) {
  return role + "-" + crypto.randomUUID();
}

function bind(db, sql, ...args) {
  const statement = db.prepare(sql);
  return args.length ? statement.bind(...args) : statement;
}

async function getRoster(db, user) {
  const owner = user.role === "owner";
  if (owner) {
    const [teachers, students, helpers, classes] = await Promise.all([
      bind(db, `SELECT t.id, t.name, t.phone, t.active,
        (SELECT u.username FROM sfa_portal_users u WHERE u.teacher_id=t.id
          AND u.role='teacher' ORDER BY u.active DESC, u.rowid DESC LIMIT 1) AS username
        FROM sfa_teachers t ORDER BY t.active DESC,t.name COLLATE NOCASE`).all(),
      bind(db, `SELECT s.*, p.student_phone AS studentPhone,p.guardian_name AS guardianName,
        g.phone AS guardianPhone, (g.approved_phone IS NOT NULL) AS guardianApproved
        FROM sfa_students s LEFT JOIN sfa_guardians g ON g.student_id=s.id
        LEFT JOIN sfa_portal_student_profiles p ON p.student_id=s.id
        ORDER BY s.active DESC,s.class_name COLLATE NOCASE,s.name COLLATE NOCASE`).all(),
      bind(db, "SELECT name,username,active FROM sfa_portal_users WHERE role='helper' ORDER BY active DESC,name COLLATE NOCASE").all(),
      bind(db,"SELECT class_name FROM sfa_students UNION SELECT class_name FROM sfa_portal_roster_snapshot").all(),
    ]);
    return { teachers: teachers.results, students: students.results, helpers: helpers.results, classes: classes.results.map(row => row.class_name) };
  }

  const teacherOnly = user.role === "teacher";
  const teacherHasDirectory = teacherOnly && await portalFeatureAllowed(db,user,"students");
  const teachers = await bind(db, "SELECT id,name,active FROM sfa_teachers WHERE active=1"
    + (teacherOnly && !teacherHasDirectory ? " AND id=?" : "") + " ORDER BY name COLLATE NOCASE",
    ...(teacherOnly && !teacherHasDirectory ? [user.teacherId] : [])).all();
  const students = await bind(db, `SELECT s.id,s.name,s.class_name,s.teacher_id,s.active
    FROM sfa_students s JOIN sfa_teachers t ON t.id=s.teacher_id AND t.active=1 WHERE s.active=1`
    + (teacherOnly && !teacherHasDirectory ? " AND s.teacher_id=?" : "") + " ORDER BY s.class_name COLLATE NOCASE,s.name COLLATE NOCASE",
    ...(teacherOnly && !teacherHasDirectory ? [user.teacherId] : [])).all();
  return { teachers: teachers.results, students: students.results };
}

async function teacherRecord(db, body) {
  const previous = body.id && await bind(db, "SELECT * FROM sfa_teachers WHERE id=?", body.id).first();
  if (body.id && !previous) fail("Teacher not found.", 404);
  const id = previous?.id || idFor("t");
  const name = requiredText(body.name, "Teacher name");
  const number = phone(body.phone, "Teacher WhatsApp");
  const active = bool(body.active, previous?.active !== 0);
  const current = previous && await bind(db, `SELECT username FROM sfa_portal_users
    WHERE teacher_id=? AND role='teacher' ORDER BY active DESC, rowid DESC LIMIT 1`, id).first();
  const username = (typeof body.username === "string" ? body.username.trim().toLowerCase() : "") || current?.username;
  if (current?.username && username !== current.username) fail("This teacher already has a username. You can reset their password here.");
  if (body.password && !username) fail("Enter a sign-in username with the password.");
  const statements = [bind(db, `INSERT INTO sfa_teachers(id,name,phone,active) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,phone=excluded.phone,active=excluded.active`,
    id, name, number, Number(active))];

  if (username) {
    const credential = await prepareCredentialChange(db, {
      username, name, role: "teacher", teacherId: id, password: body.password, active
    });
    if (credential) statements.push(credential);
  }
  await db.batch(statements);
  return { id };
}

async function studentRecord(db, body) {
  const previous = body.id && await bind(db, "SELECT * FROM sfa_students WHERE id=?", body.id).first();
  if (body.id && !previous) fail("Student not found.", 404);
  const id = previous?.id || idFor("s");
  const name = requiredText(body.name, "Student name");
  const className = requiredText(body.class_name, "Class", 60);
  if (!portalClasses.includes(className)) fail("Choose a class from the academy class list.");
  const teacher = await bind(db, "SELECT id,active FROM sfa_teachers WHERE id=?", body.teacher_id ?? "").first();
  if (!teacher) fail("Select a teacher.");
  const active = bool(body.active, previous?.active !== 0);
  if (active && !teacher.active && previous?.teacher_id !== teacher.id) fail("Select an active teacher.");
  const guardian = await bind(db, "SELECT phone, approved_phone FROM sfa_guardians WHERE student_id=?", id).first();
  const number = body.guardianPhone === undefined ? guardian?.phone || "" : phone(body.guardianPhone, "Parent WhatsApp", true);
  // The academy owner verifies the guardian number by entering and saving it.
  const approve = Boolean(number);
  const statements = [bind(db, `INSERT INTO sfa_students(id,name,class_name,teacher_id,active) VALUES(?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,class_name=excluded.class_name,
    teacher_id=excluded.teacher_id,active=excluded.active`, id, name, className, teacher.id, Number(active))];
  if (number) {
    statements.push(bind(db, `INSERT INTO sfa_guardians(student_id,phone,approved_phone) VALUES(?,?,?)
      ON CONFLICT(student_id) DO UPDATE SET phone=excluded.phone, approved_phone=excluded.approved_phone`,
      id, number, approve ? number : null));
  } else if (guardian) {
    statements.push(bind(db, "DELETE FROM sfa_guardians WHERE student_id=?", id));
  }
  if (body.studentPhone !== undefined || body.guardianName !== undefined) {
    const profile = await bind(db, "SELECT student_phone,guardian_name FROM sfa_portal_student_profiles WHERE student_id=?", id).first();
    const studentPhone = body.studentPhone === undefined
      ? profile?.student_phone || null : phone(body.studentPhone, "Student phone", true) || null;
    const guardianName = body.guardianName === undefined ? profile?.guardian_name || null
      : (typeof body.guardianName === "string" && body.guardianName.trim()
        ? requiredText(body.guardianName, "Parent or guardian name") : null);
    statements.push(bind(db, `INSERT INTO sfa_portal_student_profiles(student_id,student_phone,guardian_name) VALUES(?,?,?)
      ON CONFLICT(student_id) DO UPDATE SET student_phone=excluded.student_phone,guardian_name=excluded.guardian_name`,
      id,studentPhone,guardianName));
  }
  await db.batch(statements);
  return { id, guardianVerified: approve };
}

async function helperRecord(db, body) {
  const name = requiredText(body.name, "Helper name");
  const username = requiredText(body.username, "Username", 64).toLowerCase();
  const current = await bind(db, "SELECT active FROM sfa_portal_users WHERE username=? AND role='helper'", username).first();
  const active = bool(body.active, current?.active !== 0);
  const statement = await prepareCredentialChange(db, { username, name, role: "helper", password: body.password, active });
  if (statement) await statement.run();
  return { username };
}

async function authorizeTeacher(db, user, teacherId, allowInactiveOwner = false) {
  if (typeof teacherId !== "string" || !teacherId ||
      (user.role === "teacher" && user.teacherId !== teacherId)) fail("You can only open the attendance you are assigned.", 403);
  const teacher = await bind(db, "SELECT id,name,active FROM sfa_teachers WHERE id=?", teacherId).first();
  if (!teacher || (!teacher.active && !(allowInactiveOwner && user.role === "owner"))) fail("Teacher not found or inactive.", 404);
  return teacher;
}

function closedClause() {
  return "NOT EXISTS (SELECT 1 FROM sfa_day_controls c WHERE c.day=? AND c.target='*' AND c.enabled=1)";
}

function noticeInProgress(db, day) {
  return bind(db, `SELECT 1 FROM sfa_outbound o JOIN json_each(?) m
    ON replace(o.message_key,'sms-absence-','absence-')='absence-' || ? || '-' || json_extract(m.value,'$[0]')
    WHERE o.status IN ('accepted','sending','sent','delivered','read','uncertain') OR o.status LIKE 'uncertain_%' LIMIT 1`);
}

async function readAttendance(db, user, day, teacherId) {
  if (user.role === "teacher" && day !== dayInPakistan().slice(0, 10)) {
    fail("Teachers can view attendance for today only.", 403);
  }
  const teacher = await authorizeTeacher(db, user, teacherId, true);
  const entry = await bind(db, "SELECT marks_json FROM sfa_submissions WHERE day=? AND teacher_id=?", day, teacher.id).first();
  const marks = entry ? JSON.parse(entry.marks_json) : [];
  const extras = { marks, submitted: Boolean(entry) };
  if (entry) {
    const snapshot = await bind(db, `SELECT json_extract(mark.value,'$[0]') AS id,
      COALESCE(saved.student_name,s.name) AS name, COALESCE(saved.class_name,s.class_name) AS class_name,
      ? AS teacher_id, 1 AS active
      FROM json_each(?) mark
      LEFT JOIN sfa_students s ON s.id=json_extract(mark.value,'$[0]')
      LEFT JOIN sfa_portal_roster_snapshot saved ON saved.day=? AND saved.teacher_id=?
        AND saved.student_id=json_extract(mark.value,'$[0]')
      ORDER BY class_name COLLATE NOCASE,name COLLATE NOCASE`, teacher.id, entry.marks_json, day, teacher.id).all();
    extras.students = snapshot.results;
    if (user.role === "owner") {
      extras.noticesAlreadySent = Boolean(await noticeInProgress(db, day).bind(entry.marks_json, day).first());
    }
  }
  return extras;
}

async function saveAttendance(db, user, body) {
  const { value: day, sunday } = validDay(body.date);
  if (sunday) fail("Sunday is report-only. Select a teaching day.");
  if (user.role === "teacher" && day !== dayInPakistan().slice(0, 10)) {
    fail("Teachers can submit and correct attendance for today only.", 403);
  }
  if (day > dayInPakistan().slice(0,10)) fail("Attendance cannot be submitted for a future date.");
  const teacher = await authorizeTeacher(db, user, body.teacherId, true);
  const existing = await bind(db, "SELECT marks_json FROM sfa_submissions WHERE day=? AND teacher_id=?", day, teacher.id).first();
  if (!existing && !teacher.active) fail("This teacher is inactive.", 409);
  if (existing && !["owner", "teacher"].includes(user.role)) fail("This list has already been submitted. Ask the owner to correct it.", 409);
  if (!Array.isArray(body.marks) || body.marks.length === 0 || body.marks.length > 1000) fail("Add one mark for every student.");
  const marks = new Map();
  for (const row of body.marks) {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string" ||
        (row[1] !== "P" && row[1] !== "A") || marks.has(row[0])) fail("Each student needs one P or A mark.");
    marks.set(row[0], row[1]);
  }

  const ids = existing
    ? JSON.parse(existing.marks_json).map(row => row[0])
    : (await bind(db, "SELECT id FROM sfa_students WHERE teacher_id=? AND active=1 ORDER BY id", teacher.id).all()).results.map(row => row.id);
  if (ids.length !== marks.size || ids.some(id => !marks.has(id))) {
    fail("The roster has changed or attendance is incomplete. Reload the list and mark every student.", 409);
  }
  if (await bind(db, `SELECT 1 WHERE NOT ${closedClause()}`, day).first()) fail("Attendance is closed for this date.", 409);
  const records = JSON.stringify(ids.map(id => [id, marks.get(id)]));
  if (existing?.marks_json === records) return { saved: true, corrected: false };
  const action = existing ? "correct" : "submit";
  const change = existing
    ? bind(db, `UPDATE sfa_submissions SET marks_json=?
      WHERE day=? AND teacher_id=? AND marks_json=? AND ${closedClause()}`,
    records, day, teacher.id, existing.marks_json, day)
    : bind(db, `INSERT INTO sfa_submissions(day,teacher_id,marks_json,submitted_by_helper)
      SELECT ?,?,?,? WHERE ${closedClause()}
      AND EXISTS (SELECT 1 FROM sfa_teachers WHERE id=? AND active=1)
      AND (SELECT COUNT(*) FROM sfa_students WHERE teacher_id=? AND active=1)=?
      AND NOT EXISTS (SELECT 1 FROM json_each(?) m
        LEFT JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]') AND s.teacher_id=? AND s.active=1
        WHERE s.id IS NULL)
      ON CONFLICT(day,teacher_id) DO NOTHING`,
    day, teacher.id, records, Number(user.role === "helper"), day, teacher.id, teacher.id, ids.length, records, teacher.id);
  const [saved] = await db.batch([
    change,
    bind(db, `INSERT INTO sfa_portal_attendance_audit(day,teacher_id,username,action)
      SELECT ?,?,?,? WHERE changes()>0`, day, teacher.id, user.username || user.name, action)
  ]);
  if (!saved.meta.changes) fail("This list changed while you were editing. Reload and try again.", 409);
  return {
    saved: true,
    corrected: Boolean(existing),
    noticesAlreadySent: Boolean(existing && await noticeInProgress(db, day).bind(existing.marks_json, day).first())
  };
}

async function ownerControls(db, params, body, method) {
  const { value: day, sunday } = validDay(method === "GET" ? params.get("date") : body.date);
  if (method === "GET") {
    const { results } = await bind(db, "SELECT target FROM sfa_day_controls WHERE day=? AND enabled=1", day).all();
    const targets = results.map(row => row.target);
    return { closed: sunday || targets.includes("*"), stoppedAll: targets.includes("all"),
      stoppedTeacherIds: targets.filter(target => target !== "*" && target !== "all") };
  }
  const action = body.action;
  if (!["close","reopen","stop","resume"].includes(action)) fail("Choose a valid attendance control.");
  if (sunday) fail("Sunday is report-only.");
  const closing = action === "close" || action === "reopen";
  let target = closing ? "*" : "all";
  if (!closing && body.teacherId) {
    const teacher = await bind(db, "SELECT id FROM sfa_teachers WHERE id=?", body.teacherId).first();
    if (!teacher) fail("Teacher not found.", 404);
    target = teacher.id;
  }
  const enabled = Number(action === "close" || action === "stop");
  await bind(db, `INSERT INTO sfa_day_controls(day,target,enabled,changed_at) VALUES(?,?,?,?)
    ON CONFLICT(day,target) DO UPDATE SET enabled=excluded.enabled,changed_at=excluded.changed_at
    WHERE excluded.changed_at >= sfa_day_controls.changed_at`, day, target, enabled, new Date().toISOString()).run();
  return { saved: true };
}

async function reports(env, params) {
  const db = env.DB;
  const from = validDay(params.get("from"), "Start date");
  const to = validDay(params.get("to"), "End date");
  if (to.time < from.time) fail("End date must be on or after the start date.");
  const student = params.get("studentId") || "";
  const className = params.get("className") || "";
  const teacher = params.get("teacherId") || "";
  const results = await bind(db, `
    SELECT a.day AS date, json_extract(m.value,'$[0]') AS studentId,
    COALESCE(snap.student_name,s.name) AS studentName, COALESCE(snap.class_name,s.class_name) AS className,
    a.teacher_id AS teacherId, COALESCE(snap.teacher_name,t.name) AS teacherName,
    json_extract(m.value,'$[1]') AS mark
    FROM sfa_submissions a JOIN sfa_teachers t ON t.id=a.teacher_id CROSS JOIN json_each(a.marks_json) m
    LEFT JOIN sfa_students s ON s.id=json_extract(m.value,'$[0]')
    LEFT JOIN sfa_portal_roster_snapshot snap ON snap.day=a.day AND snap.teacher_id=a.teacher_id
      AND snap.student_id=json_extract(m.value,'$[0]')
    WHERE a.day BETWEEN ? AND ? AND COALESCE(strftime('%w',a.day),'0')<>'0'
      AND (?='' OR json_extract(m.value,'$[0]')=?)
      AND (?='' OR COALESCE(snap.class_name,s.class_name)=? COLLATE NOCASE)
      AND (?='' OR a.teacher_id=?)
      AND NOT EXISTS (SELECT 1 FROM sfa_day_controls c WHERE c.day=a.day AND c.target='*' AND c.enabled=1)
    ORDER BY a.day DESC,teacherName COLLATE NOCASE,className COLLATE NOCASE,studentName COLLATE NOCASE`,
    from.value, to.value, student, student, className, className, teacher, teacher).all();
  const data = { rows: results.results };
  if (!student && !className) {
    const current = dayInPakistan();
    const today = current.slice(0,10);
    const cutoff = current.slice(11,16) >= "16:30" ? today
      : new Date(Date.parse(today+"T00:00:00Z") - 86_400_000).toISOString().slice(0,10);
    const start = /^20\d{2}-\d{2}-\d{2}$/.test(env.SFA_START_DATE || "") && env.SFA_START_DATE > from.value
      ? env.SFA_START_DATE : from.value;
    const end = to.value < cutoff ? to.value : cutoff;
    const missing = start <= end && await bind(db, `
      WITH RECURSIVE days(day) AS (
        VALUES(?) UNION ALL SELECT date(day,'+1 day') FROM days WHERE day<?
      )
      SELECT d.day AS date,t.name AS teacherName FROM days d CROSS JOIN sfa_teachers t
      WHERE strftime('%w',d.day)<>'0' AND t.active=1 AND (?='' OR t.id=?)
        AND EXISTS (SELECT 1 FROM sfa_students s WHERE s.teacher_id=t.id AND s.active=1)
        AND NOT EXISTS (SELECT 1 FROM sfa_day_controls c WHERE c.day=d.day AND c.target='*' AND c.enabled=1)
        AND NOT EXISTS (SELECT 1 FROM sfa_submissions a WHERE a.day=d.day AND a.teacher_id=t.id)
      ORDER BY d.day DESC,t.name COLLATE NOCASE`, start, end, teacher, teacher).all();
    data.missing = missing ? missing.results : [];
  }
  return data;
}

export async function handlePortalData(request, env, user, body) {
  const url = new URL(request.url);
  const action = url.pathname.split("/").at(-1);
  const method = request.method;
  const db = env.DB;
  try {
    if (!user || !["owner","teacher","helper","student"].includes(user.role)) return json({ error: "Sign in to continue." }, 401);
    const learning = await handlePortalLearning(request, env, user, body);
    if (learning) return learning;
    const academic = await handlePortalAcademics(request, env, user, body);
    if (academic) return academic;
    if (user.role !== "owner" && action === "attendance" && !(await portalFeatureAllowed(db,user,"attendance"))) {
      return json({error:"The owner has disabled attendance access for your account."},403);
    }
    if (action === "roster" && user.role !== "owner") {
      const canViewStudents=user.role==="teacher"&&await portalFeatureAllowed(db,user,"students");
      const canTakeAttendance=(user.role==="teacher"||user.role==="helper")&&await portalFeatureAllowed(db,user,"attendance");
      if(!canViewStudents&&!canTakeAttendance)return json({error:"The owner has disabled roster access for your account."},403);
    }
    if (action === "roster" && method === "GET") return json(await getRoster(db, user));
    if (url.pathname === "/portal/api/owner/password" && method === "PUT") {
      if (user.role !== "owner") return json({error:"Only the owner can change the owner password."},403);
      await changeOwnerPassword(env,body);
      return json({saved:true,signInAgain:true});
    }
    if (action === "attendance" && method === "GET") {
      const day = validDay(url.searchParams.get("date")).value;
      return json(await readAttendance(db, user, day, url.searchParams.get("teacherId")));
    }
    if (action === "attendance" && method === "POST") return json(await saveAttendance(db, user, body));
    if (user.role !== "owner") return json({ error: "Only the owner can use this page." }, 403);
    if (action === "teachers" && method === "PUT") return json(await teacherRecord(db, body));
    if (action === "students" && method === "PUT") return json(await studentRecord(db, body));
    if (action === "helpers" && method === "PUT") return json(await helperRecord(db, body));
    if (action === "controls" && (method === "GET" || method === "PUT")) {
      return json(await ownerControls(db, url.searchParams, body, method));
    }
    if (action === "reports" && method === "GET") return json(await reports(env, url.searchParams));
    return json({ error: "This page could not be found." }, 404);
  } catch (error) {
    if (error instanceof PortalInputError) return json({ error: error.message }, error.status);
    if (error?.expose === true && error?.status >= 400 && error?.status < 500) {
      return json({ error: error.message }, error.status);
    }
    if (error?.message?.includes("UNIQUE constraint failed")) {
      return json({ error: "That name, phone number, or username is already in use." }, 409);
    }
    console.error("SFA portal data operation failed", action);
    return json({ error: "The portal could not complete this request. Try again or contact the owner." }, 500);
  }
}
