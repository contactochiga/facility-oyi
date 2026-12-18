"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ConsumerIdentityOrb from "@/components/oyi-shell/ConsumerIdentityOrb";
import FacilityAssistantSheet from "@/components/shell/FacilityAssistantSheet";
import { useFacilityAssistantStore } from "@/store/useFacilityAssistantStore";
import { Activity, Building2, ChevronLeft, CircleEllipsis, DoorOpen, FlaskConical, House, LayoutGrid, Menu, Settings, ShieldCheck, Users, Wallet, Wrench, X, Zap } from "lucide-react";
import { FACILITY_MODULES, visibleModules } from "@/lib/moduleRegistry";
import { useContextStore } from "@/store/useContextStore";
import { useSessionStore } from "@/store/useSessionStore";
import { oyiService, type OyiThread, type OyiThreadMessage } from "@/services/oyiService";

const icons = { overview: Activity, "estate-structure": Building2, "hardware-devices": LayoutGrid, "security-access": ShieldCheck, utilities: Zap, "environment-sensors": FlaskConical, "traffic-mobility": DoorOpen, maintenance: Wrench, community: Users, wallets: Wallet, automation: Zap, "facility-administration": Settings };
const prime = ["hardware-devices", "security-access", "maintenance", "utilities"];
const path = "/oyi-home-preview";

export default function FacilityHomePreview() {
  const { context, error, switching } = useContextStore();
  const { user, token } = useSessionStore();
  const estate = !switching && !error && user?.id && context?.actor_id === user.id && context.surface === "facility" &&
    context.estate_id && context.estate_id === user.estate_id ? context : null;
  const scope = estate && token ? JSON.stringify([user?.id, estate.estate_id, estate.home_id, token]) : null;
  const modules = visibleModules(user, FACILITY_MODULES);
  return <Preview key={scope ?? "no-scope"} context={estate} modules={modules} />;
}

function Preview({ context, modules }: { context: ReturnType<typeof useContextStore.getState>["context"]; modules: typeof FACILITY_MODULES }) {
  const [theme, setTheme] = useState("system");
  const [navOpen, setNavOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [history, setHistory] = useState<OyiThread[]>([]);
  const [thread, setThread] = useState<OyiThread | null>(null);
  const [messages, setMessages] = useState<OyiThreadMessage[]>([]);
  const [status, setStatus] = useState("Loading conversations…");
  const [reading, setReading] = useState(false);
  const [threadError, setThreadError] = useState(false);
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (!context) return;
    let current = true;
    const estate = context.estate_id, home = context.home_id ?? null;
    void oyiService.listThreads({ estate_id: estate, home_id: home, limit: 40 }).then(result => {
      if (!current) return;
      if (!Array.isArray(result.threads) || result.ok === false) { setStatus("Conversations unavailable."); return; }
      setHistory(result.threads.filter(item => item.surface === "facility" && item.estate_id === estate && (item.home_id ?? null) === home));
      setStatus("No conversations for this facility.");
    }).catch(() => { if (current) setStatus("Conversations unavailable."); });
    return () => { current = false; };
  }, [context?.estate_id, context?.home_id]);
  useEffect(() => {
    if (!context || !thread) return;
    let current = true;
    void oyiService.getThreadMessages(thread.id).then(result => {
      if (!current) return;
      if (result.ok === false || result.thread?.id !== thread.id || result.thread.surface !== "facility" ||
          result.thread.estate_id !== context.estate_id || (result.thread.home_id ?? null) !== (context.home_id ?? null) ||
          !Array.isArray(result.messages)) { setThreadError(true); return; }
      setMessages(result.messages.filter(item => item.thread_id === thread.id && (item.role === "assistant" || item.role === "user")));
    }).catch(() => { if (current) setThreadError(true); }).finally(() => { if (current) setReading(false); });
    return () => { current = false; };
  }, [thread, context?.estate_id, context?.home_id]);
  function open(item: OyiThread | null) {
    if (item?.id !== thread?.id) { setReading(Boolean(item)); setMessages([]); setThreadError(false); setThread(item); }
    setNavOpen(false);
  }
  const WorkspaceLinks = ({ compact = false }: { compact?: boolean }) => <nav aria-label="Facility workspaces" className={compact ? "fcp-icons" : "fcp-domains"}>
    <Link href={path} aria-current="page" title="Home"><House size={19}/>{!compact && "Home"}</Link>
    {modules.filter(item => prime.includes(item.key)).map(item => {
      const Icon = icons[item.key as keyof typeof icons] ?? Activity;
      return <Link key={item.key} href={item.href} title={item.label} aria-label={item.label}><Icon size={19}/>{!compact && item.label}</Link>;
    })}
    <details><summary title="More workspaces"><CircleEllipsis size={19}/>{!compact && "More"}</summary><div>{modules.filter(item => !prime.includes(item.key)).map(item => <Link key={item.key} href={item.href}>{item.label}</Link>)}</div></details>
  </nav>;
  const historyPanel = <><button className="fcp-new" type="button" onClick={() => open(null)}><House size={16}/> Chat home</button>
    <h2>Conversations</h2>
    <input aria-label="Search conversations" placeholder="Search conversations" value={search} onChange={event => setSearch(event.target.value)}/>
    {history.length ? history.filter(item => (item.title ?? "").toLowerCase().includes(search.toLowerCase())).map(item => <button type="button" key={item.id} className="fcp-thread" aria-current={item.id === thread?.id ? "true" : undefined} onClick={() => open(item)}>{item.title || "Conversation"}</button>) : <p>{context ? status : "Verified facility context is unavailable."}</p>}
  </>;
  return <section data-theme={theme} className="fcp" onKeyDown={event => { if (event.key === "Escape") setNavOpen(false); }}>
    <aside className="fcp-rail"><ConsumerIdentityOrb /><button type="button" aria-label="Toggle conversations" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}><ChevronLeft size={18}/></button><WorkspaceLinks compact/></aside>
    {historyOpen && <aside className="fcp-history" aria-label="Conversation history">{historyPanel}</aside>}
    <div className="fcp-main">
      <header><button className="fcp-menu" type="button" aria-label="Open menu" aria-expanded={navOpen} onClick={() => setNavOpen(true)}><Menu size={21}/></button><span><strong>Oyi</strong><small>Facility Operations</small></span><span>{context?.estate?.name ?? "Facility unavailable"}</span>
      <select aria-label="Appearance" value={theme} onChange={event => setTheme(event.target.value)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></header>
      <div className="fcp-content" aria-live="polite">
        {!thread ? <div className="fcp-intro"><ConsumerIdentityOrb /><h1>Oyi</h1><p>Facility Operations</p><p>Open a past conversation, a workspace, or the existing Facility assistant.</p></div> : reading ? <p>Loading conversation…</p> : threadError ? <p>Conversation unavailable.</p> : messages.length ? messages.map(item => <article key={item.id} data-role={item.role}>{item.content}</article>) : <p>No messages.</p>}
      </div>
      <div className="fcp-composer">{context ? <button type="button" onClick={() => useFacilityAssistantStore.setState({ open: true, focusHint: null, activeContext: null, source: "assistant" })}>Open Facility chat</button> : <span>Facility chat requires verified facility context.</span>}</div>
    </div>
    {context && <FacilityAssistantSheet />}
    {navOpen && <div className="fcp-drawer-wrap"><button className="fcp-backdrop" aria-label="Close menu" onClick={() => setNavOpen(false)}/><aside className="fcp-drawer" aria-label="Facility navigation"><button aria-label="Close menu" type="button" onClick={() => setNavOpen(false)}><X size={20}/></button><WorkspaceLinks/>{historyPanel}</aside></div>}
  </section>;
}
