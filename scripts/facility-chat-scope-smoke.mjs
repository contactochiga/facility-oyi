import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { create } from "zustand";

function scopeStore(initial) {
  let state = initial;
  const callbacks = new Set();
  return { getState: () => state, subscribe: (cb) => callbacks.add(cb), set(next) { state = next; callbacks.forEach(cb => cb()); } };
}
function context(estate = "estate-a", actor = "actor-a") {
  return {context:{actor_id:actor,estate_id:estate,home_id:null,surface:"facility",role:"owner"},error:null,switching:false};
}
const session = scopeStore({token:"session-a",user:{id:"actor-a",estate_id:"estate-a"}});
const ctx = scopeStore(context());
let list, read, chat;
const module = {exports:{}};
const require = createRequire(import.meta.url);
// Evaluate the real confirmation helper: the VM does not resolve Next.js path aliases.
const confirmationModule = { exports: {} };
const confirmation = ts.transpileModule(fs.readFileSync("lib/facilityConversationConfirmation.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true,
});
assert.equal(confirmation.diagnostics.length, 0);
runInNewContext(confirmation.outputText, { exports: confirmationModule.exports });
const mocks = {
  "@/lib/facilityConversationConfirmation": confirmationModule.exports,
  zustand:{create},
  "@/lib/auth":{isExpired:()=>false},
  "@/store/useSessionStore":{useSessionStore:session},
  "@/store/useContextStore":{useContextStore:ctx},
  "@/services/oyiService":{oyiService:{listThreads:(...a)=>list(...a),getThreadMessages:(...a)=>read(...a),chat:(...a)=>chat(...a)}},
};
const {outputText,diagnostics} = ts.transpileModule(fs.readFileSync("store/useFacilityConversationStore.ts","utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true,
});
assert.equal(diagnostics.length,0);
runInNewContext(outputText,{exports:module.exports,require:id=>mocks[id]??require(id)});
const state = module.exports.useFacilityConversationStore.getState;
const key = module.exports.getFacilityConversationScopeKey;
const deferred = () => {let resolve; const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const row = (id, estate="estate-a") => ({id,surface:"facility",estate_id:estate,home_id:null});
const history = (id, estate="estate-a") => ({ok:true,thread:row(id,estate),messages:[{id:id+"-msg",thread_id:id,role:"assistant",content:id}]});

list=async()=>({ok:true,threads:[row("old"),row("other"),row("foreign","estate-b")]});
let reads=0;
read=async id=>{reads++;return history(id);};
await state().hydrate({});
assert.equal(state().threadId,null);
assert.equal(state().threads.length,2);
assert.equal(state().messages.length,0);
assert.equal(reads,0,"Home loads titles but does not open the first chat");
await state().restoreThread("old");
assert.equal(state().messages[0].content,"old");
assert.equal(reads,1);
await state().hydrate({force:true});
assert.equal(state().threadId,"old","An in-session refresh preserves an explicitly selected chat");
const oldRestore=deferred(), newRestore=deferred();
read=id=>id==="old"?oldRestore.promise:newRestore.promise;
const a=state().restoreThread("old");
const b=state().restoreThread("other");
newRestore.resolve(history("other"));
await b;
oldRestore.resolve(history("old"));
await a;
assert.equal(state().threadId,"other");
read=async()=>history("old","estate-b");
await state().restoreThread("old");
assert.equal(state().messages.length,0);
assert.equal(state().threadId,null);
read=async id=>history(id);
await state().hydrate({force:true});
assert.equal(state().threadId,null,"Do not substitute a different chat when an explicit read failed");
await state().restoreThread("old");
const late=deferred();
const calls=[];
chat=(args)=>{calls.push(args); return late.promise;};
const send=state().sendMessage({message:"confirm"});
assert.equal(calls.length,1);
assert.equal(calls[0].thread_id,"old");
assert.equal(await state().sendMessage({message:"confirm"}),null);
assert.equal(calls.length,1);
session.set({token:"session-b",user:{id:"actor-a",estate_id:"estate-a"}});
assert.equal(state().messages.length,0);
late.resolve({thread_id:"old",reply:"stale reply"});
assert.equal(await send,null);
assert.equal(state().messages.length,0);
const wrongHydrate=deferred();
list=()=>wrongHydrate.promise;
const h=state().hydrate({});
ctx.set(context("estate-b"));
assert.equal(key(),null);
assert.equal(state().hydratedFor,null);
wrongHydrate.resolve({ok:true,threads:[row("old")]});
await h;
assert.equal(state().messages.length,0);
assert.equal(await state().sendMessage({message:"confirm"}),null);
session.set({token:"session-c",user:{id:"actor-a",estate_id:"estate-b"}});
list=async()=>({ok:true,threads:[]});
await state().hydrate({});
assert.equal(state().hydratedFor,key());
assert.equal(state().messages.length,0);
assert.equal(state().threads.length,0);
assert.equal(await state().sendMessage({message:"test",operationalObject:{estate_id:"estate-a"}}),null);
assert.equal(calls.length,1);
// Exercise the real scoped binding, not a stub of the helper.
list = async () => ({ ok: true, threads: [row("rule-thread", "estate-b")] });
read = async id => history(id, "estate-b");
await state().hydrate({ force: true });
await state().restoreThread("rule-thread");
assert.equal(state().threadId, "rule-thread");
const decisionIds = { workflow_id: "wf-test", action_id: "act-test" };
chat = async args => {
  calls.push(args);
  return args.message === "confirm"
    ? { thread_id: "rule-thread", reply: "Event rule paused." }
    : {
        thread_id: "rule-thread",
        reply: "Review the event rule pause.",
        requiresConfirmation: true,
        execution: { ...decisionIds, status: "pending_confirmation" },
        confirmations: [{ ...decisionIds, capability_key: "facility.automations.event_rule.pause.confirmed" }],
        suggested_actions: [
          { ...decisionIds, action_type: "approval" },
          { ...decisionIds, action_type: "cancel" },
        ],
      };
};
const route = "/automation";
await state().sendMessage({ message: 'Pause event rule "Work-order reminder"', route });
const decisionBinding = { ...decisionIds, decision: "confirm" };
assert.equal(await state().sendMessage({ message: "confirm", route: "/maintenance", decisionBinding }), null);
assert.equal(await state().sendMessage({ message: "confirm", route, decisionBinding: { ...decisionBinding, action_id: "stale-action" } }), null);
assert.equal(calls.length, 2, "A wrong route or stale action must never be sent");
await state().sendMessage({ message: "confirm", route, decisionBinding });
assert.equal(calls.length, 3);
assert.equal(calls[2].thread_id, "rule-thread");
assert.deepEqual({ ...calls[2].decisionBinding }, decisionBinding);
assert.equal(await state().sendMessage({ message: "confirm", route, decisionBinding }), null);
assert.equal(calls.length, 3, "A completed confirmation must not be sent again");
console.log("Facility chat scope: wrong-scope threads, late hydration, rapid thread selection, session rollover, and duplicate Send all guarded.");
