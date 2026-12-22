const assert=require("node:assert/strict");
const fs=require("node:fs"),ts=require("typescript"),vm=require("node:vm");
const path=fs.existsSync("src/lib/maintenanceCallIntent.ts")?"src/lib/maintenanceCallIntent.ts":"lib/maintenanceCallIntent.ts";
const ctx={exports:{},Date};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,ctx);
const {armMaintenanceCallIntent:arm,takeMaintenanceCallIntent:take,clearMaintenanceCallIntent:clear}=ctx.exports;
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const exact={threadId:id(1),requestId:id(2),estateId:id(3),homeId:id(4),actorId:id(5),peerId:id(6),sessionToken:"test-session"};
assert.equal(take(exact,1000),false,"no URL or fresh mount can initiate a call");
assert.equal(arm(exact,1000,1100),true);
assert.equal(take(exact,1200),true);
assert.equal(take(exact,1201),false,"single use");
for(const k of Object.keys(exact)){
  assert.equal(arm(exact,1000,1100),true);
  assert.equal(take({...exact,[k]:k==="sessionToken"?"other":id(9)},1200),false,k);
  assert.equal(take(exact,1201),false,"mismatch consumes intent");
}
assert.equal(arm(exact,1000,10000),false);
assert.equal(arm(exact,1000,1100),true);
assert.equal(take(exact,9001),false,"expires from user tap");
assert.equal(arm(exact,1000,1100),true);clear();assert.equal(take(exact,1200),false);
assert.equal(arm({...exact,peerId:exact.actorId},1000,1100),false);
console.log("Verified handset intent: explicit tap, exact job/peer/session, one use, expiry and cancellation.");
