import fs from "node:fs/promises";
import {execFileSync} from "node:child_process";

const files = execFileSync("git",["ls-files","-z"],{encoding:"utf8"}).split("\0").filter(Boolean);
const phonePattern = /(?<!\d)(?:\+?92|0)?3\d{9,10}(?!\d)/;
for (const file of files) {
  // These pages intentionally print the academy's public contact number in their footer and reports.
  if (file === "worker/src/portal/index.html" || file === "site/index.html") continue;
  const bytes = await fs.readFile(file);
  if (bytes.includes(0)) continue;
  const source = bytes.toString("utf8");
  if (phonePattern.test(source)) throw new Error(`Phone number literal found in ${file}`);
}
const automation = await fs.readFile("worker/src/automation.mjs", "utf8");
if (!automation.includes("env.SFA_OWNER_NUMBER") || !automation.includes("env.SFA_ACADEMY_NUMBER")) {
  throw new Error("Worker phone settings must come from runtime secrets.");
}
console.log("Public-source privacy checks passed.");
