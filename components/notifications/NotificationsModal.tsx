"use client";

import { standardMissedVoiceRoute } from "@/lib/facilityStandardVoice";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, RefreshCw, X } from "lucide-react";
import { notificationService, type AlertItem } from "@/services/notificationService";
import { useContextStore } from "@/store/useContextStore";
import { useSessionStore } from "@/store/useSessionStore";
import { hasPermission } from "@/lib/oyiFoundation";
import { openWorkflowDrawer } from "@/components/modules/WorkflowDetailDrawer";
import { openInfrastructureDrawer } from "@/components/modules/InfrastructureDetailDrawer";
import "./notifications-tray.css";

export function verifiedNotificationScope() {
  const { token, user } = useSessionStore.getState();
  const { context, error, switching } = useContextStore.getState();
  if (!token || !user?.id || !hasPermission(user, "notifications.read") || switching || error ||
      !context?.estate_id || context.estate_id !== user.estate_id || context.actor_id !== user.id || context.surface !== "facility") return null;
  return { key: JSON.stringify([token, user.id, context.estate_id]), estateId: context.estate_id };
}

const pageByTarget: Record<string, string> = {
  visitor: "/visitors", maintenance: "/maintenance", incident: "/alerts", prediction: "/facility-intelligence?module=predictions",
  device: "/hardware-devices", camera: "/cameras", wallet: "/wallets", service: "/services", community: "/community",
  message: "/messages", handover: "/facility-intelligence?module=handover",
};

function timeValue(iso?: string) { return iso ? Date.parse(iso) : NaN; }
function readTime(iso: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}


// Format explicit timestamps for display only; other alert text and payloads stay intact.
function readableAlertMessage(message: string) {
  return message.replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})\b/gi, (stamp) =>
    Number.isFinite(timeValue(stamp)) ? readTime(stamp) : stamp
  );
}

export default function NotificationsModal({ open, onClose, onChanged, scopeKey, id }: {
  open: boolean; onClose: () => void; onChanged?: () => void; scopeKey: string | null; id: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const active = useRef(false);
  const pending = useRef(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<AlertItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  function scopeFor(item?: AlertItem) {
    const scope = verifiedNotificationScope();
    if (!scope || scope.key !== scopeKey) return null;
    if (item?.estate_id && item.estate_id !== scope.estateId) return null;
    return scope;
  }
  async function load() {
    if (!scopeFor()) return;
    const seq = ++request.current;
    const current = () => active.current && request.current === seq && Boolean(scopeFor());
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const rows = await notificationService.unread(true);
      if (current()) setItems(rows.filter(row => Boolean(scopeFor(row))).sort((a, b) => (timeValue(b.created_at) || 0) - (timeValue(a.created_at) || 0)));
    } catch {
      if (current()) setError("Could not load notifications. Try again.");
    } finally {
      if (current()) setLoading(false);
    }
  }
  useEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    active.current = true;
    element.showModal();
    close.current?.focus();
    void load();
    return () => {
      active.current = false;
      request.current++;
      if (element.open) element.close();
    };
    // scope changes remount the tray; open is the lifecycle boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function markRead(item: AlertItem) {
    if (pending.current || !scopeFor(item)) return false;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const ok = await notificationService.markRead(item.id);
      if (!active.current || !scopeFor(item)) return false;
      if (!ok) { setError("Could not mark the notification as read. Try again."); return false; }
      setItems(prev => prev.filter(row => row.id !== item.id));
      onChanged?.();
      return true;
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }

  async function openNotification(item: AlertItem) {
    if (pending.current) return;
    const scope = scopeFor(item);
    if (!scope) { setInfo("This update belongs to a different facility or its scope could not be verified."); return; }
    const target = item.routing?.target;
    if (!target || item.routing?.destination === "none") { setInfo("The original activity is no longer available. You can mark the update as read separately."); return; }
    if (target.target_type === "workflow" && target.target_id) { openWorkflowDrawer(target.target_id); onClose(); return; }
    if (target.target_type === "infrastructure" && target.infrastructure_source) { openInfrastructureDrawer(target.infrastructure_source); onClose(); return; }
    const dm=target.target_type==="message" ? standardMissedVoiceRoute({
      estateId:scope.estateId,targetId:target.target_id,notificationKey:item.notification_key,incomingHome:item.home_id,payload:item.payload,
    }) : null;
    const encoded=dm ? new URLSearchParams(dm).toString() : null;
    const href = encoded ? "/messages?"+encoded : Object.hasOwn(pageByTarget, target.target_type) ? pageByTarget[target.target_type] : undefined;
    if (!href) { setInfo("The related item is unavailable. You can mark the update as read separately."); return; }
    if (!await markRead(item) || !active.current || !scopeFor(item)) return;
    onClose();
    if(encoded)window.dispatchEvent(new CustomEvent("facility:open-standard-voice-thread",{detail:encoded}));
    router.push(href);
  }

  if (!open) return null;
  return <dialog ref={dialog} id={id} className="fnt-tray" aria-labelledby={id + "-title"}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) {
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      } }}>
    <div className="fnt-header"><div><h2 id={id + "-title"}>Notifications</h2><p>Unread facility updates</p></div><div>
      <button type="button" aria-label="Refresh notifications" disabled={loading || busy || !scopeKey} onClick={() => void load()}><RefreshCw size={17}/></button>
      <button ref={close} type="button" aria-label="Close notifications" onClick={onClose}><X size={19}/></button>
    </div></div>
    {error && <p className="fnt-error" role="alert">{error}</p>}
    {info && <p className="fnt-info" role="status">{info}</p>}
    <div className="fnt-list" aria-busy={loading}>
      {!scopeKey ? <p className="fnt-empty">Verify your facility to view notifications.</p> :
        loading && !items.length ? <p className="fnt-empty" role="status">Loading notifications…</p> :
        !items.length ? !error && <p className="fnt-empty"><Bell size={22}/>No unread notifications.</p> :
        <ol>{items.map(item => {
          const validTime = item.created_at && Number.isFinite(timeValue(item.created_at));
          const itemScope = scopeFor(item);
          const mismatched = !itemScope;
          const target = item.routing?.target;
          const missed = itemScope && target?.target_type === "message" && standardMissedVoiceRoute({
            estateId:itemScope.estateId,targetId:target.target_id,notificationKey:item.notification_key,incomingHome:item.home_id,payload:item.payload,
          });
          return <li key={item.id}><span className="fnt-dot" aria-hidden="true"/><div className="fnt-row-body">
            <h3>{item.title || "Notification"}</h3>
            {item.message && <p>{readableAlertMessage(item.message)}</p>}
            {validTime && <time dateTime={item.created_at}>{readTime(item.created_at!)}</time>}
            {item.status && <span className="fnt-status">{item.status}</span>}
            {mismatched && <p>Unavailable in the current facility.</p>}
          </div><div className="fnt-row-actions">
            {item.routing?.target && item.routing.destination !== "none" && <button type="button" disabled={busy || loading || mismatched} onClick={() => void openNotification(item)}>{missed ? "Open conversation to call back" : "Open"}</button>}
            <button type="button" disabled={busy || loading || mismatched} onClick={() => void markRead(item)}>Mark read</button>
          </div></li>;
        })}</ol>}
    </div>
  </dialog>;
}
