import { spawnSync } from "node:child_process";

const output=process.env.SFA_WORKER_BUILD_OUTPUT;
if(!output)throw new Error("Set SFA_WORKER_BUILD_OUTPUT to a writable temporary bundle path.");
const env={...process.env,SFA_WORKER_BUILD_OUTPUT:output};
const build=spawnSync(process.execPath,["scripts/build-worker.mjs"],{stdio:"inherit",env});
if(build.status!==0)process.exit(build.status||1);
const check=spawnSync(process.execPath,["--check",output],{stdio:"inherit"});
if(check.status!==0)process.exit(check.status||1);
console.log("Worker build and syntax check passed.");
