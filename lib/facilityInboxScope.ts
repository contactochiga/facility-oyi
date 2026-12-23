import type { ThreadLite } from "@/services/messagesService";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function homeConversation(threads: ThreadLite[], estateId: string | undefined, homeId: string, residentId: string | null | undefined) {
  if (!estateId || !residentId || ![estateId, homeId, residentId].every(id => uuid.test(id))) return null;
  const matches = threads.filter(t => t.kind === "direct" && t.estate_id === estateId &&
    t.home_id === homeId && t.peer?.id === residentId && uuid.test(t.id) && t.context?.kind !== "maintenance" && (t.category!=="security" || t.shared_facility_thread===true));
  return matches.length === 1 ? matches[0] : null;
}
export function homeConversationLink(thread: ThreadLite) {
  return "/messages?" + new URLSearchParams({
    thread: thread.id, estate: thread.estate_id || "", home: thread.home_id || "", resident: thread.peer?.id || "",
  }).toString();
}

export type InboxShortcut = { thread: string; estate: string; home: string; resident?: string; request?: string };
export function parseFacilityInboxRoute(value: string): {shortcut: InboxShortcut | null; residentFocus: string | null} {
  const none = {shortcut:null,residentFocus:null};
  const query = new URLSearchParams(value);
  if (["thread","estate","home","resident","request"].some(key => query.getAll(key).length > 1)) return none;
  const thread=query.get("thread"), estate=query.get("estate"), home=query.get("home"), resident=query.get("resident"), request=query.get("request");
  if (["thread","estate","home","request"].some(key=>query.has(key))) {
    if (!thread || !estate || !home || ![thread,estate,home].every(id=>uuid.test(id)) ||
        (resident !== null && !uuid.test(resident)) || (request !== null && (!uuid.test(request) || resident !== null))) return none;
    return {shortcut:{thread,estate,home,resident:resident ?? undefined,request:request ?? undefined},residentFocus:null};
  }
  return {shortcut:null,residentFocus:resident && uuid.test(resident) ? resident.toLowerCase() : null};
}

export function verifiedMaintenanceInboxContext(thread: Pick<ThreadLite, "kind" | "context">) {
  const value: unknown = thread.context;
  if (thread.kind !== "maintenance" || !value || typeof value !== "object" || Array.isArray(value)) return null;
  const context = value as Record<string, unknown>;
  if (context.kind !== "maintenance" || typeof context.request_id !== "string" || !uuid.test(context.request_id) ||
      (context.contact_state !== "active" && context.contact_state !== "history_only")) return null;
  const display = typeof context.title === "string" ? context.title
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, "")
    .replace(/\s+/g," ").trim().slice(0,160) : "";
  return { label: display || "Maintenance request", historyOnly: context.contact_state === "history_only" };
}

export function isMaintenanceInboxThread(thread: Pick<ThreadLite, "kind" | "context" | "peer">) {
  return Boolean(verifiedMaintenanceInboxContext(thread)) || /maintenance/.test(String(thread.peer?.role || "").toLowerCase());
}

export function maintenanceConversationLink(receipt: unknown, expected: {requestId:string;estateId:string;homeId:string}): string | null {
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) return null;
  const {thread_id,estate_id,home_id,request_id} = receipt as Record<string,unknown>;
  if (![thread_id,estate_id,home_id,request_id].every(v=>typeof v === "string" && uuid.test(v)) ||
      estate_id!==expected.estateId || home_id!==expected.homeId || request_id!==expected.requestId || typeof thread_id!=="string") return null;
  return "/messages?" + new URLSearchParams({thread:thread_id,estate:expected.estateId,home:expected.homeId,request:expected.requestId});
}

export function exactFacilityInboxThread(inbox: ThreadLite[], target: InboxShortcut) {
  if (target.resident) {
    const candidate=homeConversation(inbox,target.estate,target.home,target.resident);
    return candidate?.id===target.thread ? candidate : null;
  }
  const matches=inbox.filter(row=>row.id===target.thread && row.estate_id===target.estate && row.home_id===target.home &&
    (target.request ? row.kind==="maintenance" && verifiedMaintenanceInboxContext(row) && row.context?.request_id===target.request : row.kind==="direct" && row.context?.kind!=="maintenance"));
  return matches.length===1 ? matches[0] : null;
}

export function facilityMaintenanceContactPermissions(value: unknown) {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const projection=value as Record<string,unknown>;
  if (typeof projection.can_accept!=="boolean" || typeof projection.can_message!=="boolean" || typeof projection.can_call!=="boolean" || (projection.can_call && (!projection.can_message || projection.can_accept))) return null;
  return {canAccept:projection.can_accept,canMessage:projection.can_message,canCall:projection.can_call};
}

export function isSecurityInboxThread(thread: Pick<ThreadLite,"kind"|"category"|"peer">) {
  return thread.kind==="direct" && (thread.category==="security" || /security/.test(String(thread.peer?.role||"").toLowerCase()));
}
