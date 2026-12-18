import type { ThreadLite } from "@/services/messagesService";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function homeConversation(threads: ThreadLite[], estateId: string | undefined, homeId: string, residentId: string | null | undefined) {
  if (!estateId || !residentId || ![estateId, homeId, residentId].every(id => uuid.test(id))) return null;
  const matches = threads.filter(t => t.kind === "direct" && t.estate_id === estateId &&
    t.home_id === homeId && t.peer?.id === residentId && uuid.test(t.id));
  return matches.length === 1 ? matches[0] : null;
}
export function homeConversationLink(thread: ThreadLite) {
  return "/messages?" + new URLSearchParams({
    thread: thread.id, estate: thread.estate_id || "", home: thread.home_id || "", resident: thread.peer?.id || "",
  }).toString();
}
