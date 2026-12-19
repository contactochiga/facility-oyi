// Local, isolated browser acceptance for the Settings workspace. No writes reach a backend.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY, headless: true });
const app = process.env.FACILITY_FIXTURE_ORIGIN || "http://127.0.0.1:3501";
const api = "http://127.0.0.1:4497";
const estate = "1463e353-67f6-4156-a648-000000000001", actor = "1463e353-67f6-4156-a648-000000000002";
const user = { id: actor, email: "operator@example.test", role: "estate_admin", estate_id: estate, permissions: ["audit.read"] };
const token = `fixture.${Buffer.from(JSON.stringify({ ...user, exp: 2000000000 })).toString("base64url")}.fixture`;
const estateRecord = { id: estate, name: "Fixture estate", timezone: "Africa/Lagos" };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };
const routes = {
  "/me/context": { ...user, user, estate: estateRecord },
  "/facility/overview": { estate: estateRecord },
  "/facility/estates": { estates: [estateRecord] },
  "/facility/estate-users": { users: [{ id: "membership", role: "estate_admin", status: "active", users: { ...user, full_name: "Fixture operator" } }] },
  "/facility/estate-invites": { invites: [{ id: "invite", email: "invite@example.test", role: "security_operator", status: "pending" }] },
  "/facility/audit-events": { events: [{ id: "audit", action: "settings.updated", resource_type: "settings", occurred_at: "2026-11-18T12:00:00Z", actor_role: "estate_admin" }] },
  "/facility/devices/operations": { providers: [{ provider: "tuya", status: "disconnected" }] },
  "/facility/platform/deployment-readiness": { checks: [{ name: "APNs", status: "healthy" }, { name: "FCM", status: "missing" }] },
  "/facility/automation/policy": { policy: [{ actionId: "device.on", executionLevel: "manual_only" }] },
  "/notifications/preferences": { items: [{ category: "security", in_app_enabled: true, push_enabled: false }] },
};
const writes = [];
async function readable(locator) {
  const ratio = await locator.evaluate(e => {
    const rgb = value => value.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
    const luminance = parts => parts.slice(0, 3).map(c => c/255).map(c => c <= .04045 ? c/12.92 : ((c + .055)/1.055)**2.4).reduce((t,x,i) => t+x*[.2126,.7152,.0722][i], 0);
    let node = e, background;
    while(node) {
      const color = rgb(getComputedStyle(node).backgroundColor);
      if (color.length === 3 || color[3] === 1) { background = color; break; }
      node = node.parentElement;
    }
    const a = luminance(rgb(getComputedStyle(e).color)), b = luminance(background);
    return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  });
  assert.ok(ratio >= 4.5, `Expected readable text; got ${ratio.toFixed(2)} for ${await locator.textContent()}`);
}

try {
  for (const [theme,width] of [["light",1440],["dark",1440],["light",390],["dark",390]]) {
    const context = await browser.newContext({ colorScheme: theme, viewport: { width, height: 850 } });
    await context.addCookies([{ name: "oyi_facility_token", value: token, url: app }]);
    await context.addInitScript(({ token, theme }) => {
      localStorage.setItem("oyi_facility_token", token);
      localStorage.setItem("oyi-facility-appearance", theme);
    }, { token, theme });
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === app) return route.continue();
      if (url.origin !== api) return route.abort();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (request.method() !== "GET") { writes.push(url.pathname); return route.fulfill({ status: 405, headers }); }
      return route.fulfill({ json: routes[url.pathname] || {}, headers });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const work = page.locator(".fcp-workspace-content");
    async function panels() {
      const cards = await work.locator("[data-settings-card]").filter({ visible: true }).all();
      assert.ok(cards.length, "Expected visible Settings cards");
      for (const card of cards) {
        assert.equal(await card.evaluate(e => {
          const css = getComputedStyle(e), hex = css.getPropertyValue("--card").trim().slice(1);
          const bytes = (hex.length === 3 ? [...hex].map(n => n+n) : hex.match(/../g)).map(n => parseInt(n,16));
          return css.backgroundColor === `rgb(${bytes.join(", ")})`;
        }), true, "Card must use the active shell surface");
        for (const heading of await card.getByRole("heading").all()) await readable(heading);
      }
      assert.ok(await work.evaluate(e => e.scrollWidth <= e.clientWidth + 2), "Settings must not overflow horizontally");
    }
    async function tab(name) {
      if (width < 1024) await page.getByRole("button", { name: "Open menu", exact: true }).click();
      const group = page.getByRole("group", { name: "Settings sections" }).filter({ visible: true });
      await group.getByRole("button", { name, exact: true }).click();
    }
    async function closeWithEscape() {
      await page.keyboard.press("Escape");
      await work.getByRole("dialog").waitFor({ state: "hidden" });
    }

    await page.goto(`${app}/facility-administration?tab=profile`);
    await work.getByLabel("Facility name", { exact: true }).waitFor();
    await readable(work.getByLabel("Facility name", { exact: true }));
    await work.getByRole("button", { name: "Send code", exact: true }).waitFor();
    assert.equal(await work.getByRole("button", { name: "Save changes", exact: true }).isEnabled(), false);
    assert.equal(await work.getByText("Audit Events", { exact: true }).count(), 0);
    await panels();
    if (process.env.SETTINGS_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.SETTINGS_SCREENSHOT_DIR}/profile-${theme}-${width}.png`});

    await tab("Operators");
    const operator = work.getByRole("row").filter({ hasText: "Fixture operator" });
    await operator.getByRole("button", { name: "Inspect" }).click();
    const dialog = work.getByRole("dialog", { name: "Fixture operator" });
    await dialog.waitFor();
    await readable(dialog.getByRole("heading"));
    await panels();
    await closeWithEscape();
    await work.getByRole("button", { name: "Invite Operator" }).click();
    await work.getByLabel("Operator email").fill("draft@example.test");
    await work.getByLabel("Role for invited operator").selectOption("security_operator");
    assert.equal(await work.getByRole("button", { name: "Send invite" }).isEnabled(), true);
    await readable(work.getByLabel("Role for invited operator"));
    await work.getByRole("button", { name: "Cancel", exact: true }).click();
    await panels();

    for (const [name, expected] of [["Roles","Facility Owner"],["Permissions","Permissions"],["Audit","settings.updated"],["Automation","Automatic Execution"],["Integrations","disconnected"],["Notifications","APNs"],["Security","Authentication"]]) {
      await tab(name);
      await work.getByText(expected, { exact: true }).filter({visible:true}).first().waitFor();
      await panels();
    }
    await work.getByRole("link", { name: "Audit", exact: true }).click();
    await work.getByLabel("Audit domain").selectOption("settings");
    await work.getByText("settings.updated", { exact: true }).waitFor();
    await work.getByLabel("Search audit entries").fill("no matching audit record");
    assert.equal(await work.getByText("settings.updated", { exact: true }).count(), 0);
    await context.close();
    console.log(`Settings: all nine sections, modal, forms and deep links passed (${theme}, ${width}px)`);
  }
  assert.deepEqual(writes, []);
} finally { await browser.close(); }
