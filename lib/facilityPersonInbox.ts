import type { MessageLite, ThreadLite } from "@/services/messagesService";
import { isMaintenanceInboxThread, isSecurityInboxThread, verifiedMaintenanceInboxContext } from "./facilityInboxScope";

export type InboxCategory = "all" | "residents" | "facility_team" | "maintenance" | "security";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function isFacilityRole(role?: string | null) {
  return /operator|staff|manager|facility|security|admin|owner/.test(String(role || "").toLowerCase());
}

export function inInboxCategory(thread: ThreadLite, category: InboxCategory) {
  if (category === "all") return true;
  if (category === "maintenance") return isMaintenanceInboxThread(thread);
  if (category === "security") return isSecurityInboxThread(thread);
  if (thread.kind === "maintenance" || (isSecurityInboxThread(thread) && !thread.shared_facility_thread)) return false;
  return category === "facility_team" ? isFacilityRole(thread.peer?.role) : !isFacilityRole(thread.peer?.role);
}

// Never group by name/email or infer a missing estate. Server-authorized
// exact threads remain separate for routing, writes, calls and read cursors.
export function personInboxKey(thread: ThreadLite, estate: string | undefined) {
  if (estate && uuid.test(estate) && thread.estate_id === estate &&
      thread.peer?.id && uuid.test(thread.peer.id) &&
      (thread.kind === "direct" || Boolean(verifiedMaintenanceInboxContext(thread)))) {
    return `person:${estate}:${thread.peer.id}`;
  }
  return `thread:${thread.id}`;
}

export type PersonInboxGroup = { key: string; threads: ThreadLite[]; latest: ThreadLite };
export function groupPersonInbox(threads: ThreadLite[], estate: string | undefined, category: InboxCategory, search = ""): PersonInboxGroup[] {
  const query = search.trim().toLowerCase();
  const ordered = [...threads].filter(t => (!t.estate_id || t.estate_id === estate) && inInboxCategory(t, category))
    .sort((a,b) => String(b.last_message_at || "").localeCompare(String(a.last_message_at || "")) || a.id.localeCompare(b.id));
  const byPerson = new Map<string, PersonInboxGroup>();
  const seen = new Set<string>();
  for (const thread of ordered) {
    if (seen.has(thread.id)) continue;
    seen.add(thread.id);
    const key = personInboxKey(thread, estate);
    const group = byPerson.get(key);
    if (group) group.threads.push(thread);
    else byPerson.set(key, { key, threads: [thread], latest: thread });
  }
  return [...byPerson.values()].filter(group => !query || group.threads.some(t =>
    [t.peer?.full_name, t.peer?.username, t.peer?.email, t.last_message?.body, verifiedMaintenanceInboxContext(t)?.label]
      .some(value => String(value || "").toLowerCase().includes(query))));
}

export function combinePersonMessages(sources: Array<{ threadId: string; rows: MessageLite[] }>): MessageLite[] {
  const byId = new Map<string, MessageLite>();
  for (const {threadId, rows} of sources) {
    for (const message of rows) {
      if (message.thread_id === threadId && !byId.has(message.id)) byId.set(message.id, message);
    }
  }
  return [...byId.values()].sort((a,b) => String(a.created_at || "").localeCompare(String(b.created_at || "")) || a.id.localeCompare(b.id));
}
