import assert from "node:assert/strict";
import fs from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const module = { exports: {} };
const source = fs.readFileSync("app/(protected)/layout.tsx", "utf8");
const { outputText, diagnostics } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  reportDiagnostics: true,
});
assert.equal(diagnostics.length, 0);

const registry = { exports: {} };
const registryBuild = ts.transpileModule(fs.readFileSync("lib/moduleRegistry.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true,
});
assert.equal(registryBuild.diagnostics.length, 0);
runInNewContext(registryBuild.outputText, { exports: registry.exports, require: id => {
  assert.equal(id, "./oyiFoundation");
  return { hasPermission: () => true };
}});
assert.equal(registry.exports.facilityModuleForPath("/homes/fixture/rooms")?.key, "estate-structure");
assert.equal(registry.exports.facilityModuleForPath("/overview-not-a-route"), undefined);

let slot = 0;
const effects = [];
const noop = () => {};
function useEffect(run, deps) {
  const state = effects[slot++];
  if (!state || deps.some((value, i) => !Object.is(value, state.deps[i]))) {
    state?.cleanup?.();
    effects[slot - 1] = {deps, cleanup: run()};
  }
}
let contextRefreshes = 0, profileReads = 0, sockets = 0, closes = 0;
let profileResponse = {id:"actor-a", full_name:"  Ada Example  ", avatar_url:"fixture-avatar"};
const profile = () => { profileReads++; return Promise.resolve({ok:true, user:profileResponse}); };
const context = {context:{estate_id:"estate-a"}, refresh:() => {contextRefreshes++;}, clear:noop};
let session = {hydrated:true, token:"session-one", user:{id:"actor-a",estate_id:"estate-a"}, hydrate:noop,
  patchUser(patch) { session.user = {...session.user,...patch}; }};
const useSessionStore = Object.assign(() => session,{getState:()=>session});
const mocks = {
  react:{useEffect},
  "react/jsx-runtime":{jsx:noop,jsxs:noop,Fragment:"fragment"},
  "@/lib/moduleRegistry":registry.exports,
  "@/lib/auth":{isExpired:()=>false},
  "@/store/useSessionStore":{useSessionStore},
  "@/store/useContextStore":{useContextStore:()=>context},
  "@/hooks/useViewportDockLayout":{useViewportDockLayout:noop},
  "@/services/pushRegistrationService":{cleanupFacilityPushRegistration:noop,ensureFacilityPushRegistration:noop},
  "@/services/authService":{authService:{myContext:profile}},
  "@/services/facilityRealtime":{connectFacilityRealtime() {sockets++;}, disconnectFacilityRealtime() {closes++;}},
  "next/navigation":{useRouter:()=>({replace:noop}),usePathname:()=>"/home"},
};
runInNewContext(outputText, {exports:module.exports,require:id=>mocks[id]??{}});
function render() {slot=0; module.exports.default({children:null});}

render();
await Promise.resolve();
assert.equal(session.user.avatar_url,"fixture-avatar");
assert.equal(session.user.full_name,"Ada Example","Load the verified profile name consumed by Facility Home");
render();
assert.deepEqual([contextRefreshes,profileReads,sockets,closes],[1,1,1,0],"avatar update must not restart reads or the socket");
context.context = {estate_id:"estate-b"};
render();
assert.deepEqual([contextRefreshes,profileReads,sockets,closes],[1,1,2,1],"a real estate change reconnects once without restarting profile bootstrap");
session = {...session,token:"session-two",user:{id:"actor-b",estate_id:"estate-b"}};
render();
assert.deepEqual([contextRefreshes,profileReads,sockets,closes],[2,2,3,2],"a new session must bootstrap again");
await Promise.resolve();
assert.equal(session.user.full_name,undefined,"Never copy a different signed-in actor’s profile name");
profileResponse = {id:"actor-c", full_name:"   ", avatar_url:"other-avatar"};
session = {...session,token:"session-three",user:{id:"actor-c",estate_id:"estate-b"}};
render();
await Promise.resolve();
assert.equal(session.user.full_name,undefined,"An absent canonical name does not invent a greeting name");
console.log("Facility session bootstrap smoke passed.");
