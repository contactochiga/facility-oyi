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
assert.match(page, /\{threads.length\} conversations/);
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

// Unavailable threads must not present a working handset. Buildings only
// navigates to the exact DM; dialing remains an explicit in-thread action.
assert.match(page, /standardVoice\.button \|\| <button type="button" disabled title="Voice calling is not available in this conversation right now"/);
const buildings = await readFile(new URL("../components/buildings/FacilityStructureWorkspace.tsx", import.meta.url), "utf8");
const shortcut = buildings.match(/function HomeVoiceShortcut[\s\S]+?(?=\nfunction HomeSummary)/)?.[0] || "";
assert.match(shortcut, /NEXT_PUBLIC_OYI_STANDARD_THREAD_VOICE !== "true"/);
assert.match(shortcut, /<Link prefetch=\{false\} href=\{homeConversationLink\(thread\)\} title="Open resident call controls"/);
assert.doesNotMatch(shortcut, /\bonClick\b|\bstart\s*\(/);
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
