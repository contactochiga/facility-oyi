// Start Facility dev against http://127.0.0.1:4494 with isolated fixture routing.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const browser = await chromium.launch({ executablePath:process.env.CHROME_BINARY, headless:true });
const app = process.env.FACILITY_FIXTURE_ORIGIN || "http://127.0.0.1:3494";
const api = "http://127.0.0.1:4494";
const id = n => `1463e353-67f6-4156-a648-${String(n).padStart(12,"0")}`;
const estate = id(10), actor = id(20);
const jwt = `fixture.${Buffer.from(JSON.stringify({ id:actor,estate_id:estate,role:"estate_admin",exp:2000000000 })).toString("base64url")}.fixture`;
const headers = { "access-control-allow-origin":"*", "access-control-allow-headers":"*", "access-control-allow-methods":"GET, OPTIONS" };
let writes = 0;
try {
  for (const colorScheme of ["light", "dark"]) {
    const context = await browser.newContext({ colorScheme,viewport:colorScheme === "dark" ? { width:390,height:844 } : { width:1440,height:900 } });
    await context.addCookies([{ name:"oyi_facility_token", value:jwt, url:app }]);
    await context.addInitScript(token => localStorage.setItem("oyi_facility_token",token),jwt);
    let devicesUnavailable = false, maintenanceUnavailable = false, empty = false;
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === app) return route.continue();
      if (url.origin !== api) return route.abort();
      if (request.method() === "OPTIONS") return route.fulfill({ status:204,headers });
      if (request.method() !== "GET") { writes++; return route.fulfill({ status:405,headers }); }
      let json = {};
      if (url.pathname === "/facility/devices") {
        if (devicesUnavailable) return route.fulfill({ status:503,headers,json:{ error:"fixture unavailable" } });
        json = { devices:empty ? [] : [
          { id:id(30),name:"Borehole pump",type:"pump",status:"online" },
          { id:id(31),name:"Power prepaid meter",type:"electric_meter",status:"online" },
        ] };
      }
      if (url.pathname === "/facility/maintenance") {
        if (maintenanceUnavailable) return route.fulfill({ status:503,headers,json:{ error:"fixture unavailable" } });
        json = { requests:empty ? [] : [
          { id:id(40),title:"Sink leak",status:"open",created_at:"2026-12-18T23:00:00Z" },
          { id:id(41),title:"Water restored",status:"verified",created_at:"2026-12-18T23:00:00Z" },
          { id:id(42),title:"Power prepaid meter",status:"open",created_at:"2026-12-18T23:00:00Z" },
        ] };
      }
      if (url.pathname === "/me/context") json = { id:actor,user:{ id:actor,role:"estate_admin",estate_id:estate },estate_id:estate,estate:{ id:estate,name:"Fixture estate" } };
      return route.fulfill({ json,headers });
    });
    const page = await context.newPage();
    await page.goto(app + "/water");
    const workspace = page.locator("[data-water-workspace]");
    await workspace.getByText("Borehole pump",{ exact:true }).waitFor();
    await workspace.getByText("Sink leak",{ exact:true }).waitFor();
    await workspace.getByText("Water restored",{ exact:true }).waitFor();
    assert.equal(await workspace.getByText("Power prepaid meter",{ exact:true }).count(),0);
    await workspace.getByText(/1 open ·/).waitFor();
    assert.equal(await workspace.getByRole("link",{ name:"Open Maintenance" }).getAttribute("href"), "/maintenance");
    assert.equal(await workspace.evaluate(el => el.scrollWidth > el.clientWidth + 2),false);
    devicesUnavailable = true;
    await workspace.getByRole("button",{ name:"Refresh" }).click();
    await workspace.getByRole("alert").getByText(/Water device data is unavailable/).waitFor();
    await workspace.getByText("Sink leak",{ exact:true }).waitFor();
    devicesUnavailable = false;
    maintenanceUnavailable = true;
    await workspace.getByRole("button",{ name:"Refresh" }).click();
    await workspace.getByRole("alert").getByText(/Water maintenance data is unavailable/).waitFor();
    await workspace.getByText("Borehole pump",{ exact:true }).waitFor();
    maintenanceUnavailable = false;
    empty = true;
    await workspace.getByRole("button",{ name:"Refresh" }).click();
    await workspace.getByText("No water devices are registered.").waitFor();
    await workspace.getByText("No water maintenance requests found.").waitFor();
    await context.close();
  }
  assert.equal(writes,0);
  console.log("Water browser acceptance passed in light desktop and dark mobile; partial failure, recovery and empty states; no writes.");
} finally { await browser.close(); }
