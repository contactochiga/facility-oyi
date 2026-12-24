import fs from "node:fs";
import assert from "node:assert/strict";
const read = (path) => fs.readFileSync(path,"utf8");
const layout = read("app/(protected)/layout.tsx");
const chrome = read("app/(protected)/oyi-home-preview/FacilityHomePreview.tsx");
const css = read("app/(protected)/oyi-home-preview/preview.css");
const assets = read("app/(protected)/hardware-devices/page.tsx");
assert.match(layout, /facilityModuleForPath\(pathname\)/);
assert.match(layout, /return <FacilityHomePreview workspace=\{workspace\}/);
assert.doesNotMatch(layout, /MobileModuleFooter|TabletModuleRail/);
assert.match(read("lib/moduleRegistry.ts"), /pathname === route \|\| pathname\.startsWith\(route \+ "\/"\)/);
assert.match(chrome, /href="\/account"/);
assert.match(chrome, /aria-label="Sign out"/);
assert.doesNotMatch(chrome, /MobileModuleFooter|selectEstate|oyiService/);
assert.match(chrome, /<ShellTopbar actionsOnly scoped=\{!workspace\} \/>/);
assert.match(chrome, /visibleModules\(user, FACILITY_MODULES\)/);
assert.match(chrome, /<FacilityAssistantSheet dock \/>[\s\S]*?<\/FacilityShellProvider> : context \? <FacilityAssistantSheet inline/);
assert.match(chrome, /localStorage\.setItem\(appearanceKey/);
assert.match(chrome, /workspace \? sections : <div className="fcp-history-stack">\{historyPanel\}/);
assert.match(chrome, /workspace \? mobile && sections : historyPanel/);
assert.match(chrome, /role="dialog" aria-modal="true" aria-label="Facility navigation"/);
const slot = read("components/shell/FacilitySectionSlot.tsx");
assert.match(slot, /createPortal\(/);
assert.match(slot, /if \(!target\?\.host\) return children/);
for (const domain of ["hardware-devices","traffic","maintenance","wallets","environment","community","facility-administration","automation"]) {
  assert.match(read(`app/(protected)/${domain}/page.tsx`), /<FacilitySectionSlot>[\s\S]+<\/FacilitySectionSlot>/);
}
assert.match(css, /\.fcp-workspace\[data-theme=light\]/);
assert.match(css, /prefers-color-scheme:dark/);
assert.match(assets, /aria-label="Assets sections"/);
assert.match(assets, /aria-pressed=\{tab === key\}/);
console.log("Assets and Maintenance share scoped navigation and theme with no duplicate assistant or footer.");

assert.match(css, /--legacy-reading-ink:var\(--ink\)/);
assert.match(css, /@media\(prefers-color-scheme:light\)/);
assert.match(css, /\[role=dialog\] \*/);
assert.match(css, /\[data-workspace=facility-workspace\]/);

assert.match(chrome, /const prime = \["estate-structure", "hardware-devices", "security-access", "maintenance", "community"\]/);
assert.match(chrome, /M9 4v16/);
assert.match(chrome, /Switching is not enabled/);
assert.match(chrome, /aria-label="New conversation"/);
assert.match(css, /flex:0 0 272px/);
assert.match(css, /760px/);
const topbar = read("components/shell/ShellTopbar.tsx");
assert.match(topbar, /useFacilityMessageInbox\(canMessages\)/);
assert.match(topbar, /canNotifications \? window\.setInterval/);

assert.match(chrome, /<Ellipsis size=\{20\}\/>/);
assert.doesNotMatch(chrome, /CircleEllipsis/);
assert.match(chrome, /rect\.right \+ 9/);
assert.match(chrome, /window\.innerHeight - height - 8/);
assert.match(chrome, /querySelectorAll<HTMLDetailsElement>\("details\.fcp-account\[open\]"\)/);
assert.match(css, /\.fcp-more-panel\{position:fixed[^}]*overflow-y:auto/);
assert.match(css, /\.fcp-rail \.fcp-account-menu\{bottom:4px/);
const assistant = read("components/shell/FacilityAssistantSheet.tsx");
assert.match(assistant, /const greetingName = facilityGreetingName\(user\?\.full_name, \[context\?\.estate\?\.name, \.\.\.\(context\?\.available_estates \?\? \[\]\)\.map\(estate => estate\.name\)\]\)/);
assert.match(assistant, /inlineReady \? .*facilityGreeting\(\).*greetingName.*Oyi Facility Operations/);

assert.match(chrome, /<MobileMore modules=\{moreWorkspaces\}/);
assert.match(chrome, /className="fcp-mobile-more-items" ref=\{linksRef\} hidden=\{!expanded\}/);
assert.match(chrome, /aria-expanded=\{expanded\} aria-controls="facility-mobile-more-items"/);
assert.match(chrome, /<span>\{expanded \? "Show less" : "More"\}<\/span>/);
assert.match(css, /\.fcp-mobile-more-items\[hidden\]\{display:none\}/);
assert.match(css, /\.fcp-drawer \.fcp-domains a,\.fcp-mobile-more-toggle\{min-height:44px\}/);
