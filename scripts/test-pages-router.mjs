import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";

const source = await fs.readFile(new URL("../dist/_worker.js", import.meta.url), "utf8");
const landing = await fs.readFile(new URL("../dist/index.html", import.meta.url), "utf8");
const page = await fs.readFile(new URL("../dist/portal/index.html", import.meta.url), "utf8");
assert.ok(landing.includes("<title>Academy Portal</title>"), "landing page uses the requested Academy Portal title");
assert.ok(!/attendance/i.test(landing), "landing page avoids attendance-focused branding");
assert.ok(page.includes("<title>Academy Portal</title>"), "portal browser title uses the requested Academy Portal name");
assert.ok(!page.includes("{{ACADEMY_LOGO}}") && (page.match(/src="data:image\/jpeg;base64,/g)||[]).length>=2, "all portal logo images are embedded in the built page");
assert.ok(!page.includes("{{ACADEMY_FAVICON}}") && page.includes('rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,'), "portal pages embed the academy favicon");
assert.ok(!landing.includes("{{ACADEMY_FAVICON}}") && landing.includes('rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,'), "landing page embeds the same academy favicon");
assert.ok(page.includes('make("h1", {}, "Academy Portal")'), "sign-in heading uses the requested portal name");
assert.ok(page.includes('sidebarToggle.textContent=""') && page.includes('setAttribute("aria-label"'), "sidebar toggle is icon-only and keeps an accessible name");
const inlineScripts=[...page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
assert.ok(inlineScripts.length,"portal includes its app script");
for(const script of inlineScripts)new vm.Script("(async()=>{"+script[1]+"\n})");
assert.ok(page.includes('const academySignature = "data:image/png;base64,'), "Pages output embeds the supplied academy signature");
assert.ok(!page.includes("{{ACADEMY_SIGNATURE}}"), "Pages output has no unresolved signature marker");
assert.ok(page.includes('["conversation", "Message the owner"]'), "students see one clear owner-message tab");
assert.ok(page.includes('["inbox", "Student conversations"]'), "owners see the matching conversation inbox tab");
assert.ok(!page.includes('"Messages to owner"') && !page.includes('"Student inbox"'), "the same conversation is not presented as two confusing feature names");
assert.ok(page.includes('button("Move up"') && page.includes('button("Move down"'), "owner can reorder student learning sections");
assert.ok(page.includes('button("Delete section"') && page.includes('action:"deleteTab"'), "owner can confirm deletion of learning sections");
assert.ok(page.includes('button("Delete"') && page.includes('action:"deleteItem"'), "owner can confirm deletion of individual learning resources");
assert.ok(page.includes('"Nested tab"') && page.includes('"Drive link card"'), "owner can build nested learning categories and linked material cards");
assert.ok(page.includes('class:"learning-home-grid"') && page.includes('class:"learning-banner"') && page.includes("Open material ↗"), "students browse icon category cards, then breadcrumb and linked-material views");
assert.ok(page.includes(["030952","19898"].join("")), "academy public contact number is used in portal branding");
assert.ok(page.includes('.grid-two{grid-template-columns:minmax(0,1fr)}'), "two-pane views stack on narrow mobile screens");
assert.ok(page.includes('.academic-report-summary{grid-template-columns:repeat(2,minmax(0,1fr))}'), "report summary cards remain a compact two-column layout on mobile");
assert.ok(page.includes('<meta name="viewport" content="width=device-width,initial-scale=1">'), "mobile browsers use the device viewport scale");
assert.ok(page.includes('.nav{margin:auto;max-width:75rem;display:flex;gap:.24rem;overflow:auto;'), "portal navigation remains horizontally scrollable on narrow screens");
assert.ok(page.includes('.table-scroll{overflow:auto;'), "wide management tables scroll within their cards on narrow screens");
assert.ok(page.includes('button("Download filtered attendance CSV"'), "teachers can download their filtered attendance records");
assert.ok(page.includes('button("Download student records CSV"'), "owner can download the filtered student roster");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const { default: worker } = await import(moduleUrl);
const assets = {
  async fetch(request) {
    return new Response(new URL(request.url).pathname, { status: 200 });
  }
};

let forwardedPath = "",forwardedMethod="",forwardedBody="";
const backend = {
  async fetch(request) {
    forwardedPath = new URL(request.url).pathname;
    forwardedMethod=request.method;
    forwardedBody=request.method==="GET"?"":await request.text();
    return Response.json({ user: null });
  }
};

let response = await worker.fetch(new Request("https://portal.test/"), { ASSETS: assets });
assert.equal(response.status, 200);
assert.equal(await response.text(), "/");

response = await worker.fetch(new Request("https://portal.test/portal"), { ASSETS: assets });
assert.equal(response.status, 200);
assert.equal(await response.text(), page);

response = await worker.fetch(new Request("https://portal.test/portal/attendance"), { ASSETS: assets });
assert.equal(response.status, 200);
assert.equal(await response.text(), page);

response = await worker.fetch(new Request("https://portal.test/login_page"), { ASSETS: assets });
assert.equal(response.status, 200);
assert.equal(await response.text(), page);

response = await worker.fetch(new Request("https://portal.test/portal/api/session"), { ASSETS: assets, SFA_BACKEND: backend });
assert.equal(response.status, 200);
assert.equal(forwardedPath, "/portal/api/session");
assert.deepEqual(await response.json(), { user: null });

response = await worker.fetch(new Request("https://portal.test/portal/api/teachers",{
  method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({id:"archived-teacher"})
}), { ASSETS: assets, SFA_BACKEND: backend });
assert.equal(response.status,200);
assert.equal(forwardedPath,"/portal/api/teachers");
assert.equal(forwardedMethod,"DELETE","Pages proxy preserves delete methods for authenticated API handlers");
assert.deepEqual(JSON.parse(forwardedBody),{id:"archived-teacher"},"Pages proxy forwards JSON delete bodies intact");

response = await worker.fetch(new Request("https://portal.test/portal/api/session"), { ASSETS: assets });
assert.equal(response.status, 503);
assert.match((await response.json()).error, /service is not connected/i);

console.log("Pages router checks passed: portal asset, API service binding, and missing-binding response.");
