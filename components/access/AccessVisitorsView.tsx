"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ChevronRight, Download, KeyRound, Search, Users, X } from "lucide-react";
import OisCard from "@/components/ois/OisCard";
import OisDrawer from "@/components/ois/OisDrawer";
import OisStatusBadge from "@/components/ois/OisStatusBadge";
import Button from "@/components/ui/Button";
import { visitorService, type VisitorItem, type VisitorTimelineEvent } from "@/services/visitorService";
import { allowedTransitions, credentialUsable, hasExactVisitorScope, visitorHomeLabel, visitorLifecycle, type VisitorLifecycle, type VisitorTransition } from "@/lib/visitorLifecycle";

type Filter = "all" | Exclude<VisitorLifecycle, "unknown">;
type Verification = { id: string; estateId: string; homeId: string; expiry: string; checkedAt: number };
type VerifyResult = { valid: boolean; message: string; visitor?: VisitorItem; checkedAt?: number };

const filters: { key: Filter; label: string }[] = [
  { key: "all", label: "All" }, { key: "pending", label: "Pending" }, { key: "approved", label: "Approved" },
  { key: "entered", label: "Entered" }, { key: "exited", label: "Exited" }, { key: "denied", label: "Denied" }, { key: "expired", label: "Expired" },
];

const actionLabel: Record<VisitorTransition, string> = { approved: "Approve pass", denied: "Deny pass", entered: "Record entry", exited: "Record exit" };
const stageLabel: Record<VisitorLifecycle, string> = { pending: "Pending", approved: "Approved", entered: "Entered", exited: "Exited", denied: "Denied", expired: "Expired", unknown: "Unknown" };
const stages = [{ key: "created", title: "Pass created" }, { key: "approved", title: "Approved" }, { key: "verified", title: "Code checked" }, { key: "entered", title: "Entered" }, { key: "exited", title: "Exited" }];

function text(input: unknown, fallback = "Unavailable") { return String(input ?? "").trim() || fallback; }
function when(value?: string | null) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "Timestamp unavailable";
}
function isToday(value?: string | null) { return Boolean(value && new Date(value).toDateString() === new Date().toDateString()); }
function tone(state: VisitorLifecycle) {
  if (["approved", "entered"].includes(state)) return "verified";
  if (["denied", "expired"].includes(state)) return "critical";
  return state === "exited" ? "completed" : "pending";
}
function passVerified(visitor: VisitorItem | null, verification: Verification | null, now = Date.now()) {
  return Boolean(visitor && verification && visitor.id === verification.id && visitor.estate_id === verification.estateId &&
    visitor.home_id === verification.homeId && visitor.expires_at === verification.expiry && credentialUsable(visitor, now) &&
    now >= verification.checkedAt && now - verification.checkedAt <= 5 * 60_000);
}
function isRowFor(visitor: VisitorItem | null | undefined, expected: VisitorItem, estateId: string) {
  return Boolean(visitor?.id && visitor.id === expected.id && visitor.estate_id === estateId && visitor.home_id === expected.home_id);
}

function VisitorProgress({ visitor, timeline, now }: { visitor: VisitorItem; timeline: VisitorTimelineEvent[]; now: number }) {
  const state = visitorLifecycle(visitor, now);
  return <section aria-label="Visitor lifecycle" className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
    <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-medium text-[var(--ink)]">Visit progress</h3><OisStatusBadge status={tone(state)} label={stageLabel[state]}/></div>
    <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
      {stages.map(stage => {
        const event = timeline.find(item => item.type === stage.key);
        const recorded = Boolean(event?.at || (stage.key === "created" && visitor.created_at));
        const current = stage.key === state;
        return <li key={stage.key} className="min-w-0 rounded-lg border border-[var(--line)] p-2">
          <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--ink)]">
            {recorded || current ? <CheckCircle2 size={13} className="shrink-0 text-[var(--fcp-link)]" aria-hidden="true"/> : <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full border border-[var(--line)]"/>}
            {stage.title}
          </span>
          <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{recorded ? when(event?.at || visitor.created_at) : current ? "Recorded state · time unavailable" : "Not recorded"}</p>
        </li>;
      })}
    </ol>
    {state === "expired" || state === "denied" ? <p className="text-xs text-[var(--muted)]">Pass cannot be used for entry.</p> : null}
    <p className="text-xs text-[var(--muted)]">Recorded status does not represent a physical gate movement.</p>
  </section>;
}

export default function AccessVisitorsView({ estateId, homeLabels, verifyOpen, onVerifyOpenChange, focusVisitorId, onChanged }: {
  estateId: string; homeLabels: Map<string, string>; verifyOpen: boolean; onVerifyOpenChange: (open: boolean) => void; focusVisitorId?: string | null; onChanged?: () => void;
}) {
  const [items, setItems] = useState<VisitorItem[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [todayOnly, setTodayOnly] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [selected, setSelected] = useState<VisitorItem | null>(null);
  const [timeline, setTimeline] = useState<VisitorTimelineEvent[]>([]);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [recordLoading, setRecordLoading] = useState(false);
  const [changing, setChanging] = useState(false);
  const [exporting, setExporting] = useState(false);
  const listRevision = useRef(0);
  const detailRevision = useRef(0);
  const verifyRevision = useRef(0);
  const actionInFlight = useRef(false);
  const verificationInFlight = useRef(false);
  const selectedRef = useRef<VisitorItem | null>(null);
  const focusHandled = useRef<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    const revision = ++listRevision.current;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const rows = await visitorService.list({ today: todayOnly }, true);
      if (rows.some(row => !row.id || row.estate_id !== estateId)) throw new Error("Visitor scope mismatch");
      if (listRevision.current === revision) setItems(rows);
    } catch {
      if (listRevision.current === revision) { setItems([]); setError("Visitor records are unavailable. Try again."); }
    } finally { if (listRevision.current === revision) { setLoading(false); setNow(Date.now()); } }
  }, [todayOnly, estateId]);

  const refreshVisitor = useCallback(async (visitor: VisitorItem, quiet = false) => {
    const revision = ++detailRevision.current;
    if (!quiet) setRecordLoading(true);
    setRecordError(null);
    const result = await visitorService.timeline(visitor.id);
    if (detailRevision.current !== revision || selectedRef.current?.id !== visitor.id) return;
    if (result.error || result.ok !== true || !("timeline" in result) || !Array.isArray(result.timeline) ||
      !("visitor" in result) || !isRowFor(result.visitor, visitor, estateId) || !result.visitor) {
      setRecordError("Verified visitor history is unavailable. No action may be taken until it is refreshed.");
      setVerification(null);
      setTimeline([]);
    } else {
      selectedRef.current = result.visitor;
      setSelected(result.visitor);
      setTimeline(result.timeline.filter(item => typeof item?.type === "string" && typeof item.note === "string" && typeof item.at === "string"));
    }
    setRecordLoading(false);
  }, [estateId]);

  const openVisitor = useCallback((visitor: VisitorItem, verifiedAt?: number) => {
    if (!visitor.id || visitor.estate_id !== estateId || actionInFlight.current) return;
    selectedRef.current = visitor;
    setSelected(visitor); setTimeline([]); setRecordError(null);
    setVerification(verifiedAt && visitor.home_id && visitor.expires_at ? { id: visitor.id, estateId, homeId: visitor.home_id, expiry: visitor.expires_at, checkedAt: verifiedAt } : null);
    void refreshVisitor(visitor);
  }, [estateId, refreshVisitor]);

  useEffect(() => {
    void load();
    let timeout: number | undefined;
    const refresh = () => {
      if (document.visibilityState === "hidden" || actionInFlight.current) return;
      void load(true);
      if (selectedRef.current) void refreshVisitor(selectedRef.current, true);
      setNow(Date.now());
    };
    const listener = (event: Event) => {
      if (!/visitor|access|gate|notification|audit/.test(String((event as CustomEvent)?.detail?.event || ""))) return;
      window.clearTimeout(timeout); timeout = window.setTimeout(refresh, 250);
    };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("facility:realtime-event", listener);
    window.addEventListener("focus", refresh);
    return () => { ++listRevision.current; window.clearTimeout(timeout); window.clearInterval(timer); window.removeEventListener("focus", refresh); window.removeEventListener("facility:realtime-event", listener); };
  }, [load, refreshVisitor]);

  useEffect(() => () => { ++detailRevision.current; ++verifyRevision.current; selectedRef.current = null; }, []);

  useEffect(() => {
    if (!focusVisitorId) { focusHandled.current = null; return; }
    if (focusHandled.current === focusVisitorId) return;
    const visitor = items.find(item => item.id === focusVisitorId);
    if (visitor) { focusHandled.current = focusVisitorId; openVisitor(visitor); }
  }, [focusVisitorId, items, openVisitor]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter(visitor => {
      if (filter !== "all" && visitorLifecycle(visitor, now) !== filter) return false;
      if (!needle) return true;
      return [visitor.visitor_name, visitor.visitor_phone, visitor.purpose, visitorHomeLabel(visitor, homeLabels)].some(value => text(value, "").toLowerCase().includes(needle));
    });
  }, [filter, homeLabels, items, query, now]);

  const counts = items.reduce((result, visitor) => {
    const state = visitorLifecycle(visitor, now);
    result[state]++;
    return result;
  }, { pending: 0, approved: 0, entered: 0, exited: 0, denied: 0, expired: 0, unknown: 0 });
  const visitorsToday = items.filter(item => isToday(item.created_at)).length;

  async function verify() {
    if (!verifyCode.trim() || verificationInFlight.current || actionInFlight.current) return;
    const revision = ++verifyRevision.current;
    verificationInFlight.current = true;
    setVerifying(true); setVerifyResult(null);
    try {
      const result = await visitorService.verify(verifyCode.trim());
      if (verifyRevision.current !== revision) return;
      if (result.error) setVerifyResult({ valid: false, message: result.error });
      else {
        const candidate = "visitor" in result ? result.visitor : undefined;
        const valid = "valid" in result && result.valid === true && hasExactVisitorScope(candidate, estateId) &&
          candidate !== undefined && credentialUsable(candidate) && ["pending", "approved"].includes(visitorLifecycle(candidate));
        if (valid && candidate) setVerifyResult({ valid: true, visitor: candidate, checkedAt: Date.now(), message: "Pass verified. This does not record entry or open a gate." });
        else setVerifyResult({ valid: false, message: "Access code is invalid, expired, denied, already used, or outside your verified facility." });
      }
    } finally {
      if (verifyRevision.current === revision) { verificationInFlight.current = false; setVerifying(false); }
    }
  }

  async function setVisitorStatus(next: VisitorTransition) {
    const visitor = selectedRef.current;
    if (!visitor || actionInFlight.current || recordLoading || recordError || !hasExactVisitorScope(visitor, estateId) ||
      !allowedTransitions(visitor, passVerified(visitor, verification)).includes(next)) return;
    actionInFlight.current = true; ++detailRevision.current; setChanging(true); setRecordError(null);
    try {
      const result = await visitorService.updateStatus(visitor.id, next);
      if (selectedRef.current?.id !== visitor.id) return;
      const updated = "visitor" in result ? result.visitor : undefined;
      if (result.error || result.ok !== true || !isRowFor(updated, visitor, estateId) || !updated || updated.status !== next) {
        await refreshVisitor(visitor);
        setRecordError(result.error || "The status update could not be confirmed. Refresh before retrying.");
        setVerification(null);
      } else {
        selectedRef.current = updated; setSelected(updated);
        if (next !== "approved") setVerification(null);
        setNotice(`Visitor status recorded as ${next}. No remote gate command was sent.`);
        await Promise.all([load(true), refreshVisitor(updated)]);
        onChanged?.();
      }
    } finally { actionInFlight.current = false; setChanging(false); }
  }

  function closeVerify() { ++verifyRevision.current; verificationInFlight.current = false; onVerifyOpenChange(false); setVerifyCode(""); setVerifyResult(null); setVerifying(false); }
  function closeVisitor() {
    if (changing) return;
    ++detailRevision.current; selectedRef.current = null; setSelected(null); setVerification(null); setTimeline([]);
  }
  async function exportReport() {
    setExporting(true);
    setNotice(null);
    try {
      const result = await visitorService.exportReport({ today: todayOnly, format: "csv" });
      if (result.error || result.ok !== true) setNotice(result.error || "Visitor report unavailable.");
    } finally { setExporting(false); }
  }
  const verified = passVerified(selected, verification, now);
  const transitions = selected && !recordLoading && !recordError ? allowedTransitions(selected, verified, now) : [];

  return <div className="space-y-3.5">
    <header><h2 className="text-[15px] font-semibold text-[var(--ink)]">Visitors</h2><p className="mt-0.5 text-[13px] text-[var(--muted)]">Visitor approvals, access lifecycle and visit history</p></header>
    <dl className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--line)] bg-[var(--card)] p-3 sm:grid-cols-3 xl:grid-cols-6">
      {([["Visitors today", visitorsToday], ["Pending", counts.pending], ["Approved", counts.approved], ["Entered", counts.entered], ["Exited", counts.exited], ["Attention", counts.denied + counts.expired + counts.unknown]] as const).map(([label, count]) =>
        <div key={label} className="px-1"><dt className="text-xs text-[var(--muted)]">{label}</dt><dd className="mt-1 font-semibold text-[var(--ink)]">{loading ? "Checking…" : error ? "Unavailable" : count}</dd></div>)}
    </dl>
    {error ? <div role="alert" className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-[var(--ink)]">{error} <button type="button" className="font-medium underline" onClick={() => void load()}>Retry</button></div> : null}
    {notice ? <div role="status" className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--ink)]">{notice}</div> : null}
    <OisCard className="visitor-registry p-4 bg-[var(--card)]">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-base font-semibold text-[var(--ink)]">Visitor Registry</h3><p className="mt-0.5 text-[13px] text-[var(--muted)]">Review resident-issued passes and recorded visits.</p></div><div className="flex flex-wrap gap-2"><Button variant="ghost" className="min-h-11 gap-2 px-3 text-[13px] !text-[var(--ink)] !border-[var(--line)]" disabled={exporting} onClick={() => void exportReport()}><Download className="h-3.5 w-3.5"/>{exporting ? "Exporting…" : "Export"}</Button><Button className="min-h-11 gap-2 px-3 text-[13px]" onClick={() => { setVerifyResult(null); onVerifyOpenChange(true); }}><KeyRound className="h-3.5 w-3.5"/>Verify Visitor</Button></div></div>
      <div className="mt-3 flex min-w-0 flex-col gap-2"><label className="flex h-11 min-w-0 items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3"><Search className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]"/><input aria-label="Search visitors" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search name, phone, purpose or home…" className="min-w-0 flex-1 bg-transparent text-base sm:text-[13px] text-[var(--ink)] outline-none placeholder:text-[var(--muted)]"/></label>
      <div className="flex flex-wrap gap-1.5" aria-label="Filter visitor passes">{filters.map(item => <button key={item.key} type="button" aria-pressed={filter === item.key} onClick={() => setFilter(item.key)} className={`min-h-11 rounded-md border px-2.5 py-1.5 text-xs ${filter === item.key ? "border-sky-400/25 bg-sky-500/15 text-[var(--fcp-link)]" : "border-[var(--line)] text-[var(--muted)]"}`}>{item.label}</button>)}<button type="button" aria-pressed={todayOnly} onClick={() => setTodayOnly(current => !current)} className={`min-h-11 rounded-md border px-2.5 py-1.5 text-xs ${todayOnly ? "border-sky-400/25 bg-sky-500/15 text-[var(--fcp-link)]" : "border-[var(--line)] text-[var(--muted)]"}`}>Today</button></div></div>
      <div className="mt-4 hidden overflow-x-auto md:block"><table className="w-full min-w-[640px] text-left"><thead className="text-[11px] uppercase tracking-[.09em] text-[var(--muted)]"><tr><th className="pb-2.5">Visitor</th><th>Home</th><th>Purpose</th><th>Pass validity</th><th>Status</th><th>Action</th></tr></thead>
      <tbody className="divide-y divide-[var(--line)]">{visible.map(visitor => {
        const state = visitorLifecycle(visitor, now);
        return <tr key={visitor.id} className="text-[13px] text-[var(--muted)]"><td className="py-2.5 pr-3"><b className="block font-medium text-[var(--ink)]">{visitor.visitor_name}</b><small className="text-[11px]">{text(visitor.visitor_phone)}</small></td><td>{visitorHomeLabel(visitor, homeLabels)}</td><td>{visitor.purpose || "Visitor"}</td><td><small className="block text-[11px]">Expires {when(visitor.expires_at)}</small><small className="block text-[11px]">Created {when(visitor.created_at)}</small></td><td><OisStatusBadge status={tone(state)} label={stageLabel[state]} size="md" className="!text-[11px]"/></td><td><button type="button" onClick={() => openVisitor(visitor)} className="min-h-11 text-[var(--fcp-link)]">Review</button></td></tr>;
      })}</tbody></table></div>
      <div className="mt-3 divide-y divide-[var(--line)] md:hidden">{visible.map(visitor => {
        const state = visitorLifecycle(visitor, now);
        return <button key={visitor.id} type="button" onClick={() => openVisitor(visitor)} className="flex min-h-[68px] w-full items-center gap-3 py-3 text-left"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[var(--panel)] text-[var(--fcp-link)]"><Users className="h-4 w-4"/></span><span className="min-w-0 flex-1"><b className="block truncate text-sm text-[var(--ink)]">{visitor.visitor_name}</b><small className="block truncate text-xs text-[var(--muted)]">{visitorHomeLabel(visitor, homeLabels)} · {visitor.purpose || "Visitor"}</small><small className="block text-[11px] text-[var(--muted)]">Expires {when(visitor.expires_at)}</small></span><OisStatusBadge status={tone(state)} label={stageLabel[state]} size="md" className="!text-[11px]"/><ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]"/></button>;
      })}</div>
      {!visible.length && !loading && !error ? <p className="py-12 text-center text-[13px] text-[var(--muted)]">No visitor access items match this view.</p> : null}
    </OisCard>

    {verifyOpen ? <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3 backdrop-blur-sm"><section role="dialog" aria-modal="true" aria-label="Verify Visitor" className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--card)] p-5 shadow-2xl">
      <header className="flex items-start justify-between gap-3"><div><h2 className="text-[15px] font-semibold text-[var(--ink)]">Verify Visitor</h2><p className="mt-1 text-[13px] text-[var(--muted)]">Check the pass supplied by the visitor before recording their arrival.</p></div><button type="button" aria-label="Close verification" onClick={closeVerify} className="grid h-11 w-11 shrink-0 place-items-center"><X className="h-4 w-4 text-[var(--muted)]"/></button></header>
      <form onSubmit={event => { event.preventDefault(); void verify(); }}>
        <label className="mt-3 block text-xs text-[var(--muted)]">Access / Verification Code<input autoFocus autoComplete="off" spellCheck={false} value={verifyCode} disabled={verifying} onChange={event => { setVerifyCode(event.target.value); setVerifyResult(null); }} placeholder="Enter code" className="mt-2 h-12 w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 font-mono text-base text-[var(--ink)] outline-none focus:border-sky-400/40"/></label>
        {verifyResult ? <div role={verifyResult.valid ? "status" : "alert"} className={`mt-4 rounded-lg border px-3 py-3 ${verifyResult.valid ? "border-emerald-500/20 bg-emerald-500/10" : "border-rose-500/20 bg-rose-500/10"}`}>
          <p className="text-[13px] text-[var(--ink)]">{verifyResult.message}</p>
          {verifyResult.valid && verifyResult.visitor ? <dl className="mt-3 grid grid-cols-2 gap-3 text-xs text-[var(--muted)]">
            <div><dt>Visitor</dt><dd className="mt-1 font-medium text-[var(--ink)]">{verifyResult.visitor.visitor_name}</dd></div>
            <div><dt>Assigned home</dt><dd className="mt-1 font-medium text-[var(--ink)]">{visitorHomeLabel(verifyResult.visitor, homeLabels)}</dd></div>
            <div><dt>Status</dt><dd className="mt-1 font-medium text-[var(--ink)]">{stageLabel[visitorLifecycle(verifyResult.visitor, now)]}</dd></div>
            <div><dt>Expires</dt><dd className="mt-1 font-medium text-[var(--ink)]">{when(verifyResult.visitor.expires_at)}</dd></div>
          </dl> : null}
        </div> : null}
        <footer className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" className="min-h-11 !text-[var(--ink)] !border-[var(--line)]" onClick={closeVerify}>Close</Button>
          {verifyResult?.valid && verifyResult.visitor ? <Button variant="ghost" className="min-h-11 !text-[var(--ink)] !border-[var(--line)]" onClick={() => { openVisitor(verifyResult.visitor!, verifyResult.checkedAt); closeVerify(); }}>Review visitor</Button> : null}
          <Button type="submit" className="min-h-11" disabled={!verifyCode.trim() || verifying}>{verifying ? "Verifying…" : "Verify"}</Button>
        </footer>
      </form>
    </section></div> : null}

    <OisDrawer appearance="workspace" open={Boolean(selected)} onClose={closeVisitor} title={selected?.visitor_name || "Visitor access overview"} subtitle={selected ? `${selected.purpose || "Visitor"} · ${text(selected.visitor_phone)}` : undefined} width="md"
      footer={selected ? <div className="flex flex-wrap gap-2">
        {recordError ? <Button variant="ghost" className="min-h-11 !text-[var(--ink)] !border-[var(--line)]" onClick={() => void refreshVisitor(selected)}>Refresh visit</Button> : null}
        {!recordLoading && !recordError && visitorLifecycle(selected, now) === "approved" && !verified && credentialUsable(selected, now) ? <Button onClick={() => { closeVisitor(); onVerifyOpenChange(true); }}>Verify code for entry</Button> : null}
        {transitions.map(next => <Button key={next} className="min-h-11" disabled={changing} variant={next === "denied" ? "danger" : "primary"} onClick={() => void setVisitorStatus(next)}>{actionLabel[next]}</Button>)}
      </div> : null}>
      {selected ? <div className="space-y-4">
        <OisCard variant="evidence" className="p-4 bg-[var(--card)]">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs text-[var(--muted)]">Assigned home</p><p className="mt-1 break-words text-[15px] font-semibold text-[var(--ink)]">{visitorHomeLabel(selected, homeLabels)}</p><p className="mt-2 text-xs text-[var(--muted)]">Pass expires {when(selected.expires_at)}</p></div><OisStatusBadge status={tone(visitorLifecycle(selected, now))} label={stageLabel[visitorLifecycle(selected, now)]}/></div>
          {verified ? <p className="mt-3 flex items-center gap-2 text-xs text-[var(--fcp-link)]"><CheckCircle2 size={15}/>Code verified for this visitor.</p> : null}
        </OisCard>
        {recordLoading ? <p role="status" className="text-sm text-[var(--muted)]">Checking current visit and recorded history…</p> : null}
        {recordError ? <p role="alert" className="rounded-lg border border-rose-500/20 p-3 text-sm text-[var(--ink)]">{recordError}</p> : null}
        <VisitorProgress visitor={selected} timeline={timeline} now={now}/>
        <OisCard variant="evidence" className="p-4 bg-[var(--card)]"><h3 className="text-sm font-medium text-[var(--ink)]">Recorded visitor history</h3>{timeline.length ? <ol className="visitor-history-list mt-2 divide-y divide-[var(--line)]">{timeline.map((item, index) => <li key={`${item.type}:${item.at}:${index}`} className="px-1 py-3"><p className="text-sm font-medium text-[var(--ink)]">{item.note}</p><p className="mt-1 text-xs text-[var(--muted)]">{item.type} · {when(item.at)}</p></li>)}</ol> : !recordError && !recordLoading ? <p className="py-5 text-center text-sm text-[var(--muted)]">No visitor history recorded.</p> : null}</OisCard>
      </div> : null}
    </OisDrawer>
  </div>;
}
