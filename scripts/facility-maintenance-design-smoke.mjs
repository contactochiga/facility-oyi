import fs from "node:fs";
import assert from "node:assert/strict";
const page = fs.readFileSync("app/(protected)/maintenance/page.tsx", "utf8");
const style = fs.readFileSync("app/(protected)/maintenance/MaintenanceWorkspace.module.css", "utf8");
assert.match(page, /styles\.workspace/);
assert.match(page, /aria-label="Maintenance workspace" className=\{styles\.tabs\}/);
assert.match(page, /aria-pressed=\{view===key\}/);
assert.match(page, /styles\.workOrderTable/);
assert.match(page, /styles\.workOrderCards/);
assert.match(style, /var\(--ink,/);
assert.match(style, /var\(--card,/);
assert.match(style, /min-height:\s*44px/);
assert.match(style, /@media \(max-width: 860px\)[\s\S]+\.workOrderTable \{ display:none/);
for (const action of ["maintenanceService.list","maintenanceService.create","maintenanceService.update","maintenanceService.timeline","setSelected","setFilter"]) {
  assert.ok(page.includes(action), `Existing maintenance flow disappears: ${action}`);
}
console.log("Maintenance theme, responsive work orders, and unchanged workflow wiring passed.");
