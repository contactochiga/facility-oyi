// Start isolated Next with NEXT_PUBLIC_API_URL=http://127.0.0.1:4407 on 3407.
// External requests are blocked; all token/user/message values are synthetic.
import assert from "node:assert/strict";
import { createServer } from "node:http";
const {Server}=await import(process.env.SOCKET_IO_MODULE || "socket.io");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY, headless: true });
const context = await browser.newContext();
const app = process.env.FACILITY_FIXTURE_ORIGIN || "http://127.0.0.1:3407";
const api = "http://127.0.0.1:4407";
const id = n => `1463e353-67f6-4156-a648-${String(n).padStart(12, "0")}`;
const estate = id(1), actor = id(2), resident = id(3), homeA = id(10), homeB = id(11), threadA = id(20), threadB = id(21);
const jwt = `fixture.${Buffer.from(JSON.stringify({ id: actor, estate_id: estate, role: "estate_admin", exp: 2000000000 })).toString("base64url")}.fixture`;
await context.addCookies([{ name: "oyi_facility_token", value: jwt, url: app }]);
await context.addInitScript(token => localStorage.setItem("oyi_facility_token", token), jwt);
const wire="thread-voice:v1:";
const http=createServer();
const sockets=new Server(http,{cors:{origin:app,credentials:true}});
let receiver, active, answerArrived=false, unregisters=0, endedCall, offerArrived=false, allowStart=false;
const registrations=[], starts=[], capRequests=[], media=[];
sockets.on("connection",s=>{
  s.on(wire+"register",(payload,ack)=>{
    registrations.push(payload);
    if(payload.threadId!==threadA||payload.estateId!==estate||payload.homeId!==homeA||payload.peerId!==resident) return ack({ok:false,error:"not_available"});
    receiver=s;ack({ok:true});
  });
  s.on(wire+"start",(payload,ack)=>{
    starts.push(payload);
    if(!allowStart||payload.threadId!==threadA)return ack({ok:false,error:"peer_not_ready"});
    active=id(71);
    ack({ok:true,threadId:threadA,callId:active,expiresAt:new Date(Date.now()+25_000).toISOString()});
  });
  s.on(wire+"accept",({threadId,callId},ack)=>{
    if(threadId!==threadA||callId!==active)return ack({ok:false,error:"not_available"});
    ack({ok:true});
    s.emit(wire+"state",{callId,threadId:threadA,homeId:homeA,state:"accepted",ice:{iceTransportPolicy:"all",iceServers:[]}});
    s.emit(wire+"signal",{callId,threadId:threadA,homeId:homeA,kind:"offer",data:{type:"offer",sdp:"fixture"}});
  });
  s.on(wire+"signal",({threadId,callId,kind},ack)=>{
    if(threadId!==threadA||callId!==active)return ack({ok:false});
    if(kind==="answer")answerArrived=true;
    if(kind==="offer")offerArrived=true;
    ack({ok:true});
    if(kind==="offer")s.emit(wire+"signal",{callId,threadId:threadA,homeId:homeA,kind:"answer",data:{type:"answer",sdp:"fixture"}});

  });
  s.on(wire+"media",(data,ack)=>{media.push(data);ack({ok:false,error:"unsupported"});});
  s.on(wire+"hangup",({threadId,callId},ack)=>{
    if(threadId!==threadA||callId!==active)return ack({ok:false,error:"not_available"});
    endedCall=callId;
    ack({ok:true});
    s.emit(wire+"state",{threadId,homeId:homeA,callId,state:"ended",reason:"hangup"});
    s.emit(wire+"history",{threadId,homeId:homeA,callId});
  });
  s.on(wire+"unregister",({threadId},ack)=>{if(threadId===threadA)unregisters++;ack({ok:true});});
  s.on("disconnect",()=>{if(receiver===s)receiver=null;});
});
await new Promise((resolve,reject)=>{http.once("error",reject);http.listen(4407,"127.0.0.1",resolve);});
await context.addInitScript(()=>{
  window.__fixtureMic=false;
  Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>{window.__fixtureMic=true;if(window.__denyMic)throw new DOMException("", "NotAllowedError");return new MediaStream();}});
  window.RTCPeerConnection=class {
    connectionState="new";remoteDescription=null;
    constructor(){window.__voicePeer=this;}
    setRemoteDescription(d){this.remoteDescription=d;return Promise.resolve();}
    createAnswer(){return Promise.resolve({type:"answer",sdp:"fixture"});}
    createOffer(){return Promise.resolve({type:"offer",sdp:"fixture"});}
    setLocalDescription(){return Promise.resolve();}
    addIceCandidate(){return Promise.resolve();}
    close(){this.connectionState="closed";}
    reconnect(){this.connectionState="disconnected";this.onconnectionstatechange?.();}
    connect(){this.connectionState="connected";this.onconnectionstatechange?.();}
  };
});
const counts = { [threadA]: 1, [threadB]: 2 };
const reads = [];
const names = { [homeA]: "Flat 120", [homeB]: "Flat 121" };
const threads = { [threadA]: homeA, [threadB]: homeB };
const bodies = { [threadA]: "Mock note about Flat 120", [threadB]: "Mock note about Flat 121" };
const messageId = thread => thread === threadA ? id(30) : id(31);
const estateRecord = { id: estate, name: "Fixture estate" };
const photo="https://avatar.fixture.invalid/authorized.svg";
const people = { id: resident, full_name: "Same resident", role: "resident", home_id: homeB, avatar_url:photo };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };

await context.route("**/*", async route => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin === app) return route.continue();
  if(url.href===photo){
    assert.equal(request.headers().referer,undefined);
    return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#48a" /></svg>'});
  }
  if (url.origin !== api) return route.abort();
  if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
  const path = url.pathname;
  if(path.startsWith("/socket.io/"))return route.continue();
  let json = {};
  if (path === "/facility/estate-structure") json = {
    estate: estateRecord, buildings: [], summary: {}, sources: { memberships: "available" },
    homes: Object.entries(names).map(([id, name]) => ({ id, name, resident_id: resident, occupancy_status: "occupied" })),
  };
  else if (path === "/me/context") json = { id: actor, user: { id: actor, role: "estate_admin", estate_id: estate }, estate_id: estate, estate: estateRecord };
  else if (path === "/facility/overview") json = { estate: estateRecord };
  else if (path.endsWith("/residents")) json = { residents: [people] };
  else if (path === "/messages/inbox") {
  const requested=url.searchParams.get("voice_thread_id");
  if(requested)capRequests.push({requested,estate:url.searchParams.get("estate_id")});
  json = { threads: Object.entries(threads).map(([id, home_id]) => ({
    id, estate_id: estate, home_id, kind: "direct", peer: people, unread_count: counts[id],
    ...(requested===threadA&&id===threadA?{call_capability:{version:1,mode:"standard",threadId:threadA,estateId:estate,homeId:homeA,actorId:actor,peerId:resident,canStart:true,canReceive:true,expiresAt:new Date(Date.now()+30_000).toISOString()}}:{}),
    last_message: { id: messageId(id), sender_id: resident, body: bodies[id], created_at: "2026-12-18T15:00:00Z" },
  })) };
  }
  else if (path.startsWith("/messages/thread/")) {
    const [, , , thread, action] = path.split("/");
    if (action === "messages") json = { messages: [
      ...(thread===threadA&&answerArrived?[{id:id(70),thread_id:thread,sender_id:null,message_type:"system_call",body:"Voice call answered",metadata:{call:{kind:"voice",mode:"standard",callerId:resident,outcome:"accepted",durationSeconds:75}},created_at:"2026-12-18T14:00:00Z"},
        {id:id(73),thread_id:thread,sender_id:null,message_type:"system_call",body:"Voice call answered",metadata:{call:{kind:"voice",mode:"standard",callerId:resident,outcome:"accepted"}},created_at:"2026-12-18T14:01:00Z"},
        {id:id(74),thread_id:thread,sender_id:null,message_type:"system_call",body:"Voice call declined",metadata:{call:{kind:"voice",mode:"standard",callerId:resident,outcome:"declined",durationSeconds:75}},created_at:"2026-12-18T14:02:00Z"}]:[]),
      { id: messageId(thread), thread_id: thread, sender_id: resident, body: bodies[thread], created_at: "2026-12-18T15:00:00Z" }] };
    else if (action === "read") {
      const through = request.postDataJSON()?.through_message_id;
      reads.push({ thread, through });
      if (through === messageId(thread)) { counts[thread] = 0; json = { ok: true }; } else json = { ok: false };
    }
  }
  return route.fulfill({ json, headers });
});

try {
  const page = await context.newPage();
  await page.goto(app + "/estate-structure");
  const a = page.locator("[data-home-row]", { hasText: names[homeA] });
  const b = page.locator("[data-home-row]", { hasText: names[homeB] });
  await a.getByRole("link", { name: "Open resident conversation (1 unread)" }).waitFor();
  await b.getByRole("link", { name: "Open resident conversation (2 unread)" }).waitFor();
  const header = page.getByRole("button", { name: "Messages", exact: true }).first();
  await header.getByText("3", { exact: true }).waitFor();
  await a.getByRole("link", { name: "Open resident call controls", exact: true }).click();
  await page.waitForURL(url => url.pathname === "/messages" && url.searchParams.get("thread") === threadA);
  const opened = new URL(page.url());
  assert.equal(opened.searchParams.get("thread"),threadA);
  assert.equal(opened.searchParams.get("home"),homeA);
  assert.equal(opened.searchParams.get("resident"),resident);
  await page.getByText(bodies[threadA], { exact: true }).last().waitFor();
  await header.getByText("2", { exact: true }).waitFor();
  assert.equal(capRequests[0].requested,threadA);
  assert.equal(capRequests[0].estate,estate);
  await page.getByText("Ready for voice calls",{exact:true}).waitFor();
  assert.equal(registrations.length,1);
  assert.equal(starts.length,0);
  await page.getByRole("button",{name:"Voice call",exact:true}).click();
  await page.getByText("Failed",{exact:true}).waitFor();
  assert.deepEqual(starts,[{threadId:threadA}]);
  allowStart=true;
  await page.getByRole("button",{name:"Voice call",exact:true}).click();
  await page.getByText("Ringing",{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__fixtureMic),false);
  receiver.emit(wire+"state",{callId:active,threadId:threadA,homeId:homeA,state:"accepted",ice:{iceTransportPolicy:"all",iceServers:[]}});
  await page.getByText("Connecting audio",{exact:true}).waitFor();
  await page.waitForFunction(()=>window.__voicePeer?.remoteDescription);
  assert.equal(offerArrived,true);
  assert.equal(media.length,0);
  assert.equal(await page.getByText("Ongoing",{exact:true}).count(),0);
  await page.evaluate(()=>window.__voicePeer.connect());
  await page.getByText("Ongoing",{exact:true}).waitFor();
  await page.evaluate(()=>window.__voicePeer.reconnect());
  await page.getByText("Ongoing · reconnecting audio",{exact:true}).waitFor();
  await page.evaluate(()=>window.__voicePeer.connect());
  await page.getByRole("button",{name:"End call",exact:true}).click();
  await page.getByText("Call ended",{exact:true}).first().waitFor();
  assert.equal(endedCall,id(71));
  assert.deepEqual(media.slice(0,3),["connected","reconnecting","connected"].map(state=>({threadId:threadA,callId:id(71),state})));
  await page.evaluate(()=>window.__fixtureMic=false);
  active=id(72);
  const incoming={callId:active,threadId:threadA,homeId:homeA,callerId:resident,expiresAt:new Date(Date.now()+25_000).toISOString()};
  receiver.emit(wire+"incoming",{...incoming,homeId:homeB});
  assert.equal(await page.getByText("Incoming voice call",{exact:true}).count(),0);
  receiver.emit(wire+"incoming",incoming);
  await page.getByText("Incoming voice call",{exact:true}).waitFor();
  await page.locator(`[role="status"] img[src="${photo}"]`).waitFor();
  assert.equal(await page.evaluate(()=>window.__fixtureMic),false);
  await page.getByRole("button",{name:"Accept",exact:true}).click();
  await page.getByText("Connecting audio",{exact:true}).waitFor();
  assert.equal(await page.getByText("Ongoing",{exact:true}).count(),0);
  await page.waitForFunction(()=>window.__voicePeer?.remoteDescription);
  await page.evaluate(()=>window.__voicePeer.connect());
  await page.getByText("Ongoing",{exact:true}).waitFor();
  await page.getByRole("button",{name:"End call",exact:true}).click();
  await page.getByText("Received · Answered · 1:15",{exact:true}).waitFor();
  assert.equal(endedCall,active);
  await page.getByText("Received · Answered",{exact:true}).waitFor();
  await page.getByText("Declined",{exact:true}).waitFor();
  assert.equal(await page.getByLabel("Call duration 1:15").count(),1);
  const unrelated=page.getByRole("button").filter({hasText:bodies[threadB]});
  await unrelated.first().click();
  await page.getByText(bodies[threadB],{exact:true}).last().waitFor();
  assert.equal(await page.getByRole("button",{name:"Voice call",exact:true}).count(),0);
  assert.equal(await page.getByText("Received · Answered · 1:15",{exact:true}).count(),0);
  assert.ok(capRequests.some(q=>q.requested===threadB));
  assert.ok(unregisters>=1||!receiver);
  assert.equal(registrations.length,1);
  const route=new URLSearchParams({thread:threadA,estate,home:homeA}).toString();
  await page.evaluate(value=>window.dispatchEvent(new CustomEvent("facility:open-standard-voice-thread",{detail:value})),route);
  await page.getByText("Received · Answered · 1:15",{exact:true}).waitFor();
  await page.getByText("Ready for voice calls",{exact:true}).waitFor();
  assert.equal(registrations.length,2);
  const priorReceiver=receiver, priorStarts=starts.length, priorCaps=capRequests.length;
  priorReceiver.disconnect(true);
  await page.getByText("Ready for voice calls",{exact:true}).waitFor({state:"detached"});
  await page.evaluate(()=>window.dispatchEvent(new Event("facility:realtime-connected")));
  await page.getByText("Ready for voice calls",{exact:true}).waitFor();
  assert.notEqual(receiver.id,priorReceiver.id);
  assert.ok(capRequests.length>priorCaps,"the receiver must revalidate before re-registering");
  assert.equal(registrations.length,3);
  assert.equal(starts.length,priorStarts,"re-arm must not redial");
  const diagnostics=[];
  page.on("console", message => { if(message.text().includes("[Facility voice]")) diagnostics.push(message.text()); });
  await page.evaluate(()=>window.__denyMic=true);
  active=id(75);
  receiver.emit(wire+"incoming",{...incoming,callId:active});
  await page.getByRole("button",{name:"Accept",exact:true}).click();
  await page.getByText("Allow microphone access in your browser or device settings, then try again.",{exact:true}).waitFor();
  assert.deepEqual(diagnostics,["[Facility voice] Audio setup failed: voice_microphone_denied"]);
  assert.equal(await page.getByText("Ongoing",{exact:true}).count(),0);
  await page.evaluate(()=>window.__denyMic=false);
  await page.getByRole("button",{name:"Voice call",exact:true}).click();
  await page.getByText("Ringing",{exact:true}).waitFor();
  receiver.emit(wire+"state",{callId:active,threadId:threadA,homeId:homeA,state:"accepted",ice:{iceTransportPolicy:"all",iceServers:[]}});
  await page.waitForFunction(()=>window.__voicePeer?.remoteDescription);
  await page.evaluate(()=>{window.__voicePeer.connectionState="failed";window.__voicePeer.onconnectionstatechange();});
  await page.getByText("Couldn’t establish the audio connection. Check your network and try again.",{exact:true}).waitFor();
  assert.deepEqual(diagnostics,["[Facility voice] Audio setup failed: voice_microphone_denied","[Facility voice] Audio setup failed: voice_ice_setup_failed"]);
  await page.evaluate(()=>{
    Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByText("Ready for voice calls",{exact:true}).waitFor({state:"detached"});
  assert.equal(await page.getByRole("button",{name:"Voice call",exact:true}).count(),0);
  console.log("Standard Facility browser: exact scoped capability, explicit start, local failure only, incoming consent, real state gate, history and thread teardown passed.");
} finally { await browser.close(); await sockets.close(); }
