import fs from "node:fs/promises";
import { createHash } from "node:crypto";

const [rawSource, rawLanding, logo, signature, favicon] = await Promise.all([
  fs.readFile(new URL("../worker/src/portal/index.html", import.meta.url), "utf8"),
  fs.readFile(new URL("../site/index.html", import.meta.url), "utf8"),
  fs.readFile(new URL("../worker/src/portal/academy-logo.jpg", import.meta.url)),
  fs.readFile(new URL("../worker/src/portal/academy-signature.png", import.meta.url)),
  fs.readFile(new URL("../site/favicon.svg", import.meta.url))
]);
const source = rawSource.replaceAll("{{ACADEMY_LOGO}}", "data:image/jpeg;base64," + logo.toString("base64"))
  .replace("{{ACADEMY_SIGNATURE}}", "data:image/png;base64," + signature.toString("base64"))
  .replaceAll("{{ACADEMY_FAVICON}}", "data:image/svg+xml;base64," + favicon.toString("base64"));
const landing = rawLanding.replaceAll("{{ACADEMY_LOGO}}", "data:image/jpeg;base64," + logo.toString("base64"))
  .replaceAll("{{ACADEMY_FAVICON}}", "data:image/svg+xml;base64," + favicon.toString("base64"));
const scripts = [
  ...source.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g),
  ...landing.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)
];
if (!scripts.length) throw new Error("Portal and landing HTML have no inline scripts to secure.");

const scriptHashes = scripts.map(({ 1: body }) => {
  const normalized = body.replace(/\r\n?/g, "\n");
  return `'sha256-${createHash("sha256").update(normalized).digest("base64")}'`;
}).join(" ");
const csp = `default-src 'none'; script-src ${scriptHashes}; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;

const output = new URL("../dist/", import.meta.url);
await fs.rm(output, { recursive: true, force: true });
await fs.mkdir(output, { recursive: true });
await fs.writeFile(new URL("index.html", output), landing);
await fs.mkdir(new URL("portal/", output), {recursive:true});
await fs.mkdir(new URL("login_page/", output), {recursive:true});
await fs.writeFile(new URL("portal/index.html", output), source);
await fs.writeFile(new URL("login_page/index.html", output), source);
await fs.writeFile(new URL("sfa-portal-shell.html", output), source);
await fs.writeFile(new URL("sfa-login-shell.html", output), source);
await fs.writeFile(new URL("_headers", output), `/*\n  Content-Security-Policy: ${csp}\n  Cache-Control: no-store\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n`);
await fs.writeFile(new URL("_worker.js", output), `const portalDocument = ${JSON.stringify(source)};
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/portal/api" || url.pathname.startsWith("/portal/api/")) {
      if (!env.SFA_BACKEND) {
        return Response.json({ error: "The attendance service is not connected yet." }, { status: 503 });
      }
      return env.SFA_BACKEND.fetch(request);
    }
    if (url.pathname === "/login_page" || url.pathname === "/login_page/") {
      return new Response(portalDocument, {headers:{"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":${JSON.stringify(csp)},"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
    }
    if (url.pathname === "/portal" || url.pathname === "/portal/" || url.pathname.startsWith("/portal/")) {
      return new Response(portalDocument, {headers:{"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":${JSON.stringify(csp)},"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
    }
    return env.ASSETS.fetch(request);
  }
};
`);
console.log("Built Pages assets and API proxy in dist/.");
