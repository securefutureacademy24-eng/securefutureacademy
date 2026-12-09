import fs from "node:fs/promises";

const files = [
  "site/index.html",
  "worker/src/automation.mjs",
  "worker/src/portal/portal-auth.mjs",
  "worker/src/portal/portal-data.mjs",
  "worker/src/portal/portal-messaging.mjs",
  "worker/src/portal/portal-notifications.mjs",
  "scripts/check-public-safety.mjs"
];
for (const file of files) {
  const source = await fs.readFile(file, "utf8");
  if (/\b(?:\+?92|0)?3\d{9,10}\b/.test(source)) throw new Error(`Phone number literal found in ${file}`);
}
const automation = await fs.readFile("worker/src/automation.mjs", "utf8");
if (!automation.includes("env.SFA_OWNER_NUMBER") || !automation.includes("env.SFA_ACADEMY_NUMBER")) {
  throw new Error("Worker phone settings must come from runtime secrets.");
}
console.log("Public-source privacy checks passed.");
