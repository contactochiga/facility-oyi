import type { VisitorItem } from "@/services/visitorService";

/** Keep the historical visit state distinct from the credential expiry clock. */
export type VisitorLifecycle = "pending" | "approved" | "entered" | "exited" | "denied" | "expired" | "unknown";
export type VisitorTransition = "approved" | "denied" | "entered" | "exited";

export function credentialUsable(visitor: VisitorItem, now = Date.now()) {
  const expiry = visitor.expires_at ? Date.parse(visitor.expires_at) : Number.NaN;
  return Number.isFinite(expiry) && expiry > now;
}

export function visitorLifecycle(visitor: VisitorItem, now = Date.now()): VisitorLifecycle {
  const raw = String(visitor.status).trim().toLowerCase();
  if (["entered", "exited", "denied", "expired"].includes(raw)) return raw as VisitorLifecycle;
  if (["active", "pending", "approved"].includes(raw)) {
    const expiry = visitor.expires_at ? Date.parse(visitor.expires_at) : Number.NaN;
    if (Number.isFinite(expiry) && expiry <= now) return "expired";
    return raw === "approved" ? "approved" : "pending";
  }
  return "unknown";
}

export function hasExactVisitorScope(visitor: VisitorItem | undefined | null, estateId: string, visitorId?: string) {
  return Boolean(visitor && visitor.id && visitor.estate_id === estateId &&
    (!visitorId || visitor.id === visitorId) && visitor.home_id);
}

/** The server remains authoritative. The browser only suppresses impossible or unsafe actions. */
export function allowedTransitions(visitor: VisitorItem, verified: boolean, now = Date.now()): VisitorTransition[] {
  if (!visitor.home_id) return [];
  switch (visitorLifecycle(visitor, now)) {
    case "pending": return credentialUsable(visitor, now) ? ["approved", "denied"] : ["denied"];
    case "approved": return credentialUsable(visitor, now) && verified ? ["entered", "denied"] : ["denied"];
    case "entered": return ["exited"];
    default: return [];
  }
}

export function visitorHomeLabel(visitor: VisitorItem, homeLabels: Map<string, string>) {
  if (!visitor.home_id) return "No home recorded";
  if (visitor.home?.id === visitor.home_id) {
    const name = String(visitor.home.name || [visitor.home.block, visitor.home.unit].filter(Boolean).join(" / ")).trim();
    if (name) return name;
  }
  return homeLabels.get(visitor.home_id) || "Home label unavailable";
}
