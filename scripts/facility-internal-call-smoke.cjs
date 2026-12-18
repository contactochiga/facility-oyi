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
function fixture({ holdMic = false, denyStart = false, reason = "recipient_unavailable" } = {}) {
  const commands = [], phases = [], peers = [], tracks = [];
  const handlers = new Map();
  let micCount = 0, releaseMic, offerAck;
  const send = (event, payload, ack) => {
    commands.push([event.slice(prefix.length), payload]);
    if (event.endsWith(":offer")) throw new Error("Wrong event format");
    if (event.endsWith(":start")) {
      if (denyStart) return ack(null, { ok: false, error: reason });
      return ack(null, { ok: true, callId: "call", expiresAt: 30000 });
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
      const track = { enabled: true, stopped: false, stop() { this.stopped = true; } };
      tracks.push(track);
      const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
      return holdMic ? new Promise(resolve => { releaseMic = () => resolve(stream); }) : Promise.resolve(stream);
    }}},
    RTCPeerConnection: Peer, setTimeout, clearTimeout,
  });
  const instance = new output.exports.FacilityInternalCall({token:"fake-token", homeId:"home",residentId:"resident"}, (phase, detail) => phases.push([phase, detail]), () => {});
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
  c.peers[0].connectionState="disconnected"; c.peers[0].onconnectionstatechange();
  assert.equal(c.phases.at(-1)[0],"reconnecting");
  c.peers[0].connectionState="connected"; c.peers[0].onconnectionstatechange();
  assert.equal(c.instance.setMuted(true),true);
  assert.equal(c.tracks[0].enabled,false);
  assert.equal(c.instance.setMuted(false),true);
  assert.equal(c.tracks[0].enabled,true);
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

  const missed = fixture();
  await missed.instance.start(); await flush();
  missed.emit("state",{callId:"call",homeId:"home",state:"ended",reason:"unanswered"});
  assert.equal(missed.phases.at(-1)[1],"The resident didn’t answer.");

  const denied = fixture({denyStart:true,reason:"resident_not_ready"});
  await denied.instance.start(); await flush();
  assert.equal(denied.micCount,0);
  assert.equal(denied.phases.at(-1)[0],"failed");
  assert.match(denied.phases.at(-1)[1], /Receive test calls/);
  assert.ok(!denied.commands.some(([kind])=>kind==="signal"));

  console.log("Facility internal call pilot: registration, acceptance fence, scoped events, ICE ordering, media state and teardown passed (mocked).");
})().catch(error => { console.error(error); process.exitCode=1; });
