const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const script = ts.transpileModule(fs.readFileSync("services/facilityInternalCall.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const prefix = "internal-call:";
const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
};
function fixture({ holdMic = false, denyStart = false, threadId } = {}) {
  const commands = [], phases = [], peers = [], tracks = [];
  const handlers = new Map();
  let micCount = 0, releaseMic, offerAck;
  const send = (event, payload, ack) => {
    commands.push([event.slice(prefix.length), payload]);
    if (event.endsWith(":offer")) throw new Error("Wrong event format");
    if (event.endsWith(":start")) {
      if (denyStart) return ack(null, { ok: false, error: "recipient_unavailable" });
      return ack(null, { ok: true, callId: "call", expiresAt: 30000, ...(threadId ? {threadId} : {}) });
    }
    if (event.endsWith(":signal") && payload.kind === "offer") { offerAck = () => ack(null, {ok:true}); return; }
    ack?.(null, { ok: true });
  };
  const socket = {
    connected: false,
    once(event, fn) { handlers.set(event, fn); },
    on(event, fn) { handlers.set(event, fn); },
    timeout() { return this; },
    emit: send,
    connect() { this.connected = true; handlers.get("connect")?.(); },
    disconnect() { this.connected = false; },
    removeAllListeners() { handlers.clear(); },
  };
  const socketModule = { io: (_base, options) => {
    assert.equal(options.forceNew, true);
    assert.equal(options.reconnection, false);
    assert.equal(options.auth.token, "fake-token");
    return socket;
  }};
  class Peer {
    constructor(config) { this.config = config; this.connectionState = "new"; this.candidates = []; peers.push(this); }
    addTrack() {}
    createOffer() { return Promise.resolve({ type: "offer", sdp: "fake-offer" }); }
    setLocalDescription() { this.onicecandidate({candidate:{toJSON:()=>({candidate:"local"})}}); return Promise.resolve(); }
    setRemoteDescription(desc) { this.remoteDescription = desc; return Promise.resolve(); }
    async addIceCandidate(candidate) { this.candidates.push(candidate); }
    close() { this.closed = true; }
  }
  const output = { exports: {} };
  vm.runInNewContext(script, {
    exports: output.exports, require: id => id === "socket.io-client" ? socketModule : require(id),
    process: {env:{ NEXT_PUBLIC_API_URL:"https://example.invalid" }},
    navigator: {mediaDevices:{getUserMedia(options) {
      assert.equal(options.audio,true); assert.equal(options.video,false); ++micCount;
      const track = { stopped: false, stop() { this.stopped = true; } };
      tracks.push(track);
      const stream = { getTracks: () => [track] };
      return holdMic ? new Promise(resolve => { releaseMic = () => resolve(stream); }) : Promise.resolve(stream);
    }}},
    RTCPeerConnection: Peer, setTimeout, clearTimeout,
  });
  const instance = new output.exports.FacilityInternalCall({token:"fake-token", homeId:"home",residentId:"resident",...(threadId ? {threadId} : {})}, (phase, detail) => phases.push([phase, detail]), () => {});
  return {instance, commands, phases, tracks, peers, get micCount() { return micCount; }, offerAck:()=>offerAck(), releaseMic:()=>releaseMic(), emit:(event,payload)=>handlers.get(prefix+event)?.(payload)};
}

(async () => {
  const c = fixture();
  await c.instance.start(); await flush();
  assert.deepEqual(c.commands.map(([kind])=>kind), ["register","start"]);
  assert.equal(c.phases.at(-1)[0], "ringing");
  assert.equal(c.micCount, 0);
  c.emit("state",{callId:"other",homeId:"home",state:"accepted"});
  c.emit("state",{callId:"call",homeId:"other",state:"accepted"});
  assert.equal(c.micCount,0);
  c.emit("state",{callId:"call",homeId:"home",state:"accepted",ice:{iceTransportPolicy:"relay"}});
  await flush();
  assert.equal(c.micCount,1);
  assert.equal(c.phases.at(-1)[0],"negotiating");
  assert.equal(c.peers[0].config.iceTransportPolicy,"relay");
  assert.deepEqual(c.commands.filter(([kind])=>kind==="signal").map(([,p])=>p.kind),["offer"]);
  c.offerAck(); await flush();
  assert.deepEqual(c.commands.filter(([kind])=>kind==="signal").map(([,p])=>p.kind),["offer","ice"]);
  c.emit("signal",{callId:"call",kind:"ice",data:{candidate:"early"}});
  assert.equal(c.peers[0].candidates.length,0);
  c.emit("signal",{callId:"call",kind:"answer",data:{type:"answer",sdp:"fake-answer"}});
  await flush();
  assert.deepEqual(c.peers[0].candidates.map(p=>p.candidate),["early"]);
  c.peers[0].connectionState="connected"; c.peers[0].onconnectionstatechange();
  assert.equal(c.phases.at(-1)[0],"connected");
  c.instance.hangup();
  assert.equal(c.tracks[0].stopped,true);
  assert.equal(c.peers[0].closed,true);
  assert.deepEqual(c.commands.slice(-2).map(([kind])=>kind),["hangup","unregister"]);

  const late = fixture({holdMic:true});
  await late.instance.start(); await flush();
  late.emit("state",{callId:"call",homeId:"home",state:"accepted"});
  await flush();
  late.instance.close(); late.releaseMic(); await flush();
  assert.equal(late.tracks[0].stopped,true);
  assert.ok(!late.commands.some(([kind])=>kind==="signal"));

  const denied = fixture({denyStart:true});
  await denied.instance.start(); await flush();
  assert.equal(denied.micCount,0);
  assert.equal(denied.phases.at(-1)[0],"failed");
  assert.ok(!denied.commands.some(([kind])=>kind==="signal"));

  const threaded = fixture({threadId:"thread-a"});
  await threaded.instance.start(); await flush();
  assert.equal(threaded.commands.find(([kind]) => kind==="start")[1].threadId, "thread-a");
  threaded.emit("state",{callId:"call",homeId:"home",threadId:"thread-b",state:"accepted"});
  threaded.emit("state",{callId:"call",homeId:"home",state:"accepted"});
  assert.equal(threaded.micCount,0);
  threaded.emit("state",{callId:"call",homeId:"home",threadId:"thread-a",state:"accepted"});
  await flush();
  assert.equal(threaded.micCount,1);
  assert.equal(threaded.phases.at(-1)[0],"negotiating");
  threaded.emit("state",{callId:"call",homeId:"home",threadId:"thread-b",state:"ended"});
  assert.equal(threaded.tracks[0].stopped,false);
  threaded.instance.close();
  assert.equal(threaded.tracks[0].stopped,true);

  const callLib = ts.transpileModule(fs.readFileSync("lib/facilityMessageCall.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  vm.runInNewContext(callLib, { exports });
  const source = { id:"thread-a", home_id:"home",kind:"direct",peer:{id:"resident"},call_target:{threadId:"thread-a",homeId:"home",residentId:"resident"} };
  function verify(thread, enabled = true) {
    return exports.allowedMessageCallTarget({actorId:"operator",enabled,thread});
  }
  assert.equal(verify(source), source.call_target);
  assert.equal(verify(source,false), null);
  assert.equal(verify({...source, home_id:null}), null);
  assert.equal(verify({...source, kind:"group"}), null);
  assert.equal(verify({...source, id:"thread-b"}), null);
  assert.equal(verify({...source, peer:{id:"other"}}), null);
  const scope = exports.messageCallScope("operator", source.call_target);
  const view = {scope,phase:"ended"};
  assert.equal(exports.scopedMessageCallView(scope,view), view);
  for (const other of [
    exports.messageCallScope("operator",{...source.call_target,threadId:"thread-b"}),
    exports.messageCallScope("operator",{...source.call_target,homeId:"other-home"}),
    exports.messageCallScope("other-operator",source.call_target),
    null,
  ]) assert.equal(exports.scopedMessageCallView(other,view), null);

  console.log("Facility internal call pilot: registration, acceptance fence, scoped events, ICE ordering, media state and teardown passed (mocked).");
})().catch(error => { console.error(error); process.exitCode=1; });
