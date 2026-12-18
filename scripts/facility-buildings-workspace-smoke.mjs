#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workspace = await readFile(new URL("../components/buildings/FacilityStructureWorkspace.tsx", import.meta.url), "utf8");
const workspaceStyles = await readFile(new URL("../components/buildings/FacilityStructureWorkspace.module.css", import.meta.url), "utf8");
const live = await readFile(new URL("../app/(protected)/live-infrastructure/page.tsx", import.meta.url), "utf8");
const twin = await readFile(new URL("../app/(protected)/digital-twin/page.tsx", import.meta.url), "utf8");
const modules = await readFile(new URL("../lib/moduleRegistry.ts", import.meta.url), "utf8");
const mobile = await readFile(new URL("../components/navigation/mobileNavConfig.ts", import.meta.url), "utf8");
const service = await readFile(new URL("../services/facilityService.ts", import.meta.url), "utf8");
const infrastructureDrawer = await readFile(new URL("../components/modules/InfrastructureDetailDrawer.tsx", import.meta.url), "utf8");

assert.doesNotMatch(modules, /label: "Live"/);
assert.doesNotMatch(mobile, /label: "Live"/);
assert.match(live, /redirect\("\/digital-twin"\)/);
assert.match(infrastructureDrawer, /posture\?\.route \|\| "\/hardware-devices"/);

for (const source of ["infrastructureOperations", "platformTwin", "platformUtilityTelemetry", "platformIncidents", "platformEdgeHistory", "platformCameraInfrastructure"]) {
  assert.match(twin, new RegExp(`facilityService\\.${source}\\(`));
}
for (const route of ["/hardware-devices", "/cameras", "/alerts", "/services", "/maintenance"]) assert.match(twin, new RegExp(route));

for (const contract of ["estateStructure", "createBuilding", "createHome", "updateHome", "listRooms", "listEstateUsers"]) assert.match(workspace, new RegExp(`facilityService\\.${contract}\\(`));
assert.match(workspace, /home\.building_id/);
assert.match(workspace, /Standalone homes/);
assert.match(workspace, /Not assigned to a building/);
assert.match(workspace, /data-building-row/);
assert.match(workspace, /data-floor-row/);
assert.match(workspace, /data-home-row/);
assert.match(workspaceStyles, /\[data-building-row\].*::before/s);
assert.match(workspaceStyles, /\[data-floor-row\].*::before/s);
assert.match(workspaceStyles, /\[data-home-row\].*::before/s);
assert.match(workspace, /place-items-center.*backdrop-blur-\[5px\]/);
assert.match(workspace, /max-w-\[610px\]/);
assert.match(workspace, /setOpenBuildings/);
assert.match(workspace, /setOpenFloors/);
assert.match(workspace, /setOpenHome/);
assert.match(workspace, /serviceBindings\(form\)/);
for (const binding of ["utility_token", "water_service", "gas_service", "internet_service", "service_charge", "other_facility_fees"]) assert.match(workspace, new RegExp(binding));
for (const action of ["Manage Access", "View Rooms", "Open Utilities", "Occupancy"]) assert.match(workspace, new RegExp(action));

// Buildings/Home Registry consolidation -- the old standalone /homes and
// /occupancy pages now redirect here rather than staying independently
// reachable, including from this workspace's own Quick Actions/Registry
// Attention panels (previously the exact "old UI reachable through Quick
// Actions" problem the consolidation pass exists to fix).
assert.doesNotMatch(workspace, /href="\/homes(\?|")/);
assert.doesNotMatch(workspace, /href="\/occupancy"/);
assert.match(workspace, /setPanel\(\{ kind: "occupancy" \}\)/);
assert.match(workspace, /searchParams\?\.get\("panel"\) === "occupancy"/);
for (const projection of ["data-home-identity", "data-home-detail", "Utilities & meters", "Current members", "Resident invitations"]) assert.match(workspace, new RegExp(projection));
for (const contextualContract of ["listHomeUsers", "inviteHomeUser"]) assert.match(workspace, new RegExp(`facilityService\\.${contextualContract}\\(`));
assert.match(workspace, /EllipsisVertical/);
assert.match(workspace, /WorkspacePanel/);
assert.match(workspace, /kind: "occupancy"/);
assert.match(workspace, /Open advanced member controls/);
assert.match(workspaceStyles, /grid-template-columns: minmax\(0, 1fr\) 56px 42px 42px 16px/);
assert.match(workspace, /facility:realtime-event/);
assert.doesNotMatch(workspace, /Green Smart Estate|John Doe|Calorie Block|Unit 5B/);
assert.doesNotMatch(workspace, /const\s+(?:homes|buildings|residents)\s*=\s*\[[^\]]+\]/s);

for (const route of ["/facility/estate-structure", "/facility/buildings", "/facility/homes"]) assert.ok(service.includes(route));
assert.ok(service.includes("`/facility/homes/${homeId}/rooms`"));

console.log("Facility Buildings workspace smoke passed.");

const shell = await readFile(new URL("../app/(protected)/oyi-home-preview/FacilityHomePreview.tsx", import.meta.url), "utf8");
assert.match(shell, /buildingsComposer = workspace === "estate-structure" && pathname === "\/estate-structure"/);
assert.doesNotMatch(workspace, /bg-\[#0|Move-in date|No recorded issues/);
assert.match(workspace, /sources\.memberships === "available"/);
assert.match(workspace, /response\.estate_id !== structure\.estate\.id/);
assert.match(workspace, /memberRead\.value\.home_id === home\.id/);
assert.match(workspace, /openEditor\(null, building\.id\)/);
assert.match(workspace, /Power \/ electricity/);
assert.match(workspace, /row\.status === "active" \? row\.users\.avatar_url/);
assert.match(workspaceStyles, /\.surface\{[^}]*background:var\(--card\)/);

assert.match(workspace, /data-home-editor/);
assert.match(workspace, /<OisDrawer appearance="workspace"/);
assert.match(workspace, /data-occupancy-list/);
assert.doesNotMatch(workspace, /min-w-\[620px\]/);
assert.equal((workspace.match(/<details className=\{styles.editorSection\}>/g) || []).length, 3);
for (const key of ["gate_code", "electricity_kct", "electricity_kctn"]) assert.match(workspace, new RegExp('field\\("' + key + '", "[^"]+", true\\)'));

const messages = await readFile(new URL("../app/(protected)/messages/page.tsx", import.meta.url), "utf8");
assert.match(workspace, /memberRead === "available" \? primaryMember/);
assert.match(workspace, /primary\.users\.id !== actorId/);
assert.match(workspace, /messages\?resident=/);
const residentCall = await readFile(new URL("../components/buildings/PilotResidentCall.tsx", import.meta.url), "utf8");
assert.match(workspace, /<PilotResidentCall/);
assert.match(residentCall, /NEXT_PUBLIC_OYI_INTERNAL_CALL_PILOT === "true"/);
assert.match(residentCall, /disabled title="Calling is not available yet"/);
assert.doesNotMatch(workspace, /tel:|sms:|openDirect\(|sendMessage\(/);
assert.match(messages, /residentFocus \? threads\.filter\(thread => thread\.kind === "direct" && thread\.peer\?\.id\?\.toLowerCase\(\) === residentFocus\)/);
assert.match(messages, /Showing existing conversations with the selected resident/);
