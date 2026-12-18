#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const modules = await readFile(new URL("../lib/moduleRegistry.ts", import.meta.url), "utf8");
const topbar = await readFile(new URL("../components/shell/ShellTopbar.tsx", import.meta.url), "utf8");
const sidebar = await readFile(new URL("../components/shell/Sidebar.tsx", import.meta.url), "utf8");
const assistant = await readFile(new URL("../components/shell/FacilityAssistantSheet.tsx", import.meta.url), "utf8");
const assistantShell = await readFile(new URL("../components/oyi-shell/OyiInteractionShell.tsx", import.meta.url), "utf8");
const assistantStyles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
const launcher = await readFile(new URL("../components/oyi-shell/OyiLauncher.tsx", import.meta.url), "utf8");
const orb = await readFile(new URL("../components/oyi-shell/OyiOrb.tsx", import.meta.url), "utf8");
const mobileFooter = await readFile(new URL("../components/navigation/MobileModuleFooter.tsx", import.meta.url), "utf8");
const mobileConfig = await readFile(new URL("../components/navigation/mobileNavConfig.ts", import.meta.url), "utf8");
const sidebarContent = await readFile(new URL("../components/shell/SidebarContent.tsx", import.meta.url), "utf8");
const legacyRoute = await readFile(new URL("../app/(protected)/facility-intelligence/page.tsx", import.meta.url), "utf8");

const expected = [
  ["Overview", "/overview"], ["Buildings", "/estate-structure"],
  ["Assets", "/hardware-devices"], ["Security", "/security-access"], ["Utilities", "/services"],
  ["Environment", "/environment"], ["Access", "/traffic"], ["Maintenance", "/maintenance"],
  ["Community", "/community"], ["Finance", "/wallets"],
];

for (const [label, href] of expected) {
  assert.match(modules, new RegExp(`label: "${label}"[^\\n]+href: "${href.replaceAll("/", "\\/")}"`));
}
assert.doesNotMatch(modules, /label: "Live"/);
assert.doesNotMatch(mobileConfig, /label: "Live"/);
assert.doesNotMatch(modules, /label: "Operational Intelligence"/);
assert.match(sidebar, />\s*Oyi\s*<\/div>/);
assert.match(sidebar, />\s*Facility Operations\s*<\/div>/);
assert.ok(sidebar.includes('<ConsumerIdentityOrb />'));
assert.doesNotMatch(sidebar, /Infrastructure operating system/);
for (const removed of ["Search anything", "FacilityContextualOyiButton", "ChevronDown", "estateLabel"]) {
  assert.doesNotMatch(topbar, new RegExp(removed));
}
assert.match(assistant, /title="Oyi"/);
assert.match(assistant, /subtitle="Facility Intelligence"/);
assert.match(assistant, /OyiInteractionShell/);
assert.match(assistant, /activeIntelligenceContext/);
assert.match(assistantShell, /data-oyi-interaction-shell="true"/);
assert.match(assistantShell, /OyiProcessingRow/);
assert.match(assistantStyles, /md:w-\[400px\]/);
assert.match(assistantStyles, /h-\[min\(560px/);
assert.match(assistantStyles, /bg-\[#07101a\]/);
assert.match(launcher, /OyiOrb/);
assert.doesNotMatch(launcher, /Sparkles/);
assert.match(orb, /oyi-shell-orb/);
assert.ok(orb.includes("<ConsumerIdentityOrb />"));
const identity = await readFile(new URL("../components/oyi-shell/ConsumerIdentityOrb.tsx", import.meta.url), "utf8");
assert.match(identity, /import \{ OyiOrb \} from "oyi-interaction"/);
assert.match(identity, /size="identity" state="idle"/);
assert.match(assistantStyles, /h-14 w-14/);
assert.match(assistantStyles, /\.oyi-shell-orb \{[\s\S]*?bg-transparent/);
const orbPaint = await readFile(new URL("../app/styles/consumer-orb.css", import.meta.url), "utf8");
assert.match(orbPaint, /#1765b6 0%,#124f99 32%,#0d3874 65%,#092b5b 100%/);
assert.match(orbPaint, /\.oyi-orb-halo \{ display:none; \}/);
const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
assert.ok(manifest.dependencies["oyi-interaction"].endsWith("#7862d2a4a403a8461d0106cebe32fc34993ffa09"));
assert.doesNotMatch(mobileFooter, /Sparkles/);
assert.doesNotMatch(mobileFooter, /Open Oyi Facility Intelligence/);
assert.match(sidebar, /w-\[236px\]/);
assert.match(sidebarContent, /min-h-9/);
assert.match(sidebarContent, /size=\{16\}/);
assert.doesNotMatch(sidebarContent, /shadow-\[0_12px_30px/);
assert.doesNotMatch(sidebarContent, /h-7 w-7 shrink-0 items-center justify-center rounded-lg border/);
assert.match(legacyRoute, /redirect\("\/overview\?oyi=open"\)/);
console.log("Facility commercial shell smoke passed.");
