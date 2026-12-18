"use client";
import { useEffect, useState } from "react";
import { useSessionStore } from "@/store/useSessionStore";
import { messagesService, type ThreadLite } from "./messagesService";

export const FACILITY_INBOX_CHANGED = "facility:inbox-changed";
const empty: ThreadLite[] = [];

export function useFacilityMessageInbox(allowed: boolean) {
  const token = useSessionStore(s => s.token);
  const actor = useSessionStore(s => s.user?.id);
  const estate = useSessionStore(s => s.user?.estate_id);
  const [value, setValue] = useState<{ token: string; estate: string; rows: ThreadLite[] } | null>(null);
  useEffect(() => {
    setValue(null);
    if (!allowed || !actor || !token || !estate) return;
    let active = true;
    let version = 0;
    function refresh() {
      const stamp = ++version;
      void messagesService.listInbox().then(rows => {
        const current = useSessionStore.getState();
        if (!active || version !== stamp || current.token !== token || current.user?.id !== actor || current.user?.estate_id !== estate) return;
        // Legacy global rows may appear until the backend metadata rollout; they
        // can retain their header count but can never bind to a Buildings row.
        setValue({ token: token!, estate: estate!, rows: rows.filter(t => !t.estate_id || t.estate_id === estate) });
      }).catch(() => { /* Keep the last successful snapshot for this scope. */ });
    }
    const events = ["facility:dm-message", FACILITY_INBOX_CHANGED, "facility:realtime-connected", "focus"];
    for (const event of events) window.addEventListener(event, refresh);
    refresh();
    const timer = window.setInterval(refresh, 20_000);
    return () => {
      active = false;
      clearInterval(timer);
      for (const event of events) window.removeEventListener(event, refresh);
    };
  }, [allowed, actor, token, estate]);
  return allowed && value?.token === token && value?.estate === estate ? value?.rows || empty : empty;
}
