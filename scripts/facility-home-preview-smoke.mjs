import fs from "node:fs";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const read = (path) => fs.readFileSync(path, "utf8");
const page = read("app/(protected)/oyi-home-preview/FacilityHomePreview.tsx");
const assistant = read("components/shell/FacilityAssistantSheet.tsx");
const view = read("components/oyi-shell/OyiInteractionShell.tsx");
assert.match(read("app/page.tsx"), /redirect\("\/home"\)/);
assert.match(read("middleware.ts"), /"\/home\/:path\*"/);
assert.match(page, /context.estate_id === user.estate_id/);
assert.match(page, /<FacilityAssistantSheet inline \/>/);
assert.doesNotMatch(page, /oyiService|selectEstate/);
assert.match(assistant, /getFacilityConversationScopeKey/);
assert.match(assistant, /activeFacilityConfirmation\(current\.messages, current\.threadId, pathname\)/);
assert.match(assistant, /setInput\(decision\)/);
assert.doesNotMatch(assistant, /confirm_reply/);
assert.match(view, /if \(!props.open \|\| props.inline\) return;/);
const { outputText } = ts.transpileModule(read("lib/facilityConversationConfirmation.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const exports = {};
runInNewContext(outputText, { exports });
const { activeFacilityConfirmation, bindFacilityDecision, facilityDecisionForMessage, isFacilityDecisionAction } = exports;
const ids = { workflow_id: "workflow", action_id: "action" };
const awaiting = {
  id: "message", role: "assistant", requiresConfirmation: true,
  confirmationContext: { route: "/home", threadId: "thread" },
  execution: { status: "pending_confirmation", ...ids },
  confirmations: [ids],
  suggested_actions: [{ action_type: "approval", ...ids }, { action_type: "cancel", ...ids }],
};
assert.equal(activeFacilityConfirmation([awaiting], "thread", "/home"), "message");
for (const messages of [
  [awaiting, { id: "new-message", role: "user" }],
  [{ ...awaiting, pending: true }],
  [{ ...awaiting, confirmationContext: undefined }],
  [{ ...awaiting, execution: { ...awaiting.execution, status: "pending_approval" } }],
  [{ ...awaiting, suggested_actions: [{ action_type: "approval", ...ids, action_id: "other" }] }],
  [{ ...awaiting, confirmations: [{ ...ids, workflow_id: "other" }] }],
]) assert.equal(activeFacilityConfirmation(messages, "thread", "/home"), null);
assert.equal(activeFacilityConfirmation([awaiting], "other-thread", "/home"), null);
assert.equal(activeFacilityConfirmation([awaiting], "thread", "/maintenance"), null);
assert.equal(isFacilityDecisionAction({ action_type: "approval", label: "Review" }), true);
assert.equal(isFacilityDecisionAction({ type: "confirm_reply", prompt: "Other" }), true);
assert.equal(isFacilityDecisionAction({ prompt: "Cancel." }), true);
assert.equal(isFacilityDecisionAction({ route: "/automation", label: "Review automations" }), false);
console.log("Facility Home guarded inline integration and stale approval checks passed.");

assert.equal(facilityDecisionForMessage(" Confirm! "), "confirm");
assert.equal(facilityDecisionForMessage("Confirm and run it"), null);
const pauseAwaiting = { ...awaiting, confirmations: [{ ...ids, capability_key: "facility.automations.event_rule.pause.confirmed" }] };
assert.equal(bindFacilityDecision([awaiting], "thread", "/home", "confirm"), null);
assert.deepEqual({ ...bindFacilityDecision([pauseAwaiting], "thread", "/home", "confirm", "message") }, { ...ids, decision: "confirm" });
assert.equal(bindFacilityDecision([pauseAwaiting], "thread", "/home", "confirm", "old-message"), null);
assert.equal(bindFacilityDecision([pauseAwaiting], "wrong-thread", "/home", "cancel"), null);
assert.equal(bindFacilityDecision([pauseAwaiting], "thread", "/automation", "cancel"), null);
