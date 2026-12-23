// Start isolated Next with NEXT_PUBLIC_API_URL=http://127.0.0.1:4407 on 3407.
// External requests are blocked; all token/user/message values are synthetic.
import assert from "node:assert/strict";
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
const counts = { [threadA]: 1, [threadB]: 2 };
const missedFixture = process.env.FACILITY_FIXTURE_MISSED === "true";
const missed = { [threadA]: missedFixture ? 1 : 0, [threadB]: 0 };
const aUnreadLabel = missedFixture ? "Open resident conversation (2 unread, 1 missed call)" : "Open resident conversation (1 unread)";
const reads = [];
const sends = [];
const jobA=id(50),jobB=id(51),security=id(52);
const names = { [homeA]: "Flat 120", [homeB]: "Flat 121" };
const threads = { [threadA]: homeA, [threadB]: homeB };
const bodies = { [threadA]: "Mock note about Flat 120", [threadB]: "Mock note about Flat 121" };
const messageId = thread => thread === jobA ? id(60) : thread === jobB ? id(61) : thread === security ? id(62) : thread === threadA ? id(30) : id(31);
const estateRecord = { id: estate, name: "Fixture estate" };
const avatarFixture = process.env.FACILITY_FIXTURE_AVATAR === "true";
const avatarOrigin = "https://avatar.fixture.invalid";
const brokenAvatar = avatarOrigin + "/missing.png", goodAvatar = avatarOrigin + "/portrait.svg";
let safeAvatarGets = 0;
const people = { id: resident, full_name: "Same resident", role: "resident", home_id: homeB, ...(avatarFixture ? {avatar_url: brokenAvatar, profile_image_url: goodAvatar} : {}) };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };

await context.route("**/*", async route => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin === app) return route.continue();
  if (avatarFixture && url.href === brokenAvatar) return route.fulfill({status:404});
  if (avatarFixture && url.href === goodAvatar) {
    assert.equal(request.headers().referer, undefined);
    safeAvatarGets++;
    return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#48a" /></svg>'});
  }
  if (url.origin !== api) return route.abort();
  if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
  const path = url.pathname;
  let json = {};
  if (path === "/facility/estate-structure") json = {
    estate: estateRecord, buildings: [], summary: {}, sources: { memberships: "available" },
    homes: Object.entries(names).map(([id, name]) => ({ id, name, resident_id: resident, occupancy_status: "occupied" })),
  };
  else if (path === "/me/context") json = { id: actor, user: { id: actor, role: "estate_admin", estate_id: estate }, estate_id: estate, estate: estateRecord };
  else if (path === "/facility/overview") json = { estate: estateRecord };
  else if (path === `/facility/homes/${homeA}/rooms`) json = { rooms: [] };
  else if (path === `/facility/homes/${homeA}/users`) json = {
    home_id:homeA, users:[{user_id:resident,status:"active",role:"owner",users:people}], invites:[], can_manage:false,
  };
  else if (path.endsWith("/residents")) json = { residents: [people] };
  else if (path === "/messages/inbox") json = { threads: Object.entries(threads).map(([id, home_id]) => ({
    id, estate_id: estate, home_id, kind: id===jobA||id===jobB?"maintenance":"direct", ...(id===jobA||id===jobB?{context:{kind:"maintenance",request_id:id===jobA?"1463e353-67f6-4156-a648-000000000070":"1463e353-67f6-4156-a648-000000000071",title:"Fixture maintenance",contact_state:"active"}}:id===security?{category:"security",shared_facility_thread:true}:{}), peer: people, unread_count: counts[id], ...(missedFixture ? { unread_missed_call_count:missed[id] } : {}),
    last_message: { id: messageId(id), sender_id: resident, body: bodies[id], created_at: "2026-12-18T15:00:00Z" },
  })) };
  else if (path.startsWith("/messages/thread/")) {
    const [, , , thread, action] = path.split("/");
    if (action === "messages" && request.method() === "POST") { sends.push({thread, body:request.postDataJSON()?.body}); json={ok:true}; }
    else if (action === "messages") json = { messages: [
      ...(missedFixture && thread===threadA ? [{id:id(39),thread_id:thread,sender_id:null,message_type:"system_call",body:"Missed voice call",metadata:{call:{kind:"voice",mode:"standard",callerId:resident,outcome:"missed"}},created_at:"2026-12-18T14:30:00Z"}] : []),
      { id: messageId(thread), thread_id: thread, sender_id: resident, body: bodies[thread], created_at: "2026-12-18T15:00:00Z" }] };
    else if (action === "read") {
      const through = request.postDataJSON()?.through_message_id;
      reads.push({ thread, through });
      if (through === messageId(thread)) { counts[thread] = 0; missed[thread]=0; json = { ok: true }; } else json = { ok: false };
    }
  }
  return route.fulfill({ json, headers });
});

try {
  const page = await context.newPage();
  await page.goto(app + "/estate-structure");
  const a = page.locator("[data-home-row]", { hasText: names[homeA] });
  const b = page.locator("[data-home-row]", { hasText: names[homeB] });
  await a.getByRole("link", { name: aUnreadLabel }).waitFor();
  await b.getByRole("link", { name: "Open resident conversation (2 unread)" }).waitFor();
  const header = page.getByRole("button", { name: "Messages", exact: true }).first();
  await header.getByText(missedFixture ? "4" : "3", { exact: true }).waitFor();
  if(missedFixture){
    assert.equal(await a.locator("[data-home-message-unread]").count(),1);
    await a.getByRole("button",{name:/Flat 120/}).first().click();
    await a.locator("[data-home-detail]").getByRole("link",{name:aUnreadLabel}).waitFor();
    assert.equal(await a.locator("[data-home-message-unread]").count(),1);
  }
  await a.getByRole("link", { name: aUnreadLabel }).click();
  await page.getByText(bodies[threadA], { exact: true }).last().waitFor();
  if (avatarFixture) {
    const images = page.locator(`img[src="${goodAvatar}"]`);
    await images.first().waitFor();
    await page.waitForFunction(source => {
      const matched = [...document.images].filter(img=>img.src === source && img.complete && img.naturalWidth > 0);
      return matched.length >= 3 && matched.some(img=>img.closest("header")) && matched.some(img=>img.closest("[class~='fm-timeline']"));
    },goodAvatar);
    assert.ok(safeAvatarGets > 0);
    console.log("Avatar fixture: broken primary URL falls back to exact peer image in inbox, header and incoming message.");
  }
  await header.getByText("2", { exact: true }).waitFor();
  if(missedFixture){
    await page.getByText("Missed",{exact:true}).waitFor();
    assert.equal(missed[threadA],0);
    assert.equal(counts[threadB],2);
  }
  assert.ok(reads.length >= 1 && reads.every(row => row.thread === threadA && row.through === messageId(threadA)));
  assert.equal(counts[threadB], 2);
  await page.goto(app + "/estate-structure");
  await a.getByRole("link", { name: "Open resident conversation", exact: true }).waitFor();
  await b.getByRole("link", { name: "Open resident conversation (2 unread)" }).waitFor();
  counts[threadB] = 4;
  await page.evaluate(() => window.dispatchEvent(new Event("facility:realtime-connected")));
  await b.getByRole("link", { name: "Open resident conversation (4 unread)" }).waitFor();
  await header.getByText("4", { exact: true }).waitFor();
  console.log("Browser fixtures: canonical same-resident separation, exact destination, server-acknowledged read, header/row cold load and reconnect passed.");
  await page.goto(app + "/messages");
  const entry = page.locator(".fm-list").getByRole("button", {name:/Same resident/});
  await entry.waitFor();
  assert.equal(await entry.count(),1,"one person across two homes");
  await entry.click();
  const timeline = page.locator(".fm-timeline");
  await timeline.getByText(bodies[threadA],{exact:true}).waitFor();
  await timeline.getByText(bodies[threadB],{exact:true}).waitFor();
  assert.equal(await page.getByRole("textbox",{name:"Message",exact:true}).isDisabled(),true,"no ambiguous reply");
  await page.getByLabel("Reply or call in").selectOption(threadB);
  await page.getByRole("textbox",{name:"Message",exact:true}).fill("Synthetic reply to Flat 121");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await page.waitForFunction(()=>document.querySelector(".fm-composer textarea")?.value==="");
  assert.deepEqual(sends,[{thread:threadB,body:"Synthetic reply to Flat 121"}]);
  console.log("Browser fixtures: one contact, combined timeline, explicit exact-home reply passed.");
  Object.assign(threads,{[jobA]:homeA,[jobB]:homeA,[security]:homeA});
  Object.assign(bodies,{[jobA]:"Fixture maintenance message A",[jobB]:"Fixture maintenance message B",[security]:"Fixture visitor security message"});
  Object.assign(counts,{[jobA]:1,[jobB]:1,[security]:1});
  await page.goto(app + "/messages");
  const lanes=page.getByRole("navigation",{name:"Message filters"});
  await lanes.getByRole("button",{name:/Maintenance.*1/}).click();
  await entry.waitFor();
  assert.equal(await entry.count(),1);
  await entry.click();
  await timeline.getByText(bodies[jobA],{exact:true}).waitFor();
  await timeline.getByText(bodies[jobB],{exact:true}).waitFor();
  assert.equal(await timeline.getByText(bodies[threadA],{exact:true}).count(),0);
  assert.equal(await timeline.getByText(bodies[security],{exact:true}).count(),0);
  await lanes.getByRole("button",{name:/Security.*1/}).click();
  await entry.waitFor();
  assert.equal(await entry.count(),1);
  await entry.click();
  await timeline.getByText(bodies[security],{exact:true}).waitFor();
  assert.equal(await timeline.getByText(bodies[jobA],{exact:true}).count(),0);
  console.log("Browser fixtures: maintenance and security lanes each show the person once and preserve category history.");
} finally { await browser.close(); }
