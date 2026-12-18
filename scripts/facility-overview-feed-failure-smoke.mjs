import assert from "node:assert/strict";
import fs from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function load(path, mocks) {
  const module = {exports:{}};
  const {outputText,diagnostics} = ts.transpileModule(fs.readFileSync(path,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
    reportDiagnostics:true,
  });
  assert.equal(diagnostics.length,0);
  runInNewContext(outputText,{exports:module.exports,require:id=>mocks[id]??{}});
  return module.exports;
}
let failed = true;
const api = {get:async url=>{
  if (failed) throw new Error("fixture feed failure");
  return {data:url.startsWith("/notifications")?{items:[]}:{visitors:[]}};
}};
const {visitorService} = load("services/visitorService.ts",{"./api":api});
const {notificationService} = load("services/notificationService.ts",{"./api":api});
await assert.rejects(visitorService.listToday(true),/fixture feed failure/);
await assert.rejects(notificationService.unread(true),/fixture feed failure/);
assert.equal((await visitorService.listToday()).length,0);
assert.equal((await notificationService.unread()).length,0);
failed = false;
assert.equal((await visitorService.listToday(true)).length,0);
assert.equal((await notificationService.unread(true)).length,0);
console.log("Facility Overview strict feeds preserve real zero and surface lookup failures.");
