// Run against an isolated Next server with NEXT_PUBLIC_API_URL=http://127.0.0.1:4497.
// All requests except the local Next app are mocked or blocked.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const browser = await chromium.launch({executablePath:process.env.CHROME_BINARY, headless:true});
const app = process.env.FACILITY_FIXTURE_ORIGIN || "http://localhost:3503";
const api = "http://127.0.0.1:4497";
const id = i => `1463e353-67f6-4156-a648-${String(i).padStart(12,"0")}`;
const actor = id(1), estate = id(2), other = id(3), direct = id(4), bad = id(5);
const all = ["support.read","visitors.manage","services.read","community.read","cameras.view","estates.read","devices.read","wallets.read"];
try {
  for (const [width,theme,permissions] of [[1440,"light",all],[390,"dark",all],[320,"light",all],[390,"dark",["community.read"]]]) {
    const usr = {id:actor, role:permissions === all ? "facility_manager" : "guest", estate_id:estate, permissions, exp:2000000000};
    const token = `fixture.${Buffer.from(JSON.stringify(usr)).toString("base64url")}.fixture`;
    const bc = await browser.newContext({viewport:{width,height:850},colorScheme:theme});
    await bc.addCookies([{name:"oyi_facility_token",value:token,url:app}]);
    await bc.addInitScript(({token,theme})=>{
      localStorage.setItem("oyi_facility_token",token);
      localStorage.setItem("oyi-facility-appearance",theme);
    },{token,theme});
    let mismatched=false, sends=0;
    const visited=[];
    const thread = {id:direct, module:"community", surface:"facility", estate_id:estate, home_id:null, title:"Scoped discussion"};
    await bc.route("**/*", route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin===app)return route.continue();
      if(url.origin!==api)return route.abort();
      const headers={"access-control-allow-origin":app,"access-control-allow-credentials":"true","access-control-allow-headers":"*","access-control-allow-methods":"GET, POST, OPTIONS"};
      if(req.method()==="OPTIONS") return route.fulfill({status:204,headers});
      const path=url.pathname;
      visited.push(path);
      let json={};
      if(path==="/me/context") json={ok:true,user:usr};
      else if(path==="/me/context/resolved") json={context:{actor_id:actor,surface:"facility",estate_id:mismatched?other:estate,home_id:null,role:usr.role,permissions,estate:{id:estate,name:"Fixture Facility"}}};
      else if(path==="/oyi/threads") json={ok:true,threads:[thread,{...thread,id:bad,estate_id:other,module:"security",title:"Other estate"}]};
      else if(path===`/oyi/threads/${direct}/messages`) json={ok:true,thread,messages:[{id:id(6),thread_id:direct,role:"assistant",content:"Saved fixture transcript."}]};
      else if(path==="/oyi/runtime/conversation"&&req.method()==="POST"){
        sends++;
        const body=req.postDataJSON();
        assert.equal(body.estate_id,estate);
        assert.equal(body.module,"home");
        assert.equal(body.message,"Show the latest community posts");
        json={ok:true,response:{thread_id:direct,message:"Scoped fixture answer."}};
      } else if(req.method()!=="GET") return route.fulfill({status:405,headers,json:{ok:false}});
      return route.fulfill({json,headers});
    });
    const p=await bc.newPage();
    await p.goto(app+"/overview?mode=Twin");
    await p.waitForURL(url=>url.pathname==="/home");
    await p.getByRole("group",{name:"Conversation starters"}).waitFor();
    assert.equal(visited.filter(x=>x===`/oyi/threads/${direct}/messages`).length,0,"No saved conversation is fetched on entry");
    assert.equal(await p.getByText("Saved fixture transcript.",{exact:true}).count(),0);
    if(width<1024) await p.getByRole("button",{name:"Open menu",exact:true}).click();
    await p.getByRole("button",{name:"Scoped discussion",exact:true}).click();
    await p.getByText("Saved fixture transcript.",{exact:true}).waitFor();
    await p.reload();
    await p.getByRole("group",{name:"Conversation starters"}).waitFor();
    assert.equal(await p.getByText("Saved fixture transcript.",{exact:true}).count(),0,"Reload lands in a fresh conversation");
    assert.equal(visited.filter(x=>x===`/oyi/threads/${direct}/messages`).length,1,"Only explicit history selection reads the transcript");
    assert.equal(visited.filter(x=>x==="/facility/overview").length,0,"Dashboard feed must not load");
    assert.equal(visited.filter(x=>x==="/oyi/home/suggestions").length,0,"Do not call the Consumer-only feed");
    assert.equal(await p.getByText("Other estate",{exact:true}).count(),0);
    assert.equal(await p.getByRole("link",{name:"Overview",exact:true}).count(),0);
    const choices=p.getByRole("group",{name:"Conversation starters"}).getByRole("button");
    assert.equal(await choices.count(), permissions.length>1?3:1);
    assert.equal(await choices.first().innerText(),"Show the latest community posts");
    const rows = [
      ["Show the latest community posts", "Community", "lucide-users"],
      ...(permissions.length>1 ? [
        ["Show visitor passes", "Security & Access", "lucide-shield-check"],
        ["Show current maintenance requests", "Maintenance", "lucide-wrench"],
      ] : []),
    ];
    if(width<1024) await p.getByRole("button",{name:"Open menu",exact:true}).click();
    const nav = p.locator(width<1024?".fcp-drawer":".fcp-rail").getByRole("navigation",{name:"Facility workspaces"});
    const primary = await nav.locator(":scope > a").evaluateAll(links=>links.map(link=>link.getAttribute("aria-label")));
    assert.deepEqual(primary, permissions === all
      ? ["Home","Buildings","Assets","Security & Access","Maintenance","Community"]
      : ["Home","Security & Access","Community"]);
    assert.equal(await nav.getByRole("link",{name:"Finance",exact:true}).count(),0);
    if (permissions === all) {
      if (width < 1024) await nav.getByRole("button",{name:"More workspaces"}).press("Enter");
      else await nav.getByRole("button",{name:"More workspaces"}).click();
      const overflow = width < 1024 ? nav.locator("#facility-mobile-more-items") : nav.locator("#facility-more-panel");
      assert.equal(await overflow.getByRole("link",{name:"Finance",exact:true}).getAttribute("href"),"/wallets");
      assert.equal(await overflow.getByRole("link",{name:"Utilities",exact:true}).getAttribute("href"),"/services");
      assert.equal(await overflow.getByRole("link",{name:"Automation",exact:true}).getAttribute("href"),"/automation");
      assert.equal(await overflow.getByRole("link",{name:"Buildings",exact:true}).count(),0);
      assert.equal(await nav.getByRole("link",{name:"Buildings",exact:true}).getAttribute("href"),"/estate-structure");
      if (width < 1024) {
        const less = nav.getByRole("button",{name:"Show less"});
        assert.equal(await less.getAttribute("aria-expanded"),"true");
        assert.equal(await overflow.getByRole("link",{name:"Utilities",exact:true}).evaluate(link=>link===document.activeElement),true);
        const primaryIconX = await nav.getByRole("link",{name:"Community",exact:true}).locator("svg").evaluate(icon=>icon.getBoundingClientRect().x);
        for (const name of ["Utilities","Finance","Automation"]) {
          const icon = overflow.getByRole("link",{name,exact:true}).locator("svg");
          const iconX = await icon.evaluate(element=>element.getBoundingClientRect().x);
          assert.ok(Math.abs(iconX-primaryIconX)<=1,"Overflow icons align with pinned icons");
        }
        assert.ok(await less.evaluate(button=>button.previousElementSibling?.id==="facility-mobile-more-items"),"Show less follows the revealed workspaces");
        await less.press("Space");
        assert.equal(await nav.getByRole("link",{name:"Finance",exact:true}).count(),0);
        const more = nav.getByRole("button",{name:"More workspaces"});
        assert.equal(await more.getAttribute("aria-expanded"),"false");
        assert.equal(await more.evaluate(button=>button===document.activeElement),true);
      }
      else await nav.getByRole("button",{name:"More workspaces"}).click();
    }
    for (const [prompt, domain, glyph] of rows) {
      const starterIcon=p.locator(".fcp-home-starters button").filter({hasText:prompt}).locator(".fcp-starter-icon svg");
      const sidebarIcon=p.locator(width<1024?".fcp-drawer":".fcp-rail").getByRole("link",{name:domain,exact:true}).locator("svg");
      assert.ok((await starterIcon.getAttribute("class")).split(" ").includes(glyph));
      assert.equal((await sidebarIcon.getAttribute("class")).split(" ").includes(glyph),true);
    }
    if(width<1024) await p.locator(".fcp-drawer").getByRole("button",{name:"Close menu",exact:true}).click();
    const question=p.getByRole("textbox",{name:"Message Oyi"});
    await choices.first().click();
    assert.equal(sends,0,"Filling a suggestion cannot send it");
    assert.equal(await question.inputValue(),"Show the latest community posts");
    await p.getByRole("button",{name:"Send message",exact:true}).click();
    await p.getByText("Scoped fixture answer.",{exact:true}).waitFor();
    assert.equal(sends,1);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+2));
    await p.goto(app+"/facility-intelligence");
    await p.waitForURL(url=>url.pathname==="/home");
    mismatched=true;
    await p.reload();
    await p.getByText("Facility chat requires verified facility context.").waitFor();
    assert.equal(await p.getByRole("group",{name:"Conversation starters"}).count(),0);
    assert.equal(await p.getByRole("textbox",{name:"Message Oyi"}).count(),0);
    await bc.close();
  }
  const unauth=await browser.newPage();
  await unauth.goto(app+"/overview");
  await unauth.waitForURL(url=>url.pathname==="/login");
  console.log("Facility Home browser: redirects, permission/ranking, fill and single scoped reply, phone width, signed-out and wrong-estate fail-closed passed");
} finally { await browser.close(); }
