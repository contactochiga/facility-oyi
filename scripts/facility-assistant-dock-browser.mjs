// Isolated browser fixture. No requests leave this test except to the local Next server.
import assert from "node:assert/strict";
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||"playwright-core");
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BINARY});
const app=process.env.FACILITY_FIXTURE_ORIGIN||"http://localhost:3504",api="http://127.0.0.1:4497";
const id=i=>`1463e353-67f6-4156-a648-${String(i).padStart(12,"0")}`;
const [estate,actor,home,thread,device]=[1,2,3,4,5].map(id);
const permissions=["estates.read","homes.read","devices.read","devices.control","services.read","support.read","cameras.view","visitors.manage","wallets.read","community.read","notifications.read"];
const user={full_name:"Fixture Operator",id:actor,role:"estate_admin",estate_id:estate,permissions,exp:2000000000};
const token=`fixture.${Buffer.from(JSON.stringify(user)).toString("base64url")}.fixture`;
const site={id:estate,name:"Facility fixture"};
const cabin={id:home,estate_id:estate,name:"Fixture home"};
const conversation={id:thread,title:"Fixture reply",surface:"facility",estate_id:estate,home_id:null};
const approvalOnly = process.env.FACILITY_FIXTURE_SCOPE === "approval";
const routes=approvalOnly ? ["/hardware-devices"] : ["/alerts","/automation","/cameras","/community","/digital-twin","/environment","/estate-structure","/facility-administration","/hardware-devices","/maintenance","/messages","/security-access","/services","/traffic","/wallets","/water",`/homes/${home}/rooms`,`/homes/${home}/users`];

async function walk(width){
  const ctx=await browser.newContext({viewport:{width,height:820},colorScheme:width===390?"dark":"light"});
  const requests=[], mismatch={on:false};
  await ctx.addCookies([{name:"oyi_facility_token",value:token,url:app}]);
  await ctx.addInitScript(t=>localStorage.setItem("oyi_facility_token",t),token);
  await ctx.route("**/*",route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===app)return route.continue();
    if(url.origin!==api)return route.abort();
    const headers={"access-control-allow-origin":app,"access-control-allow-credentials":"true","access-control-allow-headers":"*","access-control-allow-methods":"GET, POST, OPTIONS"};
    const path=url.pathname;
    if(request.method()==="OPTIONS")return route.fulfill({status:204,headers});
    let json={};
    if(path==="/me/context/resolved")json={context:{actor_id:actor,surface:"facility",estate_id:mismatch.on?id(99):estate,home_id:null,role:user.role,permissions,estate:site}};
    else if(path==="/me/context")json={ok:true,user,estate:site};
    else if(path==="/facility/overview")json={estate_id:estate,estate:site};
    else if(path==="/facility/estates")json={estates:[site]};
    else if(path==="/facility/estate-structure")json={estate:site,buildings:[],homes:[cabin],summary:{},sources:{memberships:"available"}};
    else if(path.endsWith("/rooms"))json={rooms:[],home:cabin};
    else if(path.endsWith("/users"))json={users:[],invites:[],home_id:home};
    else if(path.endsWith("/weather"))json={available:false,code:"provider_unavailable",message:"Fixture weather unavailable."};
    else if(path==="/messages/inbox")json={threads:[]};
    else if(path==="/oyi/threads")json={ok:true,threads:[]};
    else if(request.method()==="POST" && path==="/oyi/runtime/conversation"){
      const body=request.postDataJSON();
      requests.push(body);
      assert.equal(body.estate_id,estate);
      if (body.context.route === "/home") {
        if (body.message === "Fixture proposal only") {
          const ids = { workflow_id:id(11), action_id:id(12) };
          assert.equal(body.thread_id,null);
          assert.equal(body.conversation_context?.facility_decision,undefined);
          json={ok:true,response:{thread_id:thread,message:"Fixture pending decision.",approvalRequired:true,requiresConfirmation:true,
            display_mode:"detail",execution:{status:"pending_confirmation",...ids},
            confirmations:[{label:"Fixture only",capability_key:"facility.automations.event_rule.pause.confirmed",...ids}],
            suggested_actions:[{label:"Confirm",action_type:"approval",...ids},{label:"Cancel",action_type:"cancel",...ids}],
          }};
        } else {
          assert.equal(body.thread_id,thread);
          assert.equal(body.message,"cancel");
          assert.deepEqual(body.conversation_context?.facility_decision,{workflow_id:id(11),action_id:id(12),decision:"cancel"});
          json={ok:true,response:{thread_id:thread,message:"Fixture cancellation recorded."}};
        }
      } else {
        assert.equal(body.context.route,"/hardware-devices");
        assert.equal(body.module,"hardware-devices");
        assert.equal(body.operational_object.canonical_id,device);
        assert.equal(body.context.filters?.token,undefined);
        assert.equal(body.context.filters?.tab,"registry");
        json={ok:true,response:{thread_id:thread,message:"Verified fixture response."}};
      }
    }else if(request.method()!=="GET")return route.fulfill({status:405,headers,json:{ok:false}});
    return route.fulfill({json,headers});
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(14000);
  const errors=[];
  page.on("pageerror", e=>errors.push(e.message));
  const dock=page.getByRole("region",{name:"Oyi contextual conversation"});
  const input=dock.getByRole("textbox",{name:"Ask Oyi",exact:true});
  try {
    for(const path of routes){
      await page.goto(app+path,{waitUntil:"domcontentloaded"});
      try { await dock.waitFor(); } catch(e) { throw new Error(`Dock missing at ${path} (${width}px): ${e}; runtime: ${errors.slice(-3).join("; ")}`); }
      assert.equal(await dock.count(),1,path);
      const box=await input.boundingBox();
      assert.ok(box&&box.x>=0&&box.x+box.width<=width+2,path);
      assert.equal(await page.getByRole("dialog",{name:"Oyi",exact:true}).count(),0,path);
      if(path==="/messages") assert.equal(await page.locator(".fcp-shared-oyi-dock textarea").count(),1);
    }
    await page.goto(app+`/hardware-devices?tab=registry&deviceId=${device}&token=not-shared`);
    await page.locator('.fcp-shared-oyi-dock textarea:enabled').waitFor();
    await input.fill("What is the status of this device?");
    await dock.getByRole("button",{name:"Send message",exact:true}).click();
    await dock.getByText("Verified fixture response.",{exact:true}).waitFor();
    assert.equal(requests.length,1);
    await dock.getByRole("button",{name:"Minimize Oyi conversation"}).click();
    assert.equal(await dock.getByText("Verified fixture response.",{exact:true}).count(),0);
    await dock.getByRole("button",{name:"Expand Oyi conversation"}).click();
    await dock.getByText("Verified fixture response.",{exact:true}).waitFor();
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent("facility:open-infrastructure",{detail:{source:"devices"}})));
    const askAbout=page.getByRole("button",{name:"Ask Oyi about Device health",exact:true});
    await askAbout.click();
    await askAbout.waitFor({state:"hidden"});
    await page.waitForFunction(() => document.querySelector('.fcp-shared-oyi-dock textarea')?.value.includes("Device health"));
    assert.equal(requests.length,1,"Opening an inspection prompt never sends it");
    await page.goto(app+"/home");
    const landing=page.getByRole("region",{name:"Facility Home"});
    const homeInput=page.getByRole("textbox",{name:"Message Oyi",exact:true});
    await landing.getByRole("heading",{name:/^Good (morning|afternoon|evening), Fixture$/}).waitFor();
    await landing.getByText("What would you like to do?",{exact:true}).waitFor();
    assert.equal(await homeInput.getAttribute("placeholder"),"Write a message");
    assert.equal(await dock.count(),0);
    const starter=landing.getByRole("button",{name:"Show current maintenance requests",exact:true});
    const welcomeBox=await landing.boundingBox(), starterBox=await starter.boundingBox(), composerBox=await homeInput.boundingBox();
    assert.ok(welcomeBox&&starterBox&&composerBox&&welcomeBox.x>=0&&welcomeBox.x+welcomeBox.width<=width&&starterBox.height>=44&&welcomeBox.y+welcomeBox.height<composerBox.y);
    assert.equal(await page.getByRole("button",{name:"Send message",exact:true}).isVisible(),false);
    await starter.click();
    assert.equal(await homeInput.inputValue(),"Show current maintenance requests");
    assert.equal(await page.getByRole("button",{name:"Send message",exact:true}).isEnabled(),true);
    assert.equal(requests.length,1,"Home starter prepares a draft only");
    await homeInput.fill("Fixture proposal only");
    await page.getByRole("button",{name:"Send message",exact:true}).click();
    const draftCancel=page.getByRole("button",{name:"Draft cancellation",exact:true});
    await draftCancel.waitFor();
    assert.equal(await page.getByRole("button",{name:"Confirm",exact:true}).count(),0);
    await draftCancel.click();
    assert.equal(await homeInput.inputValue(),"cancel");
    assert.equal(requests.length,2,"Tapping the pending decision must not send or execute it");
    await page.getByRole("button",{name:"Send message",exact:true}).click();
    await page.getByText("Fixture cancellation recorded.",{exact:true}).waitFor();
    assert.equal(requests.length,3);
    assert.equal(await draftCancel.count(),0,"A completed turn leaves old approval cards non-interactive");
    if (approvalOnly) { console.log(`Verified exact approval-card binding at ${width}px.`); return; }
    await page.goto(app+"/first-run");
    await page.getByRole("button",{name:"Skip for now"}).waitFor();
    assert.equal(await dock.count(),0);
    mismatch.on=true;
    await page.goto(app+"/community");
    await page.getByRole("heading",{name:"Community",exact:true,level:1}).waitFor();
    assert.equal(await dock.count(),0,"Wrong estate must not get a dock");
    console.log(`Covered ${routes.length} Facility workspaces at ${width}px; one contextual send, collapse and scope denial verified.`);
  }finally{await ctx.close();}
}
try { if (approvalOnly) { await walk(1440); await walk(390); } else { await Promise.all([walk(1440),walk(390)]); } } finally { await browser.close(); }
