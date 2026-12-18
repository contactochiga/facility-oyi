// services/notificationService.ts
import API from "./api";

export type NotificationRouting = {
  source_type: "visitor" | "maintenance" | "incident" | "workflow" | "prediction" | "device" | "camera" | "edge" | "utility" | "provider" | "wallet" | "service" | "community" | "message" | "handover" | "system";
  source_id: string | null;
  destination: "page" | "drawer" | "queue" | "attention" | "external" | "none";
  target: { target_type: string; target_id?: string | null; infrastructure_source?: "devices" | "cameras" | "edge" | "utilities" | "providers"; open_as: string; action?: string } | null;
  actionability: string;
  attention_eligible: boolean;
  queue_eligible: boolean;
  acknowledgement_required: boolean;
};

export type AlertItem = {
  id: string;
  title: string;
  message: string;
  status?: string;
  created_at?: string;
  type?: string;
  estate_id?: string;
  home_id?: string | null;
  notification_key?: string | null;
  payload?: unknown;
  acknowledged_at?: string | null;
  assigned_at?: string | null;
  assigned_to?: string | null;
  resolved_at?: string | null;
  resolution_note?: string | null;
  routing?: NotificationRouting;
};

function unwrapList(data: any): AlertItem[] {
  // supports: {items:[...]} OR [...] OR {data:[...]} etc
  if (!data) return [];
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.items)) return data.items;
  if (Array.isArray(data.data)) return data.data;
  return [];
}

// Phase 2 commercial-hardening -- the real backend contract
// (src/services/notificationPolicyService.ts on Ochiga-backend, routes
// GET/PATCH /notifications/preferences). 10 real categories x real
// channel/mode fields; replaces the previous fake localStorage-only toggle
// UI in app/(protected)/account/page.tsx, which never persisted anywhere.
export type NotificationCategory =
  | "security" | "visitors" | "maintenance" | "services" | "wallet"
  | "proximity" | "devices" | "automation" | "community" | "intelligence";

export type NotificationPreference = {
  category: NotificationCategory;
  push_enabled: boolean;
  in_app_enabled: boolean;
  critical_only: boolean;
  digest_mode: boolean;
  cooldown_minutes: number;
  quiet_hours: { start?: string; end?: string } | null;
};

export const notificationService = {
  async unread(strict = false): Promise<AlertItem[]> {
    try {
      const res = await API.get("/notifications?unread=true");
      if (strict && (res.data?.error || ![res.data, res.data?.items, res.data?.data].some(Array.isArray))) {
        throw new Error("Notification data unavailable");
      }
      return unwrapList(res.data);
    } catch (error) {
      if (strict) throw error;
      return [];
    }
  },

  async preferences(): Promise<NotificationPreference[]> {
    const res = await API.get("/notifications/preferences");
    return unwrapList(res.data) as unknown as NotificationPreference[];
  },

  async updatePreference(category: NotificationCategory, patch: Partial<Omit<NotificationPreference, "category">>): Promise<NotificationPreference> {
    const res = await API.patch(`/notifications/preferences/${category}`, patch);
    return (res.data?.item || res.data) as NotificationPreference;
  },

  // ✅ optional: only works if your backend has it
  async markRead(id: string): Promise<boolean> {
    try {
      await API.post(`/notifications/read/${id}`);
      return true;
    } catch {
      return false;
    }
  },

  async updateLifecycle(id: string, payload: { status: "acknowledged" | "assigned" | "resolved"; assigned_to?: string; resolution_note?: string }): Promise<{ item?: AlertItem; error?: string }> {
    try {
      const res = await API.patch(`/notifications/${id}/lifecycle`, payload);
      return { item: res.data?.item || res.data?.notification || res.data };
    } catch (error: any) {
      return { error: String(error?.response?.data?.error || error?.response?.data?.message || "Unable to update alert lifecycle") };
    }
  },
};
