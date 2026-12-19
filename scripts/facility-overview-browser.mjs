// Isolated browser smoke. Start Facility with NEXT_PUBLIC_API_URL=http://127.0.0.1:4497.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY, headless: true });
const app = process.env.FACILITY_FIXTURE_ORIGIN || "http://127.0.0.1:3502";
const api = "http://127.0.0.1:4497";
const estate = "1463e353-67f6-4156-a648-000000000001", actor = "1463e353-67f6-4156-a648-000000000002";
const user = { id: actor, role: "estate_admin", estate_id: estate };
const ie = {id:estate,name:"Fixture estate"};
const token = `fixture.${Buffer.from(JSON.stringify({ ...user, exp: 2000000000 })).toString("base64url")}.fixture`;
const headers = { "access-control-allow-origin":"*", "access-control-allow-headers":"*", "access-control-allow-methods":"GET, OPTIONS" };
const writes = [];
try {
  for (const [theme,width] of [["light",1440],["dark",1440],["light",390],["dark",390]]) {
    const context=await browser.newContext({colorScheme:theme,viewport:{width,height:850}});
    await context.addCookies([{name:"oyi_facility_token",value:token,url:app}]);
    await context.addInitScript(({token,theme})=>{
      localStorage.setItem("oyi_facility_token",token);
      localStorage.setItem("oyi-facility-appearance",theme);
    },{token,theme});
    let blockVisitors=false;
    const responses={
      "/me/context":{...user,user,estate:ie},
      "/me/context/resolved":{context:{actor_id:actor,estate_id:estate,estate:ie,surface:"facility",permissions:[]}},
      "/facility/overview":{estate_id:estate,estate:ie},
      "/facility/estates":{estates:[ie]},
      [`/facility/estates/${estate}/buildings`]:{buildings:[{id:"building",name:"Fixture Block"}]},
      [`/facility/estates/${estate}/homes`]:{homes:[{id:"unit",name:"Fixture Flat"}]},
      "/facility/devices/operations":{registry:[{id:"pump",name:"Fixture Pump",building_id:"building",status:"offline"}],edge_nodes:[]},
      "/facility/maintenance":{requests:[{id:"work",title:"Fixture work order",status:"open"}]},
      "/facility/visitors":{visitors:[]},
      "/notifications":{items:[{id:"notice",title:"Fixture notice",created_at:"2026-12-18T09:00:00Z"}]},
      [`/cameras/inventory/estate/${estate}`]:{cameras:[]},
      "/facility/devices":{devices:[]},
    };
    await context.route("**/*",route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin===app)return route.continue();
      if(url.origin!==api)return route.abort();
      if(request.method()==="OPTIONS")return route.fulfill({status:204,headers});
      if(request.method()!=="GET"){writes.push(url.pathname);return route.fulfill({status:405,headers});}
      if(blockVisitors&&url.pathname==="/facility/visitors")return route.fulfill({status:503,headers,json:{error:"fixture unavailable"}});
      return route.fulfill({headers,json:responses[url.pathname]||{}});
    });
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    const work=page.locator(".fcp-workspace-content");
    await page.goto(`${app}/overview`);
    await work.getByText("Fixture Block",{exact:true}).waitFor();
    await work.getByText("0 visitors today",{exact:true}).waitFor();
    for(const name of ["Attention","Recent Activity","System Health","Operational Trend","Utilities Overview","Security Overview","Maintenance Overview","People & Access","Quick Actions"]){
      await work.getByRole("heading",{name,exact:true}).waitFor();
    }
    assert.equal(await work.getByRole("link",{name:"Manage buildings"}).getAttribute("href"),"/estate-structure");
    const group=work.getByRole("group",{name:"Facility views"});
    for(const [mode,expected] of [["Twin","Digital Twin not configured"],["Cameras","No cameras connected"],["Occupancy","Registered"],["Infrastructure","Fixture Pump"],["Operations","Fixture Block"]]){
      await group.getByRole("button",{name:mode,exact:true}).click();
      await work.locator("[data-overview-panel]").filter({has:page.getByRole("heading",{name:"Live Facility View"})}).getByText(expected,{exact:true}).waitFor();
    }
    const panels=await work.locator("[data-overview-panel]").all();
    assert.ok(panels.length>=15);
    for(const panel of panels){
      assert.ok(await panel.evaluate(el=>{
        const s=getComputedStyle(el), h=s.getPropertyValue("--card").trim().slice(1);
        const rgb=(h.length===3?[...h].map(x=>x+x):h.match(/../g)).map(x=>parseInt(x,16));
        return s.backgroundColor===`rgb(${rgb.join(", ")})`;
      }));
    }
    assert.ok(await work.evaluate(e=>e.scrollWidth<=e.clientWidth+2));
    if(process.env.OVERVIEW_SCREENSHOT_DIR)await page.screenshot({path:`${process.env.OVERVIEW_SCREENSHOT_DIR}/overview-${theme}-${width}.png`});
    if (theme==="light"&&width===1440){
      blockVisitors=true;
      await page.reload();
      await work.getByText("Visitor data unavailable",{exact:true}).waitFor();
      await work.getByRole("status").filter({hasText:"Unavailable counts are not zero"}).waitFor();
      assert.equal(await work.getByText("0 visitors today",{exact:true}).count(),0);
      blockVisitors=false;
      await work.getByRole("button",{name:"Refresh data"}).click();
      await work.getByText("0 visitors today",{exact:true}).waitFor();
    }
    await context.close();
    console.log(`Facility Overview modes and theme passed (${theme}, ${width}px)`);
  }
  assert.deepEqual(writes,[]);
} finally {await browser.close();}
