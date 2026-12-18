#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const [page, compatibility, shell, source, visitor, camera, chat] = await Promise.all([
  "app/(protected)/security-access/page.tsx", "app/(protected)/security/page.tsx",
  "app/(protected)/oyi-home-preview/FacilityHomePreview.tsx", "lib/moduleRegistry.ts",
  "services/visitorService.ts", "services/cameraService.ts", "components/shell/FacilityContextualOyiButton.tsx",
].map(read));

const registry = {};
runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
  exports: registry, require: () => ({ hasPermission: (actor, name) => actor?.permissions?.includes(name) ?? false }),
});
for (const path of ["/security-access", "/security", "/traffic", "/visitors", "/environment", "/cameras", "/cameras/feed"]) {
  assert.equal(registry.facilityModuleForPath(path)?.key, "security-access", path);
}
for (const path of ["/security-accessories", "/traffic-other", "/environmental", "/cameras-other"]) {
  assert.equal(registry.facilityModuleForPath(path), undefined, path);
}
assert.equal(registry.facilityModuleForPath("/hardware-devices")?.key, "hardware-devices");
assert.equal(registry.facilityModuleForPath("/estate-structure")?.key, "estate-structure");
for (const permission of ["cameras.view", "visitors.manage", "devices.read", "estates.read"]) {
  assert.ok(registry.visibleModules({ permissions: [permission] }, registry.FACILITY_MODULES).some(module => module.key === "security-access"));
}
assert.ok(!registry.visibleModules({ permissions: ["wallets.read"] }, registry.FACILITY_MODULES).some(module => module.key === "security-access"));
assert.match(compatibility, /redirect\("\/security-access"\)/);
assert.match(shell, /aria-label="Security & Access sections"/);
assert.match(shell, /securityWorkspace \? context && <FacilityAssistantSheet dock/);
assert.match(shell, /securityWorkspace && !securityChild && context/);
assert.match(shell, /securityChild && securityBack\(\)/);
assert.match(shell, /securityChild && securityBack\(true\)/);
assert.match(shell, /aria-label="Back to Security & Access"/);
assert.match(shell, /securityChild \|\| sectionLabel/);
assert.match(shell, /<div ref=\{setSectionHost\} \/>/);
const traffic = await read("app/(protected)/traffic/page.tsx");
const environment = await read("app/(protected)/environment/page.tsx");
assert.match(traffic, /<FacilitySectionSlot><nav aria-label="Visitors & gates sections"/);
assert.match(environment, /<FacilitySectionSlot><nav aria-label="Environment workspace"/);
assert.match(page, /context\.estate_id === user\.estate_id/);
assert.match(page, /notificationService\.unread\(true\)/);
assert.match(page, /value \?\? "Unavailable"/);
assert.doesNotMatch(page, /FacilityContextualOyiButton/);
assert.match(chat, /Summarize security conditions and response priorities/);
assert.match(page, /visitorService\.lockdown\("emergency"\)/);
assert.match(visitor, /\/facility\/visitors\/actions\/lockdown/);
assert.match(page, /Confirm emergency lockdown/);
assert.match(page, /requestInFlight\.current/);
assert.match(page, /aria-modal="true"/);
assert.match(camera, /createCameraMediaReadClient/);
assert.doesNotMatch(page, /rtsp:\/\/|storage_key|access_token|password|All clear/);
console.log("Unified Facility Security & Access smoke passed.");
