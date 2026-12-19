// Isolated visual/interaction acceptance. Start Facility with NEXT_PUBLIC_API_URL=http://127.0.0.1:4497.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY, headless: true });
const app = process.env.FACILITY_FIXTURE_ORIGIN || "http://127.0.0.1:3497";
const api = "http://127.0.0.1:4497";
const estate = "1463e353-67f6-4156-a648-000000000001", actor = "1463e353-67f6-4156-a648-000000000002";
const jwt = `fixture.${Buffer.from(JSON.stringify({id:actor,estate_id:estate,role:"estate_admin",exp:2000000000})).toString("base64url")}.fixture`;
const estateRecord = {id:estate,name:"Fixture estate"};
const headers = {"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET, POST, OPTIONS"};
const stamp = "2026-11-18T12:00:00Z";
const action = {id:"notification.notify",label:"Send notification",target_type:"notification_target",available:true,execution_level:"auto_allowed"};
const plan = {id:"plan",title:"Review overnight notification",summary:"Check the facility briefing",domain:"notification",severity:"warning",status:"proposed",generatedAt:stamp,actionIntent:"Send a notice",executionMode:"recommendation_only"};
const proposal = {id:"pending",action_id:"notification.notify",target_label:"Fixture team",status:"pending_approval",reason:"Fixture approval evidence",requested_by:"Oyi",created_at:stamp};
const failed = {...proposal,id:"failed",status:"verification_failed",decided_at:stamp,executed_at:stamp,verification:{state:"failed",summary:"Fixture verification did not pass"}};
const execution = {executionId:"execution",status:"failed",action:"notification.notify",origin:"automation",requestedAt:stamp,startedAt:stamp,duration:1400,initiator:{name:"Fixture operator"},triggerReason:"Fixture trigger"};
const rule = {id:"rule",name:"Fixture rule",surface:"facility",enabled:false,trigger:{type:"schedule",schedule_type:"daily",local_time:"07:30",timezone:"Africa/Lagos"},actions:[{action_type:"registered_action",action_id:action.id}],last_run_status:"failed",last_run_at:stamp};
const routes = {
  "/me/context":{id:actor,user:{id:actor,role:"estate_admin",estate_id:estate},estate_id:estate,estate:estateRecord},
  "/facility/overview":{estate:estateRecord},
  "/facility/automation/approvals":{approvals:[proposal,failed]},
  "/facility/automation/policy":{policy:[{actionId:action.id,executionLevel:"auto_allowed"}]},
  "/facility/automation/capabilities":{domains:[{domain:"notification",label:"Notifications",actions:[action]}],triggers:[{type:"event",event_type:"device.offline",label:"Device offline",domain:"device",fields:[{key:"duration",type:"number",label:"Duration"}]}]},
  "/oyi/runtime/evaluate":{automationPlans:[plan]},
  "/oyi/runtime/executions/history":{executions:[execution]},
  "/oyi/runtime/executions/stats/summary":{statistics:{total:1,successRate:0,approvalRequired:1,failedExecutions:1,automationActions:1}},
  "/scenes/automations":{available:true,automations:[rule,{...rule,id:"not-facility",name:"Not a Facility rule",surface:"consumer"}]},
  "/scenes/automations/rule/runs":{runs:[{id:"run",source:"scheduled",status:"failed",scheduled_for:stamp,started_at:stamp,completed_at:stamp,counts:{total:1,completed:0,failed:1}}]},
};
const writes=[];
async function contrast(locator) {
  const ratio=await locator.evaluate(e=>{
    const rgb=s=>s.match(/\d+(?:\.\d+)?/g).map(Number);
    const light=s=>rgb(s).slice(0,3).map(c=>c/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((t,x,i)=>t+x*[.2126,.7152,.0722][i],0);
    let parent=e,bg;
    while(parent){const sample=getComputedStyle(parent).backgroundColor; const parts=rgb(sample); if(parts.length===3||parts[3]===1){bg=sample;break;}parent=parent.parentElement;}
    const a=light(getComputedStyle(e).color),b=light(bg);
    return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  });
  assert.ok(ratio>=4.5,`Expected readable contrast; got ${ratio.toFixed(2)}`);
}
try {
  for (const [theme,width] of [["light",1440],["light",1080],["dark",390],["light",390]]) {
    const context=await browser.newContext({colorScheme:theme,viewport:{width,height:850}});
    await context.addCookies([{name:"oyi_facility_token",value:jwt,url:app}]);
    await context.addInitScript(({token,theme})=>{
      localStorage.setItem("oyi_facility_token",token);
      localStorage.setItem("oyi-facility-appearance",theme);
    },{token:jwt,theme});
    await context.route("**/*",async route=>{
      const r=route.request(),u=new URL(r.url());
      if(u.origin===app)return route.continue();
      if(u.origin!==api)return route.abort();
      if(r.method()==="OPTIONS")return route.fulfill({status:204,headers});
      if(r.method()!=="GET" && !(r.method()==="POST"&&u.pathname==="/oyi/runtime/evaluate")) {writes.push(u.pathname);return route.fulfill({status:405,headers});}
      return route.fulfill({json:routes[u.pathname]||{},headers});
    });
    const page=await context.newPage();
    page.setDefaultTimeout(9000);
    await page.goto(`${app}/automation`);
    const workspace=page.locator(".fcp-workspace-content");
    const drawer=page.locator('[data-drawer-appearance="workspace"]');
    async function verifyCards(root=workspace) {
      const headings=root.getByRole("heading",{level:2});
      await headings.first().waitFor();
      for (const heading of await headings.all()) await contrast(heading);
      const cards=await root.locator("[data-automation-card]").filter({visible:true}).all();
      assert.ok(cards.length,"Expected at least one visible themed card");
      for (const card of cards) {
        assert.equal(await card.evaluate(e=>{
          const style=getComputedStyle(e);
          const hex=style.getPropertyValue("--card").trim().slice(1);
          const bytes=hex.length===3?[...hex].map(v=>parseInt(v+v,16)):hex.match(/../g).map(v=>parseInt(v,16));
          return style.backgroundColor===`rgb(${bytes.join(", ")})`;
        }),true,"Automation panel must use the current workspace card color");
      }
    }
    async function tab(name) {
      if (width<1024) await page.getByRole("button",{name:"Open menu",exact:true}).click();
      const group=page.getByRole("group",{name:"Automation sections"}).filter({visible:true});
      await group.getByRole("button",{name,exact:true}).click();
      await verifyCards();
    }
    async function inspect(row) {
      await workspace.getByRole("button",{name:/^View details:/}).filter({hasText:row}).first().click();
      await drawer.waitFor();
      await contrast(drawer.getByRole("heading",{level:2}));
      await contrast(drawer.locator("dt").first());
      assert.equal(await drawer.evaluate(e=>e.scrollWidth>e.clientWidth+2),false);
      await drawer.getByRole("button",{name:"Close drawer"}).click();
    }
    await workspace.getByRole("heading",{name:"Oyi Core execution activity"}).waitFor();
    await verifyCards();
    await workspace.getByText("Automation Governance",{exact:true}).click();
    await workspace.getByRole("link",{name:/Manage governance/}).waitFor();
    await verifyCards();
    await tab("Active Automations");
    const visibleRule=workspace.getByRole("row").filter({hasText:"Fixture rule"});
    await contrast(visibleRule.getByRole("cell").first());
    await visibleRule.getByRole("button",{name:"More actions"}).click();
    await contrast(visibleRule.getByRole("button",{name:"Duplicate",exact:true}));
    await visibleRule.getByRole("button",{name:"Duplicate",exact:true}).click();
    await drawer.getByRole("heading",{name:"Duplicate Automation"}).waitFor();
    await drawer.getByRole("button",{name:"Close drawer"}).click();
    await visibleRule.getByRole("button",{name:"Edit automation"}).click();
    await drawer.getByRole("heading",{name:"Edit Automation"}).waitFor();
    await drawer.getByRole("button",{name:"Close drawer"}).click();
    assert.equal(await workspace.getByText("Not a Facility rule",{exact:true}).count(),0);
    await tab("Recommendations"); await inspect("Review overnight notification");
    await tab("Approvals"); await inspect("Send notification");
    await tab("Activity & Runs"); await inspect("notification notify");
    await workspace.getByRole("combobox",{name:"Automation run history"}).selectOption("rule");
    await workspace.getByText("0/1 completed",{exact:true}).waitFor();
    await tab("Failures"); await inspect("notification notify");
    await tab("History"); await inspect(/Nov|18/);
    await tab("Overview");
    await workspace.getByRole("button",{name:"Create Automation",exact:true}).click();
    const input = drawer.getByRole("textbox",{name:"Automation name"});
    await input.fill("Fixture draft");
    await contrast(input);
    await drawer.getByRole("button",{name:"Notifications",exact:true}).click();
    const next = drawer.getByRole("button",{name:"Next",exact:true});
    await next.click();
    await drawer.getByRole("button",{name:/^once$/i}).click();
    await drawer.getByLabel("Date and time").waitFor();
    await drawer.getByRole("button",{name:/^event$/i}).click();
    await drawer.getByLabel("Trigger event").selectOption("device.offline");
    await next.click();
    await drawer.getByRole("button",{name:"Add condition"}).click();
    await drawer.getByRole("combobox").first().selectOption("field_threshold");
    await drawer.getByRole("spinbutton").waitFor();
    await drawer.getByRole("button",{name:"Remove",exact:true}).click();
    await next.click();
    await drawer.getByRole("combobox").selectOption(action.id);
    await drawer.getByRole("button",{name:/^estate$/i}).click();
    await drawer.getByRole("textbox",{name:"Title",exact:true}).fill("Local test only");
    await drawer.getByRole("textbox",{name:"Message",exact:true}).fill("Do not send this draft");
    await next.click(); await next.click();
    await drawer.getByText("Execution mode",{exact:true}).waitFor();
    await verifyCards(drawer);
    assert.equal(await drawer.evaluate(e=>e.scrollWidth>e.clientWidth+2),false);
    await drawer.getByRole("button",{name:"Close drawer"}).click();
    assert.equal(await workspace.evaluate(e=>e.scrollWidth>e.clientWidth+2),false);
    await context.close();
    console.log(`Automation browser passed: ${theme}, ${width}px`);
  }
  assert.deepEqual(writes,[]);
} finally {await browser.close();}
