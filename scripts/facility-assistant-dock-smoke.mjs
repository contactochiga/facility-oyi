import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const read = path => fs.readFileSync(path, "utf8");
const transpile = path => ts.transpileModule(read(path), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2021}}).outputText;
const sandbox = {exports:{}};
vm.runInNewContext(transpile("lib/facilityAssistantRoutes.ts"),sandbox);
const {hasFacilityAssistantDock,facilityAssistantRoutes,facilityAssistantFilters,isFacilityAssistantPageLink}=sandbox.exports;
for (const route of ["/alerts","/automation","/cameras","/community","/digital-twin","/environment","/estate-structure","/facility-administration","/hardware-devices","/maintenance","/messages","/security-access","/services","/traffic","/wallets","/water","/homes/id/rooms","/homes/id/users"]) {
  assert.equal(hasFacilityAssistantDock(route),true,route);
}
assert.equal(facilityAssistantRoutes.length,16);
for (const route of ["/home","/login","/first-run","/super-admin","/digital-twin/luna","/overview","/hardware-devices-not-real","/homes/id/details"]) assert.equal(hasFacilityAssistantDock(route),false,route);
assert.deepEqual({...facilityAssistantFilters(new URLSearchParams("tab=profile&homeId=unit-a&token=secret&value=secret&deviceId=https://test.invalid"))},{tab:"profile",homeId:"unit-a"});
for (const route of ["javascript:alert(1)","https://example.test","//example.test","/\\example.test","/home\n","\t/home",null]) assert.equal(isFacilityAssistantPageLink(route),false);
assert.equal(isFacilityAssistantPageLink("/facility-administration?tab=profile"),true);
const shell=read("app/(protected)/oyi-home-preview/FacilityHomePreview.tsx");
assert.match(shell,/workspace && context && hasFacilityAssistantDock\(pathname\)/);
assert.equal((shell.match(/<FacilityAssistantSheet dock/g)||[]).length,1);
assert.equal((shell.match(/<FacilityAssistantSheet inline/g)||[]).length,1);
assert.doesNotMatch(shell,/<FacilityOyiHubLauncher/);
const sheet=read("components/shell/FacilityAssistantSheet.tsx");
assert.match(sheet,/activeContext.scope.estate_id === context\?\.estate_id/);
assert.match(sheet,/activeIntelligenceContext: scopedActiveContext/);
assert.match(sheet,/if \(!message \|\| busy \|\| \(needsVerifiedScope && !inlineReady\)\) return/);
assert.match(sheet,/isFacilityAssistantPageLink\(action.route\)/);
console.log("Facility shared assistant route coverage, estate guards and safe navigation passed");

const greetingNameSource = sheet.match(/function facilityGreetingName\([\s\S]+?(?=function facilityGreeting\()/)?.[0];
assert.ok(greetingNameSource, "Home greeting must retain the Facility identity formatter");
const greetingSandbox = { exports: {} };
const greetingCode = ts.transpileModule(greetingNameSource + "\nexports.format = facilityGreetingName;", {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
}).outputText;
vm.runInNewContext(greetingCode, greetingSandbox);
const formatGreetingName = greetingSandbox.exports.format;
assert.equal(formatGreetingName("Green smart estate", ["GreenSmart Estate"]), "Green smart estate");
assert.equal(formatGreetingName("Green smart estate", ["Other Estate", "GREEN SMART ESTATE"]), "Green smart estate");
assert.equal(formatGreetingName("  Ochiga Idoko  ", ["GreenSmart Estate"]), "Ochiga");
assert.equal(formatGreetingName("   ", ["GreenSmart Estate"]), "");
assert.equal(formatGreetingName(undefined, ["GreenSmart Estate"]), "");
assert.match(sheet, /greetingName \? `[, ]+\${greetingName}` : ""/);
console.log("Facility Home uses a full shared identity, first name for a named operator, and no fallback identity.");
