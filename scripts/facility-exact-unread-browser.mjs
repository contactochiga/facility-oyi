// Start isolated Next with NEXT_PUBLIC_API_URL=http://127.0.0.1:4407 on 3407.
// External requests are blocked; all token/user/message values are synthetic.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY, headless: true });
const context = await browser.newContext();
const app = "http://127.0.0.1:3407";
const api = "http://127.0.0.1:4407";
const id = n => `1463e353-67f6-4156-a648-${String(n).padStart(12, "0")}`;
const estate = id(1), actor = id(2), resident = id(3), homeA = id(10), homeB = id(11), threadA = id(20), threadB = id(21);
const jwt = `fixture.${Buffer.from(JSON.stringify({ id: actor, estate_id: estate, role: "estate_admin", exp: 2000000000 })).toString("base64url")}.fixture`;
await context.addCookies([{ name: "oyi_facility_token", value: jwt, url: app }]);
await context.addInitScript(token => localStorage.setItem("oyi_facility_token", token), jwt);
const counts = { [threadA]: 1, [threadB]: 2 };
const reads = [];
const names = { [homeA]: "Flat 120", [homeB]: "Flat 121" };
const threads = { [threadA]: homeA, [threadB]: homeB };
const bodies = { [threadA]: "Mock note about Flat 120", [threadB]: "Mock note about Flat 121" };
const messageId = thread => thread === threadA ? id(30) : id(31);
const estateRecord = { id: estate, name: "Fixture estate" };
const people = { id: resident, full_name: "Same resident", role: "resident", home_id: homeB };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };

await context.route("**/*", async route => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin === app) return route.continue();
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
  else if (path.endsWith("/residents")) json = { residents: [people] };
  else if (path === "/messages/inbox") json = { threads: Object.entries(threads).map(([id, home_id]) => ({
    id, estate_id: estate, home_id, kind: "direct", peer: people, unread_count: counts[id],
    last_message: { id: messageId(id), sender_id: resident, body: bodies[id], created_at: "2026-12-18T15:00:00Z" },
  })) };
  else if (path.startsWith("/messages/thread/")) {
    const [, , , thread, action] = path.split("/");
    if (action === "messages") json = { messages: [{ id: messageId(thread), thread_id: thread, sender_id: resident, body: bodies[thread], created_at: "2026-12-18T15:00:00Z" }] };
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
  await a.getByRole("link", { name: "Open resident conversation (1 unread)" }).click();
  await page.getByText(bodies[threadA], { exact: true }).last().waitFor();
  await header.getByText("2", { exact: true }).waitFor();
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
} finally { await browser.close(); }
