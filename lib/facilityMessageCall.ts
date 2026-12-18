export type FacilityMessageCallTarget = { threadId: string; homeId: string; residentId: string };
type ThreadCallSource = {
  id: string;
  kind: "direct" | "group";
  home_id?: string | null;
  peer?: { id: string } | null;
  call_target?: FacilityMessageCallTarget;
};

export function allowedMessageCallTarget({ enabled, actorId, thread }: { enabled: boolean; actorId?: string; thread?: ThreadCallSource | null }) {
  const target = thread?.call_target;
  if (!enabled || !actorId || !thread || thread.kind !== "direct" || !thread.home_id || !target) return null;
  if (target.threadId !== thread.id || target.homeId !== thread.home_id || !thread.peer?.id
    || target.residentId !== thread.peer.id || target.residentId === actorId) return null;
  return target;
}

export function messageCallScope(actorId: string | undefined, target: FacilityMessageCallTarget | null) {
  return target && actorId ? JSON.stringify([actorId, target.threadId, target.homeId, target.residentId]) : null;
}

export function scopedMessageCallView<T extends { scope: string }>(scope: string | null, view: T | null) {
  return scope && view?.scope === scope ? view : null;
}
