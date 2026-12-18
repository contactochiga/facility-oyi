"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { Camera, ChevronRight, DoorOpen, Leaf, LockKeyhole, ShieldAlert } from "lucide-react";
import FacilityContextualOyiButton from "@/components/shell/FacilityContextualOyiButton";
import Button from "@/components/ui/Button";
import cameraService from "@/services/cameraService";
import { facilityService } from "@/services/facilityService";
import { hasPermission } from "@/lib/oyiFoundation";
import { notificationService } from "@/services/notificationService";
import { visitorService } from "@/services/visitorService";
import { useContextStore } from "@/store/useContextStore";
import { useSessionStore } from "@/store/useSessionStore";

type Reading = number | string | null;
type SecuritySummary = { alerts: Reading; incidents: Reading; cameras: Reading };
const empty: SecuritySummary = { alerts: null, incidents: null, cameras: null };
const closed = new Set(["closed", "resolved", "completed", "cancelled", "verified"]);
const securityWords = /security|intrusion|unauthori[sz]ed|tailgat|perimeter|panic|camera|surveillance|access|gate|door|badge|credential|lockdown/i;
function Metric({ label, value }: { label: string; value: Reading }) {
  return <div className="min-w-0 px-4 py-3"><dt className="text-sm text-[var(--muted)]">{label}</dt><dd className="mt-1 text-lg font-semibold text-[var(--ink)]">{value ?? "Unavailable"}</dd></div>;
}

function Entry({ href, label, detail, icon }: { href: string; label: string; detail: string; icon: React.ReactNode }) {
  return <Link href={href} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-[var(--sel)]">
    <span className="shrink-0 text-[var(--fcp-accent)]">{icon}</span>
    <span className="min-w-0 flex-1"><strong className="block font-medium text-[var(--ink)]">{label}</strong><small className="block text-sm text-[var(--muted)]">{detail}</small></span>
    <ChevronRight aria-hidden="true" size={17} className="text-[var(--muted)]" />
  </Link>;
}

export default function SecurityAccessPage() {
  const { user, token } = useSessionStore();
  const { context, switching, error } = useContextStore();
  const estateId = token && user?.id && !switching && !error && context?.surface === "facility" &&
    context.actor_id === user.id && context.estate_id && context.estate_id === user.estate_id ? context.estate_id : null;
  const canAccess = hasPermission(user, "visitors.manage") || hasPermission(user, "estates.read");
  const canCamera = hasPermission(user, "cameras.view");
  const canEnvironment = hasPermission(user, "devices.read");
  const canIncidents = hasPermission(user, "support.read");
  const canAlerts = hasPermission(user, "notifications.read");
  const canLockdown = hasPermission(user, "visitors.manage");
  const [summary, setSummary] = useState<SecuritySummary | null>(null);
  const [showLockdown, setShowLockdown] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; message: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const requestInFlight = useRef(false);

  useEffect(() => {
    if (!estateId) return;
    let alive = true;
    let generation = 0;
    let timer: number | undefined;
    async function load() {
      const revision = ++generation;
      const [alerts, incidents, cameras] = await Promise.allSettled([
        canAlerts ? notificationService.unread(true) : Promise.resolve(null),
        canIncidents ? facilityService.platformIncidents() : Promise.resolve(null),
        canCamera && estateId ? cameraService.listByEstate(estateId) : Promise.resolve(null),
      ]);
      if (!alive || revision !== generation) return;
      const cameraRows = cameras.status === "fulfilled" ? cameras.value?.items : undefined;
      const incidentRows = incidents.status === "fulfilled" ? (incidents.value?.estate_id === estateId && !incidents.value.sources?.incidents?.reason ? incidents.value.items : undefined) : undefined;
      setSummary({
        alerts: alerts.status === "fulfilled" && alerts.value ? alerts.value.filter(item => (!item.estate_id || item.estate_id === estateId) && securityWords.test(`${item.title} ${item.message} ${item.type || ""}`)).length : null,
        incidents: Array.isArray(incidentRows) ? incidentRows.filter(item => securityWords.test(`${item.title ?? ""} ${item.source ?? ""} ${item.incident_type ?? ""} ${item.description ?? ""}`) && !closed.has(String(item.status || "").toLowerCase())).length : null,
        cameras: cameraRows ? `${cameraRows.filter(camera => camera.runtimeState === "online").length}/${cameraRows.length}` : null,
      });
    }
    void load();
    const onRealtime = (event: Event) => {
      if (!/camera|security|incident|notification|access|device|edge/.test(String((event as CustomEvent)?.detail?.event || ""))) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 250);
    };
    window.addEventListener("facility:realtime-event", onRealtime);
    return () => { alive = false; window.clearTimeout(timer); window.removeEventListener("facility:realtime-event", onRealtime); };
  }, [estateId, canAlerts, canIncidents, canCamera]);

  useEffect(() => {
    if (showLockdown && estateId && canLockdown && !dialog.current?.open) dialog.current?.showModal();
  }, [showLockdown, estateId, canLockdown]);

  async function lockdown() {
    const session = useSessionStore.getState();
    const current = useContextStore.getState();
    if (!estateId || !canLockdown || !showLockdown || requestInFlight.current || !session.token || session.token !== token ||
        current.switching || current.error || current.context?.surface !== "facility" || current.context.actor_id !== session.user?.id ||
        current.context.estate_id !== estateId || session.user?.estate_id !== estateId || !hasPermission(session.user, "visitors.manage")) return;
    requestInFlight.current = true;
    setPending(true); setNotice(null);
    try {
      const result = await visitorService.lockdown("emergency");
      setNotice(result.error ? { error: true, message: result.error } : { error: false, message: "Emergency lockdown requested. Verify the outcome through your security team." });
    } catch {
      setNotice({ error: true, message: "The request could not be confirmed. Check with security before retrying." });
    } finally {
      requestInFlight.current = false;
      setPending(false);
      setShowLockdown(false);
    }
  }

  return <div className="mx-auto max-w-4xl space-y-5 pb-8">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-xl font-semibold tracking-tight text-[var(--ink)] sm:text-2xl">Security &amp; Access</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">Visitors, gates, cameras and environmental monitoring.</p></div>
      {estateId && (canCamera || canAccess || canAlerts || canIncidents || canEnvironment) && <Suspense fallback={null}><FacilityContextualOyiButton compact /></Suspense>}
    </header>
    {!estateId ? <p role="status" className="text-sm text-[var(--muted)]">Waiting for verified Facility context.</p> : <>
      {(canAlerts || canIncidents || canCamera) && <section aria-label="Security snapshot" aria-busy={!summary}>
        {!summary ? <p role="status" className="text-sm text-[var(--muted)]">Checking available security records…</p> : <dl className="grid gap-1 rounded-xl border border-[var(--line)] bg-[var(--card)] sm:grid-flow-col sm:auto-cols-fr">
          {canAlerts && <Metric label="Unread security alerts" value={summary.alerts} />}
          {canIncidents && <Metric label="Open security incidents" value={summary.incidents} />}
          {canCamera && <Metric label="Cameras online" value={summary.cameras} />}
        </dl>}
      </section>}
      {(canAccess || canCamera || canEnvironment || canIncidents) && <nav aria-label="Security & Access workspaces" className="divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--card)]">
        {canAccess && <Entry href="/traffic" label="Visitors & gates" detail="Manage passes, review access logs and check gate status." icon={<DoorOpen size={19} />} />}
        {canCamera && <Entry href="/cameras" label="Cameras" detail="Open camera feeds and review recorded activity." icon={<Camera size={19} />} />}
        {canIncidents && <Entry href="/alerts" label="Incidents & alerts" detail="Review the existing Facility incident and alert workspace." icon={<ShieldAlert size={19} />} />}
        {canEnvironment && <Entry href="/environment" label="Environment" detail="Check environmental sensors and conditions." icon={<Leaf size={19} />} />}
      </nav>}
      {canLockdown && <button type="button" onClick={() => setShowLockdown(true)} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--line)] px-3 font-medium text-[var(--ink)] hover:bg-[var(--sel)]"><LockKeyhole size={16} /> Emergency lockdown</button>}
      {notice && <p role={notice.error ? "alert" : "status"} className="text-sm text-[var(--ink)]">{notice.message}</p>}
      {showLockdown && canLockdown && <dialog ref={dialog} aria-modal="true" aria-labelledby="lockdown-title" onCancel={event => { event.preventDefault(); if (!pending) setShowLockdown(false); }} className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--line)] bg-[var(--card)] p-5 text-[var(--ink)] shadow-xl backdrop:bg-black/60">
        <h2 id="lockdown-title" className="text-lg font-semibold">Confirm emergency lockdown</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">This requests emergency visitor-access lockdown and notifies estate operators. Use only during an active security response.</p>
        <div className="mt-5 flex justify-end gap-2"><button type="button" autoFocus disabled={pending} onClick={() => setShowLockdown(false)} className="min-h-10 rounded-lg px-3 text-sm font-medium hover:bg-[var(--sel)]">Cancel</button><Button variant="danger" disabled={pending} onClick={() => void lockdown()}>{pending ? "Requesting…" : "Confirm lockdown"}</Button></div>
      </dialog>}
    </>}
  </div>;
}
