"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { FacilityShellProvider } from "@/components/shell/FacilityShellContext";
import FacilityOyiHubLauncher from "@/components/shell/FacilityOyiHubLauncher";
import ShellTopbar from "@/components/shell/ShellTopbar";
import { cleanupFacilityPushRegistration } from "@/services/pushRegistrationService";
import { useFacilityAssistantStore } from "@/store/useFacilityAssistantStore";
import "./preview.css";
import Link from "next/link";
import { FacilitySectionTarget } from "@/components/shell/FacilitySectionSlot";
import { hasPermission } from "@/lib/oyiFoundation";
import ConsumerIdentityOrb from "@/components/oyi-shell/ConsumerIdentityOrb";
import FacilityAssistantSheet from "@/components/shell/FacilityAssistantSheet";
import { getFacilityConversationScopeKey, useFacilityConversationStore } from "@/store/useFacilityConversationStore";
import { Activity, Building2, ChevronLeft, CircleEllipsis, LogOut, DoorOpen, FlaskConical, House, LayoutGrid, Menu, Settings, ShieldCheck, Users, Wallet, Wrench, X, Zap } from "lucide-react";
import { FACILITY_MODULES, facilityModuleForPath, visibleModules } from "@/lib/moduleRegistry";
import { useContextStore } from "@/store/useContextStore";
import { useSessionStore } from "@/store/useSessionStore";

const icons = { overview: Activity, "estate-structure": Building2, "hardware-devices": LayoutGrid, "security-access": ShieldCheck, utilities: Zap, "environment-sensors": FlaskConical, "traffic-mobility": DoorOpen, maintenance: Wrench, community: Users, wallets: Wallet, automation: Zap, "facility-administration": Settings };
const prime = ["hardware-devices", "security-access", "maintenance", "utilities"];
const path = "/home";

type Workspace = string;
type Appearance = "system" | "light" | "dark";
const appearanceKey = "oyi-facility-appearance";

export default function FacilityHomePreview({ workspace, children }: { workspace?: Workspace; children?: ReactNode } = {}) {
  const { context, error, switching } = useContextStore();
  const { user, token } = useSessionStore();
  const estate = !switching && !error && user?.id && context?.actor_id === user.id && context.surface === "facility" &&
    context.estate_id && context.estate_id === user.estate_id ? context : null;
  const scope = estate && token ? JSON.stringify([user?.id, estate.estate_id, estate.home_id, token]) : null;
  const modules = visibleModules(user, FACILITY_MODULES);
  return <Preview key={scope ?? "no-scope"} context={estate} modules={modules} workspace={workspace}>{children}</Preview>;
}

function Preview({ context, modules, workspace, children }: {
  context: ReturnType<typeof useContextStore.getState>["context"];
  modules: typeof FACILITY_MODULES;
  workspace?: Workspace;
  children?: ReactNode;
}) {
  const pathname = usePathname();

  const currentModule = facilityModuleForPath(pathname);
  const [theme, setTheme] = useState<Appearance>("system");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(appearanceKey);
      if (saved === "light" || saved === "dark" || saved === "system") setTheme(saved);
    } catch { /* System appearance remains available. */ }
  }, []);
  function selectTheme(next: Appearance) {
    setTheme(next);
    try { window.localStorage.setItem(appearanceKey, next); } catch { /* Keep the in-memory preference. */ }
  }
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    setNavOpen(false);
    const assistant = useFacilityAssistantStore.getState();
    if (assistant.activeContext && assistant.activeContext.route.split(/[?#]/, 1)[0] !== pathname) {
      useFacilityAssistantStore.setState({ activeContext: null, contextVersion: 0, focusHint: null });
    }
  }, [pathname]);
  async function signOut() {
    try { await cleanupFacilityPushRegistration(); }
    finally {
      useSessionStore.getState().clear();
      window.location.assign("/login");
    }
  }
  const [historyOpen, setHistoryOpen] = useState(true);
  const [sectionHost, setSectionHost] = useState<HTMLDivElement | null>(null);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const viewport = window.matchMedia("(max-width:800px)");
    const sync = () => { setMobile(viewport.matches); if (!viewport.matches) setNavOpen(false); };
    sync();
    viewport.addEventListener("change", sync);
    return () => viewport.removeEventListener("change", sync);
  }, []);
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
  const workspaceLinks = (compact = false) => <nav aria-label="Facility workspaces" className={compact ? "fcp-icons" : "fcp-domains"}>
    <Link href={path} onClick={() => setNavOpen(false)} aria-current={pathname === path ? "page" : undefined} title="Home" aria-label="Home"><House size={19}/>{!compact && "Home"}</Link>
    {modules.filter(item => prime.includes(item.key)).map(item => {
      const Icon = icons[item.key as keyof typeof icons] ?? Activity;
      return <Link key={item.key} href={item.href} onClick={() => setNavOpen(false)} title={item.label} aria-label={item.label} aria-current={currentModule?.key === item.key ? "page" : undefined}><Icon size={19}/>{!compact && item.label}</Link>;
    })}
    <details><summary title="More workspaces"><CircleEllipsis size={19}/>{!compact && "More"}</summary><div>{modules.filter(item => !prime.includes(item.key)).map(item => <Link key={item.key} href={item.href} onClick={() => setNavOpen(false)} aria-current={currentModule?.key === item.key ? "page" : undefined}>{item.label}</Link>)}</div></details>
  <Link href="/account" aria-label="Account and settings" title="Account and settings" onClick={() => setNavOpen(false)}><Settings size={19}/>{!compact && "Account and settings"}</Link>
    <button type="button" className="fcp-new" title="Sign out" aria-label="Sign out" onClick={() => void signOut()}><LogOut size={19}/>{!compact && "Sign out"}</button>
  </nav>;
  const historyPanel = <><button className="fcp-new" type="button" disabled={!ready || busy} onClick={() => open(null)}><House size={16}/> New conversation</button>
    <h2>Conversations</h2>
    <input aria-label="Search conversations" placeholder="Search conversations" value={search} onChange={event => setSearch(event.target.value)}/>
    {ready && threads.length ? threads.filter(item => (item.title ?? "").toLowerCase().includes(search.toLowerCase())).map(item => <button type="button" key={item.id} disabled={busy} className="fcp-thread" aria-current={item.id === threadId ? "true" : undefined} onClick={() => open(item.id)}>{item.title || "Conversation"}</button>) : <p>{ready ? "No conversations for this facility." : "Verifying facility context…"}</p>}
  </>;
  const user = useSessionStore(state => state.user);
  const hasSections = ["assets", "maintenance", "traffic-mobility", "wallets", "environment-sensors", "community", "automation", "facility-administration"].includes(workspace || "") && pathname === currentModule?.href;
  const sectionLabel = currentModule && modules.some(item => item.key === currentModule.key) ? (currentModule.key === "security-access" ? "Security & Access" : currentModule.key === "facility-administration" ? "Facility Administration" : currentModule.label) : "Workspace";
  const alternate = currentModule?.key === "security-access" && hasPermission(user, "cameras.view") ? ["/cameras", "Camera Wall"] :
    currentModule?.key === "utilities" && hasPermission(user, "devices.read") ? ["/water", "Water"] :
    currentModule?.key === "estate-structure" && modules.some(item => item.key === "estate-structure") ? ["/estate-structure?panel=occupancy", "Occupancy"] : null;
  const sections = <div className="fcp-contextual">
    <h2>{sectionLabel}</h2>
    {!hasSections && currentModule && modules.some(item => item.key === currentModule.key) && <nav aria-label={sectionLabel + " sections"}><Link href={currentModule.href} onClick={() => setNavOpen(false)} aria-current={pathname === currentModule.href && !alternate?.[0].includes("?") ? "page" : undefined}>Overview</Link>
      {alternate && <Link href={alternate[0]} onClick={() => setNavOpen(false)} aria-current={pathname === alternate[0] ? "page" : undefined}>{alternate[1]}</Link>}</nav>}
    <div ref={setSectionHost} />
  </div>;
  return <section data-theme={theme} data-workspace={workspace} className={workspace ? "fcp fcp-workspace" : "fcp"} onKeyDown={event => { if (event.key === "Escape") setNavOpen(false); }}>
    <aside className="fcp-rail"><ConsumerIdentityOrb /><button type="button" aria-label={workspace ? "Toggle workspace sections" : "Toggle conversations"} aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}><ChevronLeft size={18}/></button>{workspaceLinks(true)}</aside>
    {historyOpen && (!workspace || !mobile) && <aside className="fcp-history" aria-label={workspace ? "Workspace sections" : "Conversation history"}>{workspace ? sections : historyPanel}</aside>}
    <div className="fcp-main" inert={navOpen}>
      <header><button ref={menuRef} className="fcp-menu" type="button" aria-label="Open menu" aria-expanded={navOpen} onClick={() => setNavOpen(true)}><Menu size={21}/></button><span><strong>Oyi</strong><small>Facility Operations</small></span><span>{context?.estate?.name ?? "Facility unavailable"}</span>
      <div className="fcp-header-actions"><select aria-label="Appearance" value={theme} onChange={event => selectTheme(event.target.value as Appearance)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select>{workspace && <ShellTopbar actionsOnly />}</div></header>
      {workspace ? <FacilityShellProvider openMenu={() => setNavOpen(true)}>
        <main className="fcp-workspace-content"><FacilitySectionTarget.Provider value={{ host: sectionHost, mobile, closeMenu: () => setNavOpen(false) }}>{children}</FacilitySectionTarget.Provider></main>
        <FacilityOyiHubLauncher />
        <FacilityAssistantSheet />
      </FacilityShellProvider> : context ? <FacilityAssistantSheet inline /> : <div className="fcp-intro" role="status"><p>Facility chat requires verified facility context.</p><Link href="/overview">Open Facility Overview</Link></div>}
    </div>
    {navOpen && <div className="fcp-drawer-wrap"><button className="fcp-backdrop" aria-label="Close menu" onClick={() => setNavOpen(false)}/><aside ref={drawerRef} className="fcp-drawer" role="dialog" aria-modal="true" aria-label="Facility navigation" onKeyDown={(event) => {
      if (event.key !== "Tab") return;
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input, summary")].filter(item => item.getClientRects().length);
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1]?.focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    }}><button aria-label="Close menu" type="button" onClick={() => setNavOpen(false)}><X size={20}/></button>{workspaceLinks()}{workspace ? mobile && sections : historyPanel}</aside></div>}
  </section>;
}
