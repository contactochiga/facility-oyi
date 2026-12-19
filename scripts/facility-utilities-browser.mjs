// Isolated browser acceptance. Start Facility dev against http://127.0.0.1:4493.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY, headless: true });
const app = process.env.FACILITY_FIXTURE_ORIGIN || "http://127.0.0.1:3493";
const api = "http://127.0.0.1:4493";
const id = n => `1463e353-67f6-4156-a648-${String(n).padStart(12, "0")}`;
const estate = id(1), actor = id(2), flatA = id(10), flatB = id(11);
const jwt = `fixture.${Buffer.from(JSON.stringify({ id: actor, estate_id: estate, role:"estate_admin", exp:2000000000 })).toString("base64url")}.fixture`;
const estateRecord = { id: estate, name: "Fixture estate" };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };
let unavailable = false;
let writeAttempts = 0;
try {
  for (const theme of ["light", "dark"]) {
    const mobile = theme === "dark";
    const context = await browser.newContext({ colorScheme:theme, viewport:mobile ? {width:390,height:844} : {width:1440,height:950} });
    await context.addCookies([{ name:"oyi_facility_token", value:jwt, url:app }]);
    await context.addInitScript(token => localStorage.setItem("oyi_facility_token", token),jwt);
    await context.route("**/*", async route => {
      const r = route.request(), u = new URL(r.url());
      if (u.origin === app) return route.continue();
      if (u.origin !== api) return route.abort();
      if (r.method() === "OPTIONS") return route.fulfill({status:204,headers});
      if (r.method() !== "GET") { writeAttempts++; return route.fulfill({status:405,headers}); }
      let json = {};
      if (u.pathname === "/me/context") json = { id:actor, user:{id:actor,role:"estate_admin",estate_id:estate}, estate_id:estate, estate:estateRecord };
      if (u.pathname === "/facility/overview") json = { estate:estateRecord };
      if (u.pathname === "/services/accounts") {
        if (unavailable) return route.fulfill({status:503,json:{error:"Fixture utility records unavailable"},headers});
        json = { accounts:[
          { id:id(20),home_id:flatA,home_label:"Flat 120",resident_name:"Example resident",service_key:"utility_token",service_title:"Electricity",meter_number:"MTR-120",status:"active",vending_readiness:"not_ready",provider:"Fixture power",provider_health:"healthy" },
          { id:id(21),home_id:flatB,home_label:"Flat 121",service_key:"water_service",service_title:"Water",meter_number:"MTR-121",status:"active",provider:"Fixture water" },
        ] };
      }
      if (u.pathname === "/services/config") json = { configs:[{ service_key:"utility_token",title:"Electricity tariff",active:true,metadata:{ electricity:{ vending_mode:"facility" } } }] };
      if (u.pathname === "/services/estate/transactions") json = { transactions:[{ id:id(31),home_id:flatA,service_key:"utility_token",amount:2500,currency:"NGN",status:"pending",settlement_status:"unsupported" }] };
      if (u.pathname === "/services/estate/payments") json = { payments:[{ id:id(40),home_label:"Flat 120",service_title:"Fixture wallet payment",amount:2500,status:"completed" }] };
      if (u.pathname === "/services/events") json = { events:[] };
      return route.fulfill({json,headers});
    });
    const page = await context.newPage();
    await page.goto(`${app}/services?home_id=${flatA}`);
    const workspace = page.locator("[data-utilities-workspace]");
    const flat = workspace.getByRole("button",{name:/Flat 120/});
    await flat.waitFor();
    if (mobile) {
      await page.getByRole("button",{name:"Open menu",exact:true}).click();
      const workspaces = page.getByRole("navigation",{name:"Facility workspaces"}).filter({visible:true});
      await workspaces.locator('summary[title="More workspaces"]').click();
      await workspaces.getByRole("link",{name:"Overview",exact:true}).waitFor();
      assert.equal(await workspaces.locator('a[href="/facility-administration"]').count(),0);
      const drawerMenu = page.getByRole("dialog",{name:"Facility navigation"});
      await drawerMenu.locator(".fcp-account > summary").click();
      await drawerMenu.getByRole("link",{name:"Settings",exact:true}).waitFor();
      await drawerMenu.getByRole("button",{name:"Close menu",exact:true}).click();
    } else {
      await page.getByRole("button",{name:"More workspaces",exact:true}).click();
      const more = page.locator("#facility-more-panel");
      await more.getByRole("link",{name:"Overview",exact:true}).waitFor();
      assert.equal(await more.locator('a[href="/facility-administration"]').count(),0);
      await page.keyboard.press("Escape");
      const profile = page.locator(".fcp-rail .fcp-account");
      await profile.locator("summary").press("Enter");
      await profile.getByRole("link",{name:"Settings",exact:true}).waitFor();
      await profile.locator("summary").press("Enter");
    }

    assert.equal(await flat.getAttribute("aria-expanded"), "true");
    assert.equal(await workspace.getByRole("button",{name:/Flat 121/}).count(),0);
    await workspace.getByRole("button",{name:"Show all homes"}).click();
    await workspace.getByRole("button",{name:/Flat 121/}).waitFor();
    const search = workspace.getByRole("textbox",{name:"Search utility accounts"});
    await search.fill("MTR-120");
    const account = workspace.getByRole("button",{name:/Electricity.*MTR-120/});
    await account.waitFor();
    assert.equal(await workspace.getByRole("button",{name:/Flat 121/}).count(),0);
    await flat.click();
    assert.equal(await flat.getAttribute("aria-expanded"),"false");
    await flat.click();
    await account.click();
    const drawer = page.locator('[data-drawer-appearance="workspace"]');
    await drawer.getByText("Meter ID",{exact:true}).waitFor();
    assert.equal(await drawer.evaluate(el => getComputedStyle(el).backgroundColor),await page.locator("[data-utilities-workspace]").evaluate(el => getComputedStyle(el).backgroundColor));
    assert.equal(await drawer.getByText("KCT",{exact:true}).isVisible(),false);
    await drawer.getByText("Meter technical details").click();
    await drawer.getByText("KCT",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Close drawer"}).click();
    {
      if (mobile) await page.getByRole("button",{name:"Open menu",exact:true}).click();
      const nav = page.getByRole("navigation",{name:"Utilities workspace"}).filter({visible:true});
      await nav.getByRole("button",{name:"Service policies"}).click();
      await workspace.getByRole("button",{name:/Electricity tariff/}).click();
      await drawer.getByText("Vending mode",{exact:true}).waitFor();
      for (const title of ["Policy details","Rates & billing","Purchase controls","Fees & taxes","Fulfilment & support"]) await drawer.getByText(title,{exact:true}).waitFor();
      assert.equal(await drawer.evaluate(el => el.scrollWidth > el.clientWidth + 2),false);
      await drawer.getByLabel("Policy title").fill("Unsaved local edit");
      await page.getByRole("button",{name:"Close drawer"}).click();
      if (mobile) await page.getByRole("button",{name:"Open menu",exact:true}).click();
      await nav.getByRole("button",{name:"Providers"}).click();
      await workspace.getByText("Fixture power",{exact:true}).waitFor();
      if (mobile) await page.getByRole("button",{name:"Open menu",exact:true}).click();
      await nav.getByRole("button",{name:"Transactions"}).click();
      await workspace.getByText("Fixture wallet payment",{exact:true}).waitFor();
      const service = workspace.locator("[data-utility-record]").filter({hasText:"Settlement: Unsupported"});
      await service.getByText("Pending",{exact:true}).waitFor();
      for (const row of await workspace.locator("[data-utility-record]").all()) {
        const styles = await row.evaluate(el => {
          const rgb = v => v.match(/\d+(?:\.\d+)?/g).slice(0,3).map(x=>Number(x)/255);
          const lum = v => rgb(v).map(x=>x<=.04045 ? x/12.92 : ((x+.055)/1.055)**2.4).reduce((v,x,i)=>v+x*[.2126,.7152,.0722][i],0);
          const bg = getComputedStyle(el).backgroundColor;
          const l = lum(bg);
          const min = Math.min(...[...el.querySelectorAll("p")].map(p=> {
            const c = lum(getComputedStyle(p).color);
            return (Math.max(l,c)+.05)/(Math.min(l,c)+.05);
          }));
          return {bg,min,card:getComputedStyle(el.closest("[data-utilities-workspace]")).backgroundColor};
        });
        assert.equal(styles.bg, styles.card);
        assert.ok(styles.min >= 4.5, `Utility record text contrast: ${styles.min}`);
      }

      unavailable = true;
      await workspace.getByRole("button",{name:"Refresh",exact:true}).click();
      await workspace.getByRole("alert").waitFor();
      unavailable = false;
    }
    if (mobile) {
      const clipped = await workspace.evaluate(el => el.scrollWidth > el.clientWidth + 2);
      assert.equal(clipped,false,"Utility workspace must fit the mobile viewport");
    }
    await context.close();
  }
  assert.equal(writeAttempts,0,"Verification must not write to the backend");
  console.log("Utilities browser passed in light desktop and dark mobile; no writes.");
} finally {
  await browser.close();
}
