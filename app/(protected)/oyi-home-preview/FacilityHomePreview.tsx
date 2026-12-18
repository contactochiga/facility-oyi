"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import ConsumerIdentityOrb from "@/components/oyi-shell/ConsumerIdentityOrb";
import FacilityAssistantSheet from "@/components/shell/FacilityAssistantSheet";
import { getFacilityConversationScopeKey, useFacilityConversationStore } from "@/store/useFacilityConversationStore";
import { Activity, Building2, ChevronLeft, CircleEllipsis, DoorOpen, FlaskConical, House, LayoutGrid, Menu, Settings, ShieldCheck, Users, Wallet, Wrench, X, Zap } from "lucide-react";
import { FACILITY_MODULES, visibleModules } from "@/lib/moduleRegistry";
import { useContextStore } from "@/store/useContextStore";
import { useSessionStore } from "@/store/useSessionStore";

const icons = { overview: Activity, "estate-structure": Building2, "hardware-devices": LayoutGrid, "security-access": ShieldCheck, utilities: Zap, "environment-sensors": FlaskConical, "traffic-mobility": DoorOpen, maintenance: Wrench, community: Users, wallets: Wallet, automation: Zap, "facility-administration": Settings };
const prime = ["hardware-devices", "security-access", "maintenance", "utilities"];
const path = "/home";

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
  const { threads, threadId, restoreThread, resetConversation, busy, loading, hydratedFor } = useFacilityConversationStore();
  const scopeKey = getFacilityConversationScopeKey();
  const ready = Boolean(context && scopeKey && hydratedFor === scopeKey && !loading);
  const [search, setSearch] = useState("");
  const menuRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!navOpen) return;
    const drawer = drawerRef.current;
    drawer?.querySelector("button")?.focus();
    return () => menuRef.current?.focus();
  }, [navOpen]);
  function open(id: string | null) {
    if (!ready || busy) return;
    if (id) void restoreThread(id);
    else resetConversation();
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
  const historyPanel = <><button className="fcp-new" type="button" disabled={!ready || busy} onClick={() => open(null)}><House size={16}/> New conversation</button>
    <h2>Conversations</h2>
    <input aria-label="Search conversations" placeholder="Search conversations" value={search} onChange={event => setSearch(event.target.value)}/>
    {ready && threads.length ? threads.filter(item => (item.title ?? "").toLowerCase().includes(search.toLowerCase())).map(item => <button type="button" key={item.id} disabled={busy} className="fcp-thread" aria-current={item.id === threadId ? "true" : undefined} onClick={() => open(item.id)}>{item.title || "Conversation"}</button>) : <p>{ready ? "No conversations for this facility." : "Verifying facility context…"}</p>}
  </>;
  return <section data-theme={theme} className="fcp" onKeyDown={event => { if (event.key === "Escape") setNavOpen(false); }}>
    <aside className="fcp-rail"><ConsumerIdentityOrb /><button type="button" aria-label="Toggle conversations" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}><ChevronLeft size={18}/></button><WorkspaceLinks compact/></aside>
    {historyOpen && <aside className="fcp-history" aria-label="Conversation history">{historyPanel}</aside>}
    <div className="fcp-main" inert={navOpen}>
      <header><button ref={menuRef} className="fcp-menu" type="button" aria-label="Open menu" aria-expanded={navOpen} onClick={() => setNavOpen(true)}><Menu size={21}/></button><span><strong>Oyi</strong><small>Facility Operations</small></span><span>{context?.estate?.name ?? "Facility unavailable"}</span>
      <select aria-label="Appearance" value={theme} onChange={event => setTheme(event.target.value)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></header>
      {context ? <FacilityAssistantSheet inline /> : <div className="fcp-intro" role="status"><p>Facility chat requires verified facility context.</p><Link href="/overview">Open Facility Overview</Link></div>}
    </div>
    {navOpen && <div className="fcp-drawer-wrap"><button className="fcp-backdrop" aria-label="Close menu" onClick={() => setNavOpen(false)}/><aside ref={drawerRef} className="fcp-drawer" role="dialog" aria-modal="true" aria-label="Facility navigation" onKeyDown={(event) => {
      if (event.key !== "Tab") return;
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input, summary")].filter(item => item.getClientRects().length);
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1]?.focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    }}><button aria-label="Close menu" type="button" onClick={() => setNavOpen(false)}><X size={20}/></button><WorkspaceLinks/>{historyPanel}</aside></div>}
  </section>;
}
