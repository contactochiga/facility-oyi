/* Isolated Facility visitor acceptance. All backend reads/writes are fixture-only. */
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY, headless: true, args: ["--no-sandbox"] });
const app = process.env.FACILITY_FIXTURE_ORIGIN || "http://127.0.0.1:3504";
const api = "http://127.0.0.1:4497";
const id = i => `1463e353-67f6-4156-a648-${String(i).padStart(12,"0")}`;
const actor = id(1), estate = id(2), home = id(3), unknown = id(4), visitor = id(5), entered = id(6), exited = id(7), expired = id(8);
const permissions = ["visitors.manage", "estates.read"];
const user = { id: actor, role: "facility_manager", estate_id: estate, permissions, exp: 2000000000 };
const token = `fixture.${Buffer.from(JSON.stringify(user)).toString("base64url")}.fixture`;
const headers = {"access-control-allow-origin":app,"access-control-allow-credentials":"true","access-control-allow-headers":"*","access-control-allow-methods":"GET, POST, PATCH, OPTIONS"};
const now = Date.now(), past = new Date(now - 86_400_000).toISOString(), future = new Date(now + 3_600_000).toISOString();
const baseRow = { visitor_name:"Fixture visitor", visitor_phone:"0000000000", purpose:"Fixture visit", estate_id:estate, home_id:home, home:{id:home,name:"Fixture Flat 120"}, created_at:past, expires_at:future };
for (const [width, theme] of [[1440,"light"],[390,"light"],[390,"dark"]]) {
  const ctx = await browser.newContext({viewport:{width,height:850}, colorScheme:theme});
  await ctx.addCookies([{name:"oyi_facility_token",value:token,url:app}]);
  await ctx.addInitScript(({token,theme}) => { localStorage.setItem("oyi_facility_token",token); localStorage.setItem("oyi-facility-appearance",theme); },{token,theme});
  const rows = [
    {...baseRow,id:visitor,status:"active"},
    {...baseRow,id:entered,status:"entered",visitor_name:"Already inside",expires_at:past},
    {...baseRow,id:exited,status:"exited",visitor_name:"Already exited",expires_at:past},
    {...baseRow,id:expired,status:"active",visitor_name:"Expired credential",expires_at:past},
  ];
  const history = [{type:"created",note:"Pass created",at:past}];
  const writes = [], unsupportedWrites = [];
  let mismatchTimeline = false;
  await ctx.route("**/*", async route => {
    const req=route.request(), url=new URL(req.url());
    if(url.origin===app)return route.continue();
    if(url.origin!==api)return route.abort();
    if(req.method()==="OPTIONS") return route.fulfill({status:204,headers});
    let json={}; const path=url.pathname;
    if(path==="/me/context") json={ok:true,user};
    else if(path==="/me/context/resolved") json={context:{actor_id:actor,surface:"facility",estate_id:estate,home_id:null,role:user.role,permissions,estate:{id:estate,name:"Fixture estate"}}};
    else if(path==="/facility/visitors"&&req.method()==="GET") json={visitors:rows};
    else if(path==="/facility/visitors/verify"&&req.method()==="POST"){
      const code=req.postDataJSON().code; writes.push(["verify",code]);
      json=code==="CROSS" ? {valid:true,visitor:{...rows[0],estate_id:unknown}} :
        code==="UNLINKED" ? {valid:true,visitor:{...rows[0],home_id:null}} :
        code==="VALID" ? {valid:true,visitor:rows[0]} : {valid:false};
      if(code==="VALID"&&!history.some(item=>item.type==="verified")) history.push({type:"verified",at:new Date().toISOString(),note:"Gate staff verified the pass."});
    } else if(path===`/facility/visitors/${visitor}/timeline`&&req.method()==="GET") json={ok:true,visitor:mismatchTimeline?{...rows[0],estate_id:unknown}:rows[0],timeline:history};
    else if(path.startsWith("/facility/visitors/")&&path.endsWith("/timeline")&&req.method()==="GET"){
      const row=rows.find(item=>path.includes(item.id)); json={ok:true,visitor:row,timeline:[]};
    } else if(path===`/facility/visitors/${visitor}`&&req.method()==="PATCH"){
      const status=req.postDataJSON().status; writes.push(["status",status]); rows[0].status=status; history.push({type:status,at:new Date().toISOString(),note:`Fixture ${status}`});
      json={ok:true,visitor:rows[0]};
    } else if(req.method()!=="GET"){
      unsupportedWrites.push([req.method(),path]); return route.fulfill({status:405,json:{ok:false},headers});
    }
    return route.fulfill({json,headers});
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45_000);
  const registry = page.locator(".visitor-registry");
  const verify = page.getByRole("dialog",{name:"Verify Visitor"});
  const drawer = page.locator("aside[data-drawer-appearance=workspace]");
  const row = name => width>=768 ? registry.getByRole("row").filter({hasText:name}) : registry.getByRole("button").filter({hasText:name}).filter({visible:true});
  const openRow = async name => { const r=row(name); if(width>=768) await r.getByRole("button",{name:"Review"}).click(); else await r.click(); await drawer.getByRole("heading",{name,exact:true}).waitFor(); };
  const filter = name => registry.getByRole("button",{name,exact:true});
  const code = async value => { await verify.getByRole("textbox",{name:"Access / Verification Code"}).fill(value); await verify.getByRole("button",{name:"Verify",exact:true}).click(); };
  try {
    await page.goto(app+"/traffic?view=visitors");
    await registry.getByRole("heading",{name:"Visitor Registry"}).waitFor();
    await row("Fixture visitor").waitFor();
    assert.equal(await registry.getByRole("textbox",{name:"Search visitors"}).count(),1);
    await filter("Pending").click();
    await row("Fixture visitor").waitFor(); assert.equal(await row("Expired credential").count(),0);
    await openRow("Fixture visitor");
    await drawer.getByRole("button",{name:"Approve pass"}).waitFor();
    assert.equal(await drawer.getByRole("button",{name:"Record entry"}).count(),0);
    await drawer.getByRole("button",{name:"Approve pass"}).click();
    await drawer.getByRole("button",{name:"Verify code for entry"}).waitFor();
    assert.equal(await drawer.getByRole("button",{name:"Record entry"}).count(),0);
    await drawer.getByRole("button",{name:"Verify code for entry"}).click();
    await verify.waitFor();
    await code("CROSS");
    await verify.getByRole("alert").waitFor(); assert.equal(await verify.getByText("Fixture visitor",{exact:true}).count(),0);
    await code("UNLINKED");
    await verify.getByRole("alert").waitFor(); assert.equal(await verify.getByRole("button",{name:"Review visitor"}).count(),0);
    await code("VALID");
    await verify.getByText("Pass verified. This does not record entry or open a gate.").waitFor();
    await verify.getByText("Fixture Flat 120",{exact:true}).waitFor();
    await verify.getByRole("button",{name:"Review visitor"}).click();
    await drawer.getByRole("button",{name:"Record entry"}).waitFor();
    await drawer.getByText("Code verified for this visitor.").waitFor();
    await drawer.getByRole("button",{name:"Record entry"}).click();
    await drawer.getByRole("button",{name:"Record exit"}).waitFor();
    await drawer.getByText("Fixture entered",{exact:true}).waitFor();
    await drawer.getByRole("button",{name:"Record exit"}).click();
    await drawer.getByText("Fixture exited",{exact:true}).waitFor();
    assert.equal(await drawer.getByRole("button",{name:"Record exit"}).count(),0);
    await drawer.getByRole("button",{name:"Close drawer"}).click();
    assert.deepEqual(writes,[["status","approved"],["verify","CROSS"],["verify","UNLINKED"],["verify","VALID"],["status","entered"],["status","exited"]]);
    await filter("Entered").click(); await row("Already inside").waitFor(); assert.equal(await row("Already exited").count(),0);
    await openRow("Already inside"); await drawer.getByRole("button",{name:"Record exit"}).waitFor();
    await drawer.getByRole("button",{name:"Close drawer"}).click();
    await filter("Exited").click(); await row("Already exited").waitFor(); await row("Fixture visitor").waitFor();
    await filter("Expired").click(); await row("Expired credential").waitFor(); assert.equal(await row("Already inside").count(),0);
    await filter("All").click(); mismatchTimeline=true;
    await openRow("Fixture visitor"); await drawer.getByText(/Verified visitor history is unavailable/).waitFor();
    assert.equal(await drawer.getByRole("button",{name:"Record exit"}).count(),0);
    await drawer.getByRole("button",{name:"Close drawer"}).click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 2), "Viewport must not overflow");
    assert.deepEqual(unsupportedWrites,[]);
    console.log(`Facility visitor acceptance passed (${width}px ${theme}): scoped code, approve, verify, entry, exit, preserved expired history, mismatch fail closed`);
  } catch (error) { console.error("Fixture debug:", page.url(), (await page.locator("body").innerText()).slice(0,3000)); throw error; } finally {await ctx.close();}
}
await browser.close();
