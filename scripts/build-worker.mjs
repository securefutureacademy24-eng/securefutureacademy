import fs from "node:fs/promises";
import { createHash } from "node:crypto";

const portalDir = "worker/src/portal/";
const [source, auth, data, messaging, html, notifications, academics, learning, landingSource, logo, signature, favicon] = await Promise.all([
  fs.readFile("worker/src/automation.mjs", "utf8"),
  ...["portal-auth.mjs", "portal-data.mjs", "portal-messaging.mjs", "index.html", "portal-notifications.mjs", "portal-academics.mjs", "portal-learning.mjs"]
    .map(file => fs.readFile(portalDir + file, "utf8")),
  fs.readFile("site/index.html", "utf8"),
  fs.readFile(portalDir + "academy-logo.jpg"),
  fs.readFile(portalDir + "academy-signature.png"),
  fs.readFile("site/favicon.svg")
]);

const portalHtml = html.replaceAll("{{ACADEMY_LOGO}}", "data:image/jpeg;base64," + logo.toString("base64"))
  .replace("{{ACADEMY_SIGNATURE}}", "data:image/png;base64," + signature.toString("base64"))
  .replaceAll("{{ACADEMY_FAVICON}}", "data:image/svg+xml;base64," + favicon.toString("base64"));
const landingHtml=landingSource.replaceAll("{{ACADEMY_LOGO}}","data:image/jpeg;base64,"+logo.toString("base64"))
  .replaceAll("{{ACADEMY_FAVICON}}","data:image/svg+xml;base64,"+favicon.toString("base64"));

const sha = value => createHash("sha256").update(value).digest("base64");
const scripts = [...portalHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
if (!scripts.length) throw new Error("No portal script found");
const csp = "default-src 'none'; script-src " + scripts
  .map(script => "'sha256-" + sha(script[1].replace(/\r\n?/g, "\n")) + "'").join(" ") +
  "; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
let worker = source.replace(/\r\n/g, "\n");
function replace(before, after) {
  if (!worker.includes(before)) throw new Error("Worker patch missing: " + before.slice(0, 100));
  worker = worker.replace(before, after);
}

replace('    if (path === "/" && request.method === "GET") {', `    if ((path === "/login_page" || path === "/portal" || path === "/portal/" || path.startsWith("/portal/")) && path !== "/portal/api" && !path.startsWith("/portal/api/")) {
      if (request.method !== "GET") return new Response(null,{status:405});
      return new Response(portalDocument, {headers: {
        "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": portalCSP,
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"
      }});
    }
    if (path.startsWith("/portal/api/")) {
      try {
        if (path.startsWith("/portal/api/device/")) return await handleSmsDevice(request,env,(req,e,user,body) =>
          handlePortalMessaging(req,e,user,handlePortalData,body));
        return await handlePortalAuth(request,env,(req,e,user,body) =>
          handlePortalMessaging(req,e,user,handlePortalData,body));
      } catch {
        console.error("SFA portal request failed; check the portal database setup");
        return portalJson({error:"The dashboard could not complete the request. Check the database setup."},500);
      }
    }
    if (path === "/whatsapp-status" || path === "/kapso-status") return metaDeliveryWebhook(request,env);
    if (path === "/" && request.method === "GET") {`);
replace('return new Response("Secure Future Academy test receiver");', 'return new Response(landingDocument,{headers:{"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":portalCSP,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});');
replace('await scheduledAttendance(controller, env);', 'await portalScheduledAttendance(controller, env);');
replace('async function sendOnce(env, id, to, template, values, guard = async () => true) {', `async function sendOnce(env, id, to, template, values, guard = async () => true, transport = null) {
  if (!(await notificationAllowed(env))) return;
  if (env.notificationChannel === "sms") id = "sms-" + id;`);
replace('  if (!(await guard())) {', '  if (!(await notificationAllowed(env)) || !(await guard())) {');
const oldTransport = worker.indexOf("  let state =", worker.indexOf("async function sendOnce"));
const afterTransport = worker.indexOf('  if (state !== "accepted") console.error(', oldTransport);
if (oldTransport < 0 || afterTransport < 0) throw new Error("Missing outbound transport replacement");
worker = worker.slice(0, oldTransport) + `  const result = transport ? await transport() : env.notificationChannel === "sms"
    ? await smsSend(env, to, template, values, id) : await providerSend(env, id, to, template, values);
  const {state, providerId, detail, language} = result;
  await db.prepare("UPDATE sfa_outbound SET status = ?, provider_id = COALESCE(provider_id,?) WHERE message_key = ? AND status = 'sending'")
    .bind(state, providerId || null, id).run();
` + worker.slice(afterTransport);
replace('  if (env.SFA_SEND !== "live" || !env.YCLOUD_API_KEY ||', `  const config = portalMessagingConfig(env);
  if (env.SFA_SEND !== "live" || !config.configured || config.sandbox ||`);
replace('  if (!env.YCLOUD_API_KEY || !event.id) {\n    console.info("SFA outbound test needs the YCloud API key and a live event ID");',
  `  const config = portalMessagingConfig(env);
  if (!config.configured || config.sandbox || !event.id) {
    console.info("SFA outbound test needs a production sender and live event ID. Use the dashboard test for sandbox senders.");`);

const units = [auth, data, messaging, notifications, academics]
  .map(code => code.replace(/^import .*from "\.\/[^\"]+";\s*/gm, "").replace(/^export /gm, ""));
units.push("const {handlePortalLearning,ensurePortalLearningSchema} = (() => {\n" + learning
  .replace(/^import .*from "\.\/[^"]+";\s*/gm, "").replace(/^export /gm, "") +
  "\nreturn {handlePortalLearning,ensurePortalLearningSchema};\n})();");
worker += "\n\nconst landingDocument = " + JSON.stringify(landingHtml) + ";\nconst portalDocument = " + JSON.stringify(portalHtml) + ";\nconst portalCSP = " + JSON.stringify(csp) + ";\n\n" + units.join("\n");
await fs.mkdir("worker/dist", { recursive: true });
const outputPath=process.env.SFA_WORKER_BUILD_OUTPUT||"worker/dist/index.mjs";
await fs.writeFile(outputPath, worker);
console.log("Built " + outputPath + " with portal UI, API, and D1-backed handlers.");
