import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import ts from "typescript";
const src=await readFile(new URL("../services/facilityStandardVoiceTransport.ts",import.meta.url),"utf8");
const {outputText}=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
const document={hidden:false}, pending=[], stopped=[], added=[], statuses=[], timers=new Map();
let timerId=0;
class Peer {
  connectionState="new";
  addTrack(t){added.push(t);}
  close(){this.connectionState="closed";}
}
const exports={};
runInNewContext(outputText,{
  exports,document,RTCPeerConnection:Peer,Error,
  navigator:{mediaDevices:{getUserMedia:constraints=>new Promise((resolve,reject)=>pending.push({resolve,reject,constraints}))}},
  require:()=>({standardVoicePacketMatches:()=>true,STANDARD_VOICE_PREFIX:"thread-voice:v1:"}),
  setTimeout(fn,ms){const i=++timerId;timers.set(i,{fn,ms});return i;},clearTimeout(i){timers.delete(i);},Date
});
const Transport=exports.FacilityStandardVoiceTransport;
const events=[];
const incoming=()=>{
  document.hidden=false;
  const call=new Transport({threadId:"exact"},(...x)=>statuses.push(x),()=>{});
  call.updateCapability({canStart:true,canReceive:true,expiresAt:Date.now()+30000});
  call.callId="one";call.incoming=true;
  call.request=async event=>{events.push(event);return {ok:true};};
  return call;
};
const state={callId:"one",state:"accepted",ice:{}};
const stream=n=>({getTracks:()=>[{stop:()=>stopped.push(n)}],getAudioTracks:()=>[{label:"Built-in Microphone"}]});
let call=incoming();
await call.receiveState(state);
assert.equal(pending.length,0,"server state alone cannot request capture of an inbound call");
call=incoming();call.answer("built-in-fixture");call.answer("ignored-second-click");
assert.equal(events.filter(e=>e==="accept").length,1);
assert.equal(pending.length,0,"intent waits for server consent");
let work=call.receiveState(state);
assert.equal(call.choosingIncomingMicrophone,true);
assert.equal(pending[0].constraints.audio.deviceId.exact,"built-in-fixture");
assert.equal(call.capturedMicrophoneLabel,null);
document.hidden=true;
assert.equal(call.choosingIncomingMicrophone,true,"temporary hidden chooser grace is bounded to this call");
document.hidden=false;
pending.shift().resolve(stream(1));await work;
assert.equal(added.length,1);
assert.equal(call.capturedMicrophoneLabel,"Built-in Microphone");
assert.equal(call.choosingIncomingMicrophone,false);
call.close();
call=incoming();call.answer();work=call.receiveState(state);
document.hidden=true;
pending.shift().resolve(stream(2));await work;
assert.ok(stopped.includes(2),"hidden completion must discard tracks");
assert.equal(added.length,1);
call=incoming();call.answer();work=call.receiveState(state);
call.hangup();
pending.shift().resolve(stream(3));await work;
assert.ok(stopped.includes(3),"cancelling during permission releases late mic");
assert.equal(added.length,1);
call=incoming();call.answer();work=call.receiveState(state);
pending.shift().reject(Object.assign(new Error(""),{name:"NotAllowedError"}));await work;
assert.equal(statuses.at(-1)[0],"failed");
assert.match(statuses.at(-1)[1],/Microphone access/);
call=incoming();call.answer();work=call.receiveState(state);
const expiry=[...timers.values()].find(v=>v.ms===18000);
assert.ok(expiry);
expiry.fn();
pending.shift().resolve(stream(4));await work;
assert.ok(stopped.includes(4));
assert.equal(added.length,1);
assert.equal(call.choosingIncomingMicrophone,false);
call=incoming();call.answer("removed-device");work=call.receiveState(state);
assert.equal(pending[0].constraints.audio.deviceId.exact,"removed-device");
pending.shift().reject(Object.assign(new Error(""),{name:"OverconstrainedError"}));await work;
assert.match(statuses.at(-1)[1],/Selected microphone unavailable/);
assert.equal(pending.length,0,"a missing exact input never falls back or captures automatically");
const outbound=new Transport({threadId:"exact"},()=>{},()=>{});
outbound.registered=true;
const outboundStarts=[];
outbound.startOutgoing=async deviceId=>outboundStarts.push(deviceId);
document.hidden=false;
outbound.updateCapability({canStart:true,canReceive:false,expiresAt:Date.now()+30000});
await outbound.start("exact-mic");
assert.deepEqual(outboundStarts,["exact-mic"]);
outbound.updateCapability({canStart:false,canReceive:true,expiresAt:Date.now()+30000});
await outbound.start("unauthorized");
outbound.updateCapability({canStart:true,canReceive:false,expiresAt:Date.now()-1});
await outbound.start("expired");
assert.deepEqual(outboundStarts,["exact-mic"]);
call=incoming();call.updateCapability({canStart:true,canReceive:false,expiresAt:Date.now()+30000});
call.answer("not-granted");await call.receiveState(state);
assert.equal(call.isClosed,true);
assert.equal(pending.length,0,"revoked receive closes ring and never captures");
const hook=await readFile(new URL("../components/messages/useFacilityStandardVoice.tsx",import.meta.url),"utf8");
assert.match(hook,/else if\(!observed\?\.choosingIncomingMicrophone\)stop\(\)/);
assert.match(hook,/expire=setTimeout\(stop,Math.max\(0,lastExpiry-Date.now\(\)\)\)/);
assert.match(hook,/navigator.mediaDevices.enumerateDevices\(\)/);
assert.doesNotMatch(hook,/getUserMedia\(/);
assert.match(hook,/controller.current\?\.answer\(selectedDevice\(\)\)/);
console.log("Facility inbound mic fixture: explicit/accepted only, bounded chooser visibility, success, denial, late capture after cancel and expiry.");

assert.match(hook,/shown\?\.canStart/);
assert.match(hook,/shown.status.phase==="incoming" && shown.canReceive/);
assert.match(hook,/Ready to place voice calls/);
assert.match(src,/!this.allows\("canReceive"\) \|\| !standardVoicePacketMatches\(incoming/);
console.log("Direction fixtures: start-only starts, receive-only or expired cannot start, receive revocation closes ring; UI distinguishes availability.");
