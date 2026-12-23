#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../app/(protected)/traffic/page.tsx", import.meta.url), "utf8");
const visitors = await readFile(new URL("../components/access/AccessVisitorsView.tsx", import.meta.url), "utf8");
const compatibility = await readFile(new URL("../app/(protected)/visitors/page.tsx", import.meta.url), "utf8");
const registry = await readFile(new URL("../lib/moduleRegistry.ts", import.meta.url), "utf8");
const mobile = await readFile(new URL("../components/navigation/mobileNavConfig.ts", import.meta.url), "utf8");

for (const source of ["visitorService.listToday", "visitorService.list", "facilityService.infrastructureOperations", "facility:realtime-event"]) assert.match(page, new RegExp(source.replaceAll(".", "\\.")));
for (const label of ["Passes created today", "Recorded inside", "Awaiting approval", "Access Points", "Live Access Overview", "Gate Control", "Access Logs", "Unavailable"]) assert.ok(page.includes(label));
assert.match(page, /Not a hardware swipe or gate event log/);
assert.match(page, /does not send remote gate commands/);
assert.match(page, /visitorService\.listToday\(true\)/);
assert.match(page, /row\.estate_id === estateId/);
assert.match(page, /scopedInfra\?\.sources\.devices\?\.available === true/);
assert.match(page, /context\.actor_id === user\.id/);
assert.doesNotMatch(page, /todayVisitors\.length.*Access events|online\|active\|healthy\|connected/);
const securityRegistryLine = registry.split("\n").find((line) => line.includes('key: "security-access"')) || "";
const securityMobileLine = mobile.split("\n").find((line) => line.includes('key: "security-access"')) || "";
for (const alias of ["/traffic", "/visitors"]) {
  assert.ok(securityRegistryLine.includes('"' + alias + '"'));
  assert.ok(securityMobileLine.includes('"' + alias + '"'));
}
assert.doesNotMatch(registry, /key: "traffic-mobility"/);
assert.doesNotMatch(mobile, /key: "traffic-mobility"/);
assert.doesNotMatch(page, />Add Visitor</);
assert.doesNotMatch(page, />Open Gate</);
assert.doesNotMatch(page, /Calorie Block|Main Gate|Pedestrian Gate|RFID Card/);
assert.match(page, /AccessVisitorsView/);
assert.match(page, /activateTab\("visitors"\)/);
assert.match(page, /setVerifyOpen\(true\)/);
assert.match(page, /query\.get\("view"\)/);
assert.doesNotMatch(page, /href="\/visitors"/);
assert.doesNotMatch(page, /RefreshCw|>Refresh</);
assert.match(compatibility, /redirect\("\/traffic\?view=visitors"\)/);
for (const source of ["visitorService.list", "visitorService.verify", "visitorService.timeline", "visitorService.updateStatus", "visitorService.exportReport", "facility:realtime-event"]) assert.match(visitors, new RegExp(source.replaceAll(".", "\\.")));
for (const label of ["Visitor approvals, access lifecycle and visit history", "Visitor Registry", "Verify Visitor", "Visitors today", "Pending", "Approved", "Entered", "Exited", "Attention", "Export"]) assert.match(visitors, new RegExp(label));
assert.match(visitors, /OisDrawer/);
assert.match(visitors, /aria-modal="true"/);
assert.doesNotMatch(visitors, /Lockdown|visitorService\.lockdown/);
console.log("Facility Access workspace smoke passed.");

const assistant = await readFile(new URL("../components/shell/FacilityAssistantSheet.tsx", import.meta.url), "utf8");
const shell = await readFile(new URL("../app/(protected)/oyi-home-preview/FacilityHomePreview.tsx", import.meta.url), "utf8");
for (const pattern of [/SharedOyiComposer/, /controlsLayout="expanded"/, /needsVerifiedScope && !inlineReady/, /if \(dock\) openAssistant\(\)/]) assert.match(assistant, pattern);
assert.match(visitors, /This does not record entry/);
assert.match(visitors, /allowedTransitions\(selected, verified, now\)/);
assert.match(visitors, /hasExactVisitorScope\(candidate, estateId\)/);
assert.match(visitors, /result.visitor, visitor, estateId/);
assert.match(visitors, /Verify code for entry/);
assert.match(visitors, /VisitorProgress/);
assert.doesNotMatch(visitors, /loadOyiCoreExecutionHistory/);

const drawer = await readFile(new URL("../components/ois/OisDrawer.tsx", import.meta.url), "utf8");
const theme = await readFile(new URL("../app/(protected)/oyi-home-preview/preview.css", import.meta.url), "utf8");
assert.match(visitors, /OisDrawer appearance="workspace"/);
assert.match(drawer, /appearance = "default"/);
assert.match(theme, /data-drawer-appearance=workspace[^\{]*\{\s*--ois-canvas-overlay:var\(--card\)/);
assert.match(visitors, /visitor-history-list/);
assert.doesNotMatch(visitors, /OisListItem/);
assert.match(visitors, /visitor-registry/);
assert.match(shell, /showWorkspaceDock && <FacilityAssistantSheet dock/);

await import("./visitor-lifecycle-state-smoke.mjs");
