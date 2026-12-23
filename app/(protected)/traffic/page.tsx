"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronRight, DoorOpen, ShieldCheck } from "lucide-react";
import AccessVisitorsView from "@/components/access/AccessVisitorsView";
import FacilitySectionSlot from "@/components/shell/FacilitySectionSlot";
import OisStatusBadge from "@/components/ois/OisStatusBadge";
import { hasPermission } from "@/lib/oyiFoundation";
import { useSessionStore } from "@/store/useSessionStore";
import { useContextStore } from "@/store/useContextStore";
import { visitorService, type VisitorItem } from "@/services/visitorService";
import { visitorHomeLabel, visitorLifecycle } from "@/lib/visitorLifecycle";
import { facilityService, type InfrastructureDevice, type InfrastructureOperations } from "@/services/facilityService";

type Tab = "dashboard" | "visitors" | "access-points" | "gate-control" | "access-logs";
const tabs: Array<{ key: Tab; label: string }> = [
  { key: "dashboard", label: "Access overview" }, { key: "visitors", label: "Visitors" },
  { key: "access-points", label: "Access Points" }, { key: "gate-control", label: "Gate Control" }, { key: "access-logs", label: "Access Logs" },
];
const statuses = (value: unknown) => String(value ?? "").toLowerCase().trim();
const dateValue = (value?: string | null) => value ? Date.parse(value) || 0 : 0;
const when = (value?: string | null) => dateValue(value) ? new Date(value!).toLocaleString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Not recorded";

function isAccessDevice(device: InfrastructureDevice) {
  return [device.type, device.category, device.device_type, device.device_family, ...(device.capabilities || [])].some(value =>
    /(?:^|[ ._-])(?:gate|access|lock|barrier|door|reader|credential)(?:$|[ ._-])/.test(statuses(value)));
}

function isGateController(device: InfrastructureDevice) {
  return [device.type, device.category, device.device_type, device.device_family].some(value =>
    /(?:^|[ ._-])(?:gate|barrier)(?:$|[ ._-])/.test(statuses(value)));
}

function deviceState(device: InfrastructureDevice) {
  const state = statuses(device.status);
  if (["offline", "disconnected", "provider_disconnected", "error", "degraded", "pending_assignment"].includes(state)) return state.replaceAll("_", " ");
  if (device.online === false) return "offline";
  if (device.online === true || state === "online") return "online";
  return "unverified";
}

function statusTone(state: string) {
  if (["denied", "expired", "offline", "disconnected", "provider disconnected", "error"].includes(state)) return "critical";
  if (["approved", "entered", "online"].includes(state)) return "verified";
  if (["exited", "completed"].includes(state)) return "completed";
  return "pending";
}

function Panel({ title, caption, children }: { title: string; caption: string; children: React.ReactNode }) {
  return <section className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
    <h2 className="font-semibold text-[var(--ink)]">{title}</h2>
    <p className="mt-1 text-sm text-[var(--muted)]">{caption}</p>{children}
  </section>;
}

function VisitorRows({ rows, homeLabels, onReview, empty }: { rows: VisitorItem[]; homeLabels: Map<string, string>; onReview: (visitor: VisitorItem) => void; empty: string }) {
  return rows.length ? <ul className="mt-2 divide-y divide-[var(--line)]">{rows.map(visitor => {
    const state = visitorLifecycle(visitor);
    return <li key={visitor.id}><button type="button" className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-[var(--sel)]" onClick={() => onReview(visitor)}>
      <span className="min-w-0 flex-1"><strong className="block truncate font-medium text-[var(--ink)]">{visitor.visitor_name}</strong>
      <small className="block truncate text-[var(--muted)]">{visitorHomeLabel(visitor, homeLabels)} · Created {when(visitor.created_at)}</small></span>
      <OisStatusBadge status={statusTone(state)} label={state}/><ChevronRight size={15} aria-hidden="true" />
    </button></li>;
  })}</ul> : <p className="py-4 text-sm text-[var(--muted)]">{empty}</p>;
}

function DeviceRows({ rows, empty }: { rows: InfrastructureDevice[]; empty: string }) {
  return rows.length ? <ul className="mt-2 divide-y divide-[var(--line)]">{rows.map(device => {
    const state = deviceState(device);
    return <li key={device.id} className="flex min-h-12 items-center gap-3 py-2">
      <DoorOpen size={17} className="shrink-0 text-[var(--fcp-accent)]" aria-hidden="true" />
      <span className="min-w-0 flex-1"><strong className="block truncate font-medium text-[var(--ink)]">{device.name}</strong>
      <small className="block truncate text-[var(--muted)]">{device.room?.name || device.home?.name || "No location recorded"} · Last seen {when(device.last_seen_at)}</small></span>
      <OisStatusBadge status={statusTone(state)} label={state}/></li>;
  })}</ul> : <p className="py-4 text-sm text-[var(--muted)]">{empty}</p>;
}

export default function TrafficPage() {
  return <Suspense fallback={<p role="status">Loading Visitors &amp; gates…</p>}><TrafficWorkspace /></Suspense>;
}

function TrafficWorkspace() {
  const query = useSearchParams();
  const rawView = query.get("view");
  const tab = tabs.find(item => item.key === rawView)?.key ?? "dashboard";
  const { user, token } = useSessionStore();
  const { context, switching, error: scopeError } = useContextStore();
  const estateId = token && user?.id && !switching && !scopeError && context?.surface === "facility" &&
    context.actor_id === user.id && context.estate_id === user.estate_id ? context.estate_id : null;
  const canManage = hasPermission(user, "visitors.manage");
  const scopeKey = estateId && user?.id ? `${estateId}:${user.id}` : null;
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const canDevices = hasPermission(user, "devices.read");
  const [today, setToday] = useState<VisitorItem[] | null>(null);
  const [visitors, setVisitors] = useState<VisitorItem[] | null>(null);
  const [infra, setInfra] = useState<InfrastructureOperations | null>(null);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [focusVisitorId, setFocusVisitorId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!estateId || !scopeKey) return;
    const key = ++request.current;
    setLoading(true);
    const scoped = (rows: VisitorItem[]) => rows.every(row => row.estate_id === estateId) ? rows : null;
    const [day, all, assets] = await Promise.allSettled([
      canManage ? visitorService.listToday(true) : Promise.resolve(null),
      canManage ? visitorService.list({ today: false }, true) : Promise.resolve(null),
      canDevices ? facilityService.infrastructureOperations() : Promise.resolve(null),
    ]);
    if (key !== request.current) return;
    setToday(day.status === "fulfilled" && day.value ? scoped(day.value) : null);
    setVisitors(all.status === "fulfilled" && all.value ? scoped(all.value) : null);
    setInfra(assets.status === "fulfilled" && assets.value?.estate?.id === estateId ? assets.value : null);
    setLoadedScope(scopeKey);
    setLoading(false);
  }, [estateId, scopeKey, canManage, canDevices]);

  useEffect(() => {
    void load();
    let timeout: number | undefined;
    const listener = (event: Event) => {
      if (!/visitor|gate|access|device|edge/.test(String((event as CustomEvent)?.detail?.event || ""))) return;
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => void load(), 250);
    };
    window.addEventListener("facility:realtime-event", listener);
    return () => { ++request.current; window.clearTimeout(timeout); window.removeEventListener("facility:realtime-event", listener); };
  }, [load]);

  function activateTab(next: Tab) {
    setFocusVisitorId(null); setVerifyOpen(false);
    if (next !== tab) window.history.pushState({}, "", next === "dashboard" ? "/traffic" : `/traffic?view=${next}`);
  }
  function openVisitor(visitor: VisitorItem) { activateTab("visitors"); setFocusVisitorId(visitor.id); }
  const scopedInfra = canDevices && loadedScope === scopeKey && infra?.estate?.id === estateId ? infra : null;
  const scopedToday = canManage && loadedScope === scopeKey && today?.every(row => row.estate_id === estateId) ? today : null;
  const scopedVisitors = canManage && loadedScope === scopeKey && visitors?.every(row => row.estate_id === estateId) ? visitors : null;
  const homeLabels = useMemo(() => new Map((scopedInfra?.homes || []).filter(home => home.name || home.block || home.unit).map(home => [String(home.id), String(home.name || [home.block, home.unit].filter(Boolean).join(" / "))])), [scopedInfra]);
  const accessPoints = scopedInfra?.sources.devices?.available === true && Array.isArray(scopedInfra.registry) ? scopedInfra.registry.filter(isAccessDevice) : null;
  const recent = (scopedVisitors || []).slice().sort((a, b) => dateValue(b.created_at) - dateValue(a.created_at));
  const active = scopedVisitors?.filter(item => visitorLifecycle(item) === "entered").length ?? null;
  const pending = scopedVisitors?.filter(item => visitorLifecycle(item) === "pending").length ?? null;
  const visitorEmpty = loading ? "Checking visitor records…" : !canManage ? "Your role cannot view visitor records." : "Visitor records are unavailable.";
  const deviceEmpty = loading ? "Checking the Assets registry…" : !canDevices ? "Your role cannot view the Assets registry." : "The Assets registry is unavailable.";

  return <div className="mx-auto max-w-5xl space-y-4 pb-2">
    <header><h1 className="text-xl font-semibold text-[var(--ink)]">Visitors &amp; gates</h1><p className="mt-1 text-sm text-[var(--muted)]">Review resident passes, visitor history and registered access hardware.</p></header>
    <FacilitySectionSlot><nav aria-label="Visitors & gates sections" className="flex gap-3 overflow-x-auto border-b border-[var(--line)] py-1">{tabs.filter(item => item.key !== "visitors" && item.key !== "access-logs" || canManage).map(item =>
      <button key={item.key} type="button" aria-pressed={tab === item.key} onClick={() => activateTab(item.key)} className="shrink-0 rounded-lg px-3 py-2 text-sm text-[var(--ink)] aria-pressed:bg-[var(--sel)]">{item.label}</button>)}</nav></FacilitySectionSlot>
    {!estateId ? <p role="status">Waiting for verified Facility context.</p> : <>
      {tab === "dashboard" && <>
        <dl className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--line)] bg-[var(--card)] p-3 sm:grid-cols-4">
          {([["Passes created today", scopedToday?.length], ["Recorded inside", active], ["Awaiting approval", pending], ["Access points", accessPoints?.length]] as const).map(([label, value]) =>
            <div key={label} className="min-w-0 px-1 py-1"><dt className="text-xs text-[var(--muted)]">{label}</dt><dd className="mt-1 text-base font-semibold text-[var(--ink)]">{value ?? (loading ? "Checking…" : "Unavailable")}</dd></div>)}
        </dl>
        {canManage && <div className="flex flex-wrap gap-2"><button type="button" className="rounded-lg border border-[var(--line)] px-3 py-2 font-medium hover:bg-[var(--sel)]" onClick={() => { activateTab("visitors"); setVerifyOpen(true); }}>Verify visitor</button></div>}
        <Panel title="Live Access Overview" caption="Recent visitor passes. A pass or approval is not a gate event.">
          <VisitorRows rows={recent.slice(0, 6)} homeLabels={homeLabels} onReview={openVisitor} empty={scopedVisitors ? "No visitor passes recorded." : visitorEmpty} />
        </Panel>
        <Panel title="Gate status" caption="Connectivity reported by registered gate hardware.">
          <DeviceRows rows={(accessPoints || []).filter(isGateController).slice(0, 5)} empty={accessPoints ? "No gate controllers registered." : deviceEmpty}/>
        </Panel>
      </>}
      {tab === "visitors" && (canManage ? <AccessVisitorsView key={scopeKey} estateId={estateId} homeLabels={homeLabels} verifyOpen={verifyOpen} onVerifyOpenChange={setVerifyOpen} focusVisitorId={focusVisitorId} onChanged={() => void load()} /> : <p role="status">{visitorEmpty}</p>)}
      {tab === "access-points" && <Panel title="Access Points" caption="Doors, readers, and other access hardware listed in Assets.">
        <DeviceRows rows={accessPoints || []} empty={accessPoints ? "No access points configured." : deviceEmpty} />
      </Panel>}
      {tab === "gate-control" && <Panel title="Gate Control" caption="Read-only. This workspace does not send remote gate commands.">
        <DeviceRows rows={(accessPoints || []).filter(isGateController)} empty={accessPoints ? "No gate controllers registered." : deviceEmpty} />
      </Panel>}
      {tab === "access-logs" && <Panel title="Access Logs" caption="Up to 40 recent visitor records and their last recorded status. Not a hardware swipe or gate event log.">
        <VisitorRows rows={recent.slice(0, 40)} homeLabels={homeLabels} onReview={openVisitor} empty={scopedVisitors ? "No access activity recorded." : visitorEmpty} />
      </Panel>}
    </>}
  </div>;
}
