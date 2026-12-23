#!/usr/bin/env node
// OYI Facility -- Final Messages + Buildings/Home Registry consolidation
// pass. Static regression proof that Messages is built entirely from the
// real, already-shipped dm_threads/dm_messages system -- no fabricated
// conversations, no fake calling, no duplicate announcements backend.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const page = await readFile(new URL("../app/(protected)/messages/page.tsx", import.meta.url), "utf8");
const service = await readFile(new URL("../services/messagesService.ts", import.meta.url), "utf8");
const realtime = await readFile(new URL("../services/facilityRealtime.ts", import.meta.url), "utf8");

// Header per the exact required copy.
assert.match(page, /title="Messages" subtitle="Communication across your facility\."/);
assert.match(page, />New Message</);
assert.match(page, />Announcements</);

// KPI strip -- every value must trace to a real source, not a literal.
assert.match(page, /totalUnread/);
assert.match(page, /threads\.reduce\(\(sum, t\) => sum \+ facilityMessageUnread\(t\)\.total/);
assert.match(page, /\{allGroups.length\} conversations/);
assert.match(page, /\{totalUnread\} unread/);
assert.match(page, /canModerate && reportsAvailable && reports.length > 0/);
assert.doesNotMatch(page, /FacilityMetricCard/);
assert.match(page, /<FacilitySectionSlot><nav[^>]*aria-label="Message filters"/);
assert.match(page, /aria-label="Search conversations"/);
assert.match(page, /aria-label="Back to conversations"/);
assert.match(page, /activeThreadRef\.current === threadId && threadVersion\.current === version/);
assert.match(page, /if \(!stillActive\(\)\) return;/);
assert.match(page, /canWrite \? messagesService\.listResidents\(\)\.catch/);
const styles = await readFile(new URL("../app/(protected)/messages/inbox.css", import.meta.url), "utf8");
assert.match(styles, /--fm-ink:var\(--ink/);
assert.match(styles, /var\(--oyi-viewport-height/);
assert.match(styles, /\[data-detail=true\]>.fm-inbox-pane/);
assert.doesNotMatch(page, /value=\{?["']?\d+["']?\}?\s*label=/i);

// Real data sources only -- inbox, residents, moderation reports,
// canonical estate structure (for home context), real maintenance, real
// community/announcements. No mock arrays.
for (const call of ["useFacilityMessageInbox", "messagesService.listResidents", "messagesService.listMessages", "messagesService.sendMessage", "messagesService.markRead", "messagesService.setArchived", "facilityService.estateStructure", "maintenanceService.list", "communityService.listByEstate"]) {
  assert.match(page, new RegExp(call.replace(".", "\\.")));
}
assert.doesNotMatch(page, /John Doe|Jane Smith|Estate Manager|Water Utility|Security Desk|Maintenance Team/);

// No group/team channel creation was fabricated -- only real 1:1 direct
// threads, via the one real thread-creation contract.
assert.match(page, /messagesService\.openDirect/);
assert.doesNotMatch(page, /kind:\s*"group"|createGroupThread|createChannel/);

// Telephony: audited and found to have no callable route at all (not
// just missing credentials) -- the control stays visible but is
// permanently disabled with an honest reason, never wired to a fake
// success path.
assert.match(page, /<Phone /);
assert.match(page, /disabled title="Voice calling isn't available yet/);
assert.doesNotMatch(page, /communicationRuntime|TwilioVoiceAdapter|\/calls["'`]|placeCall\(/);

// Conversation assignment has no backing field on dm_threads and must
// not be simulated as a synthetic system-event line in the timeline --
// the timeline only ever renders real dm_messages rows.
assert.doesNotMatch(page, /system_event|syntheticEvent|fakeSystemMessage/i);

// Three-dot menu only exposes actions with a real, wired capability
// behind them (archive -- new self-service endpoint; report -- existing
// moderation endpoint; view home -- real navigation).
assert.match(page, /toggleArchive/);
assert.match(page, /setReportTarget/);

// Announcements route through the real Community capability -- no
// second announcements backend, no invented group messaging.
assert.match(page, /communityService\.createPost/);
assert.match(page, /category: "announcement"/);
assert.doesNotMatch(page, /\/messages\/announcements|announcementsService\.(create|post)/);

// Realtime reuses the existing dm:new Socket.IO event (already emitted
// server-side) instead of a manual Refresh button or a duplicate
// polling loop.
assert.match(page, /facility:dm-message/);
assert.doesNotMatch(page, /setInterval\(.*load|>Refresh</);
assert.match(realtime, /socket\.on\("dm:new"/);
assert.match(realtime, /facility:dm-message/);

// Attachments use the real S3-backed upload contract, not a fake/local
// object URL pretending to be sent.
assert.match(page, /messagesService\.uploadMedia/);
assert.match(page, /messagesService\.sendMedia/);
assert.match(service, /\/messages\/media\/upload/);

// Archive is a real, newly-wired self-service endpoint on the existing
// (previously unused) is_archived column -- not a client-only toggle.
assert.match(service, /\/messages\/thread\/\$\{encodeURIComponent\(threadId\)\}\/archive/);

console.log("Facility Messages workspace smoke passed.");

const avatarSource = await readFile(new URL("../lib/messageAvatar.ts", import.meta.url), "utf8");
for (const field of ["avatar_url", "profile_image_url"]) assert.match(service, new RegExp(field));
for (const expression of [/peer=\{thread\.peer\}/, /peer=\{activeThread\.peer\}/, /peer=\{person\}/, /isDirectPeer \? <Avatar/]) assert.match(page, expression);
assert.match(page, /message\.sender_id === peer\?\.id/);
assert.match(page, /referrerPolicy="no-referrer"/);
assert.match(page, /setFailed\(current => current\.includes/);
assert.match(avatarSource, /parsed\.protocol === "https:" && !parsed\.username && !parsed\.password/);

const compiled = ts.transpileModule(avatarSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exported = {};
runInNewContext(compiled, { exports: exported, URL });
const urls = peer => [...exported.messageAvatarUrls(peer)];
assert.deepEqual(urls({ avatar_url: "https://cdn.example.invalid/avatar.png", profile_image_url: "/images/fallback.png" }), ["https://cdn.example.invalid/avatar.png", "/images/fallback.png"]);
assert.deepEqual(urls({ avatar_url: "http://cdn.example.invalid/private.png", profile_image_url: "/images/fallback.png" }), ["/images/fallback.png"]);
assert.deepEqual(urls({ avatar_url: "https://cdn.example.invalid/avatar.png", profile_image_url: "https://cdn.example.invalid/avatar.png" }), ["https://cdn.example.invalid/avatar.png"]);
assert.deepEqual(urls(null), []);
for (const invalid of ["javascript:alert(0)", "data:image/svg+xml,bad", "//remote.example.invalid/avatar.png", "https://user:pass@remote.example.invalid/avatar.png", "http://remote.example.invalid/avatar.png", "https:remote.example.invalid", "/\\remote.example.invalid/avatar.png"]) {
  assert.deepEqual(urls({ avatar_url: invalid }), []);
}
console.log("Facility Message avatars accept real safe URLs and preserve the missing/invalid fallback.");

const scopeSource = await readFile(new URL("../lib/facilityInboxScope.ts", import.meta.url), "utf8");
const scopeExports = {};
runInNewContext(ts.transpileModule(scopeSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  { exports: scopeExports, URLSearchParams });
const {homeConversation, homeConversationLink, parseFacilityInboxRoute} = scopeExports;
const id = suffix => "1463e353-67f6-4156-a648-" + String(suffix).padStart(12,"0");
const row = {id:id(1),estate_id:id(2),home_id:id(3),kind:"direct",peer:{id:id(4)}};
assert.equal(homeConversation([row],row.estate_id,row.home_id,row.peer.id),row);
assert.equal(homeConversation([row],row.estate_id,id(5),row.peer.id),null,"another home with the same resident must not match");
assert.equal(homeConversation([row,{...row,id:id(6)}],row.estate_id,row.home_id,row.peer.id),null,"ambiguous threads must not match");
const search = new URL(homeConversationLink(row),"https://facility.invalid").search;
assert.equal(parseFacilityInboxRoute(search).shortcut?.resident,row.peer.id);
assert.equal(parseFacilityInboxRoute(search+"&resident="+id(5)).shortcut,null);
assert.equal(parseFacilityInboxRoute(search.replace(row.peer.id,"malformed")).shortcut,null);
assert.equal(parseFacilityInboxRoute("?thread="+row.id+"&resident="+row.peer.id).residentFocus,null,"partial exact route must not fall back to a wider resident search");
assert.equal(parseFacilityInboxRoute("?resident="+row.peer.id).residentFocus,row.peer.id);
assert.match(page,/groupPersonInbox\(focusedThreads, user\?\.estate_id, category\)/);
assert.match(page,/groupPersonInbox\(focusedThreads, user\?\.estate_id, item.key\).length/);
console.log("Exact Buildings conversation routing and Maintenance lane counters use only the scoped shared inbox.");

const {verifiedMaintenanceInboxContext,isMaintenanceInboxThread} = scopeExports;
const job = {...row,kind:"maintenance",context:{kind:"maintenance",request_id:id(9),title:` Kitchen fan ${id(9)} `,contact_state:"history_only"}};
assert.equal(verifiedMaintenanceInboxContext(job)?.label,"Kitchen fan");
assert.equal(verifiedMaintenanceInboxContext(job)?.historyOnly,true);
assert.equal(isMaintenanceInboxThread(job),true,"valid work context wins even if the peer has a resident role");
assert.equal(verifiedMaintenanceInboxContext({...job,context:{...job.context,request_id:"untrusted"}}),null);
assert.equal(verifiedMaintenanceInboxContext({...job,context:{...job.context,contact_state:"call_me"}}),null);
assert.equal(verifiedMaintenanceInboxContext({...job,kind:"group"}),null);
assert.equal(verifiedMaintenanceInboxContext({...job,context:{...job.context,title:null}})?.label,"Maintenance request");
assert.equal(verifiedMaintenanceInboxContext(row),null);
assert.equal(isMaintenanceInboxThread({...row,peer:{...row.peer,role:"maintenance_staff"}}),true,"legacy role remains display-only");
assert.match(page,/verifiedMaintenanceInboxContext\(thread\)/);
const residentAndJob = {...job,id:id(10)};
assert.equal(homeConversation([residentAndJob],row.estate_id,row.home_id,row.peer.id),null,"a maintenance case is not a general resident conversation");
assert.equal(homeConversation([residentAndJob,row],row.estate_id,row.home_id,row.peer.id),row);
assert.match(page,/useFacilityStandardVoice\(activeThread, replyReady && canRead && !securityThread && \(!isJobThread \|\| jobVoiceAllowed\), loadMessages\)/);
assert.match(page,/const threadCanWrite = replyReady && \(canWrite \|\| \(securityOnly && securityThread\) \|\| \(maintenanceOnly && Boolean\(activeMaintenanceContext\)\)\) && \(!isJobThread \|\| Boolean\(activeMaintenanceContext && !activeMaintenanceContext.historyOnly\)\)/);
const {maintenanceConversationLink,exactFacilityInboxThread,facilityMaintenanceContactPermissions}=scopeExports;
const caseReceipt={thread_id:job.id,estate_id:job.estate_id,home_id:job.home_id,request_id:job.context.request_id};
const caseExpected={requestId:job.context.request_id,estateId:job.estate_id,homeId:job.home_id};
assert.equal(maintenanceConversationLink({...caseReceipt,home_id:id(90)},caseExpected),null);
assert.equal(maintenanceConversationLink({...caseReceipt,thread_id:"https://other.invalid"},caseExpected),null);
const caseURL=new URL(maintenanceConversationLink(caseReceipt,caseExpected),"https://facility.invalid");
const caseTarget=parseFacilityInboxRoute(caseURL.search).shortcut;
assert.equal(exactFacilityInboxThread([row],caseTarget),null,"same resident DM must never substitute for case");
assert.equal(exactFacilityInboxThread([job],caseTarget),job);
assert.equal(exactFacilityInboxThread([{...job,kind:"direct"}],caseTarget),null);
assert.equal(exactFacilityInboxThread([{...job,context:{...job.context,contact_state:undefined}}],caseTarget),null);
assert.equal(exactFacilityInboxThread([{...job,context:{...job.context,request_id:id(90)}}],caseTarget),null);
assert.equal(parseFacilityInboxRoute(caseURL.search+"&resident="+row.peer.id).shortcut,null);
assert.equal(facilityMaintenanceContactPermissions(undefined),null);
assert.equal(facilityMaintenanceContactPermissions({can_accept:true,can_message:true,can_call:true}),null);
assert.equal(facilityMaintenanceContactPermissions({can_accept:false,can_message:true,can_call:false}).canMessage,true);
assert.equal(facilityMaintenanceContactPermissions({can_accept:false,can_message:true,can_call:true}).canCall,true);
assert.equal(facilityMaintenanceContactPermissions({can_accept:false,can_message:false,can_call:true}),null);
const communication=await readFile(new URL("../components/maintenance/WorkOrderCommunication.tsx",import.meta.url),"utf8");
const maintenanceApi=await readFile(new URL("../services/maintenanceService.ts",import.meta.url),"utf8");
assert.match(communication,/if \(!actorId.*operation.current/);
assert.match(communication,/router.push\(href\)/);
assert.doesNotMatch(communication,/tel:|startCall|sendMessage/);
for(const action of ["accept","thread"]) assert.match(maintenanceApi,new RegExp("/communication/"+action+"\x60\\);"));
assert.match(page,/const threadCanAttach = threadCanWrite && !isJobThread && !securityThread/);
assert.match(page,/!activeThreadId \|\| !threadCanAttach/);
console.log("Job communication is explicit, exact-scope and text-only; no call action or unverified shortcut.");

// Verify person-level projection, without altering the exact underlying scoped
// routes or merging identically named residents / other estates.
const personSource = await readFile(new URL("../lib/facilityPersonInbox.ts", import.meta.url), "utf8");
const personExports = {};
runInNewContext(ts.transpileModule(personSource, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {exports:personExports,require:specifier=>{assert.equal(specifier,"./facilityInboxScope");return scopeExports;}});
const {groupPersonInbox,combinePersonMessages} = personExports;
const peer = {...row.peer,full_name:"Same name",role:"resident"};
const direct = {...row,peer,last_message_at:"2026-12-22T09:00:00Z"};
const secondHome = {...direct,id:id(22),home_id:id(23),last_message_at:"2026-12-21T09:00:00Z"};
const security = {...direct,id:id(24),category:"security",shared_facility_thread:true,last_message_at:"2026-12-23T09:00:00Z"};
const job1 = {...job,id:id(25),peer,last_message_at:"2026-12-22T10:00:00Z"};
const job2 = {...job,id:id(26),peer,context:{...job.context,request_id:id(44)}};
const otherPerson = {...direct,id:id(27),peer:{...peer,id:id(28)}};
const otherEstate = {...direct,id:id(29),estate_id:id(30)};
const legacy = {...direct,id:id(31),estate_id:undefined};
const groupRows = [direct,secondHome,security,job1,job2,otherPerson,otherEstate,legacy,direct];
const all = groupPersonInbox(groupRows,row.estate_id,"all");
assert.equal(all.length,3,"same resident is one entry, same name and legacy remain separate, other estate excluded");
assert.equal(all[0].threads.length,5,"duplicate thread ID ignored without losing case or home");
assert.equal(all[0].latest.id,security.id);
assert.equal(groupPersonInbox(groupRows,row.estate_id,"maintenance").length,1);
assert.equal(groupPersonInbox(groupRows,row.estate_id,"maintenance")[0].threads.length,2);
assert.equal(groupPersonInbox(groupRows,row.estate_id,"security").length,1);
assert.equal(groupPersonInbox(groupRows,row.estate_id,"residents")[0].threads.length,3);
assert.equal(groupPersonInbox(groupRows,row.estate_id,"all","Kitchen fan")[0].threads.length,5,"matching a case does not hide the person's other authorized history");
const m1={id:id(40),thread_id:direct.id,created_at:"2026-12-22T10:00:00Z",body:"direct"};
const m2={id:id(41),thread_id:job1.id,created_at:"2026-12-21T10:00:00Z",body:"maintenance"};
const spoof={...m1,id:id(42),thread_id:otherEstate.id};
const combined=combinePersonMessages([{threadId:direct.id,rows:[m1,m1,spoof]},{threadId:job1.id,rows:[m2]}]);
assert.equal(combined.length,2);
assert.equal(combined[0].id,m2.id);
assert.equal(combined[1].id,m1.id);
assert.match(page,/viewThreads\.length === 1 \|\| replyConfirmed/);
assert.match(page,/source\.id===activeThreadId&&replyReady&&standardVoice.canCall/);
assert.match(page,/messagesService\.markRead\(id, last.id\)/);
assert.match(page,/messagesService\.sendMessage\(activeThreadId, body\)/);
assert.match(page,/scopeRef.current.actor === actor && scopeRef.current.estate === estate/);
assert.match(page,/viewThreadRef.current === viewIds/);
console.log("Person-level inbox groups authorized history, counts contacts per lane, and preserves exact reply/call/read scope.");
