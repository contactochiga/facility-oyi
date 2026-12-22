import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const source=await readFile(new URL("../lib/facilityVoiceAudioEvidence.ts",import.meta.url),"utf8");
const {facilityVoiceAudioSample: sample,facilityVoiceAudioDelta:diff}=await import("data:text/javascript;base64,"+Buffer.from(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText).toString("base64"));
const empty=sample([{kind:"video",type:"outbound-rtp",packetsSent:15}]);
assert.deepEqual(diff(empty,sample([
  {kind:"audio",type:"inbound-rtp",packetsReceived:6,totalAudioEnergy:0,id:"private"},
  {kind:"audio",type:"outbound-rtp",packetsSent:NaN,id:"private"},
  {kind:"audio",type:"media-source",totalAudioEnergy:0,trackIdentifier:"private"},
])),{sent:false,received:true,micEnergy:false,remoteEnergy:false});
assert.deepEqual(diff(empty,sample([
  {kind:"audio",type:"inbound-rtp",packetsReceived:18,totalAudioEnergy:2},
  {mediaType:"audio",type:"outbound-rtp",packetsSent:22},
  {kind:"audio",type:"media-source",totalAudioEnergy:.1},
])),{sent:true,received:true,micEnergy:true,remoteEnergy:true});
assert.deepEqual(diff(empty,empty),{sent:false,received:false,micEnergy:false,remoteEnergy:false});
const overlay=await readFile(new URL("../components/messages/useFacilityStandardVoice.tsx",import.meta.url),"utf8");
assert.match(overlay,/if\(!el \|\| !source \|\| !instance\)return/);
assert.match(overlay,/el.srcObject===source\)setPlayback/);
assert.match(overlay,/controller.current!==instance \|\| checked.current!==stamp/);
assert.doesNotMatch(overlay,/console\.|getUserMedia\(|\.getSettings\(/);
console.log("Facility redacted local audio evidence handles one-way RTP, two-way RTP, energy vs transport and stale playback.");
