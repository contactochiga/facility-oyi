import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read = path => fs.readFileSync(path, "utf8");
for (const path of [
  "app/(protected)/overview/page.tsx",
  "app/(protected)/facility-intelligence/page.tsx",
  "app/(protected)/oyi-home-preview/page.tsx",
]) assert.match(read(path), /redirect\("\/home"\)/, path);
assert.match(read("app/(protected)/first-run/page.tsx"), /router.replace\("\/home"\)/);
assert.match(read("app/(protected)/layout.tsx"), /pathname \|\| "\/home"/);
assert.ok(read("middleware.ts").includes('pathname === "/overview" || pathname === "/facility-intelligence"'));
assert.match(read("middleware.ts"), /"\/home\/:path\*"/);
assert.doesNotMatch(read("lib/moduleRegistry.ts"), /href: "\/overview"/);
assert.doesNotMatch(read("components/navigation/mobileNavConfig.ts"), /href: "\/overview"/);
assert.match(read("services/facilityService.ts"), /API.get\("\/facility\/overview"\)/);
assert.equal(fs.existsSync("components/overview/FacilityOverviewDashboard.tsx"), false);

const code = ts.transpileModule(read("lib/facilityHomeStarters.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
}).outputText;
const sandbox = {exports:{}};
vm.runInNewContext(code, sandbox);
const starters = sandbox.exports.facilityHomeStarters;
const keys = (permissions, threads = []) => Array.from(starters(permissions, threads), s => s.key);
const all = ["support.read", "visitors.manage", "services.read", "community.read", "cameras.view"];
assert.deepEqual(keys(all), ["maintenance", "access", "community"]);
assert.deepEqual(keys(all, [{module:"community"},{module:"community"},{module:"services"}]), ["community","maintenance","access"]);
assert.deepEqual(keys(["support.read"],[{module:"community"},{module:"community"}]), ["maintenance"]);
assert.deepEqual(keys(["devices.read","notifications.read","services.read"],[{module:"devices"}]), []);
assert.deepEqual(keys([], [{module:"community"}]), []);
const assistant = read("components/shell/FacilityAssistantSheet.tsx");
assert.match(assistant, /inline && inlineReady && !error && !busy/);
assert.match(assistant, /facilityHomeStarters\(context\?\.permissions \|\| \[\], threads\)/);
assert.match(assistant, /function chooseStarter\(prompt: string\) \{\s*setInput\(prompt\)/);
assert.match(assistant, /pathname = inline \? "\/home" : currentPath/);
console.log("Facility Home entry, bookmark redirects and permission-scoped starters passed");
