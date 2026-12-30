"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { FacilityShellProvider } from "@/components/shell/FacilityShellContext";
import { hasFacilityAssistantDock } from "@/lib/facilityAssistantRoutes";
import ShellTopbar from "@/components/shell/ShellTopbar";
import { WorkflowDetailDrawerHost } from "@/components/modules/WorkflowDetailDrawer";
import { InfrastructureDetailDrawerHost } from "@/components/modules/InfrastructureDetailDrawer";
import { cleanupFacilityPushRegistration } from "@/services/pushRegistrationService";
import { useFacilityAssistantStore } from "@/store/useFacilityAssistantStore";
import { OyiSpatialWorkspace, defineOyiSurfaceAdapter, normalizeOyiNavigation, type OyiSpatialModel, type OyiWorkspaceAction } from "oyi-interaction";
import "oyi-interaction/styles.css";
import "./preview.css";
import Link from "next/link";
import Image from "next/image";
import { FacilitySectionTarget } from "@/components/shell/FacilitySectionSlot";
import { hasPermission } from "@/lib/oyiFoundation";
import ConsumerIdentityOrb from "@/components/oyi-shell/ConsumerIdentityOrb";
import FacilityAssistantSheet from "@/components/shell/FacilityAssistantSheet";
import { getFacilityConversationScopeKey, useFacilityConversationStore } from "@/store/useFacilityConversationStore";
import { Search, ArrowLeft, Building2, ChevronDown, ChevronRight, Check, Plus, Ellipsis, LogOut, House, Menu, Settings, X } from "lucide-react";
import { FACILITY_MODULES, facilityModuleForPath, visibleModules } from "@/lib/moduleRegistry";
import { useContextStore } from "@/store/useContextStore";
import { useSessionStore } from "@/store/useSessionStore";

import { facilityWorkspaceIcon } from "@/lib/facilityWorkspaceIcons";
const prime = ["estate-structure", "hardware-devices", "security-access", "maintenance", "community"];
const path = "/home";

type Workspace = string;
type Appearance = "system" | "light" | "dark";
const appearanceKey = "oyi-facility-appearance";

// A selected building and model must come from a verified host loader, not
// a role toggle, query parameter or simulation. Existing production callers
// do not supply a model and preserve the full conversation workspace.
export type FacilitySpatialSession = { actorId: string; model: OyiSpatialModel; selectedBuildingId: string; canvas: ReactNode; plan: ReactNode; header: ReactNode; activeKey?: string; onNavigate: (action: OyiWorkspaceAction) => void };
export default function FacilityHomePreview({ workspace, children, spatialSession }: { workspace?: Workspace; children?: ReactNode; spatialSession?: FacilitySpatialSession } = {}) {
  const { context, error, switching } = useContextStore();
  const { user, token } = useSessionStore();
  const estate = !switching && !error && user?.id && context?.actor_id === user.id && context.surface === "facility" &&
    context.estate_id && context.estate_id === user.estate_id ? context : null;
  const scope = estate && token ? JSON.stringify([user?.id, estate.estate_id, estate.home_id, token]) : null;
  const modules = visibleModules(user, FACILITY_MODULES);
  const router = useRouter();
  const [spatialChat,setSpatialChat] = useState(false);
  useEffect(() => { setSpatialChat(false); }, [scope, spatialSession?.model.modelId]);
  // One inline conversation element. The shared spatial shell renders either
  // the normal home or the spatial panel, never both assistant instances.
  const inlineAssistant = <FacilityAssistantSheet inline />;
  const conversationOnly = <Preview key={scope ?? "no-scope"} context={estate} modules={modules} workspace={workspace} inlineAssistant={inlineAssistant}>{children}</Preview>;
  const spatial = !workspace && estate && token && spatialSession && spatialSession.actorId === user?.id && spatialSession.model.estateId === estate.estate_id &&
    spatialSession.model.buildingId === spatialSession.selectedBuildingId ? spatialSession : null;
  if (!spatial) return conversationOnly;
  const adapter = defineOyiSurfaceAdapter({
    surface:"facility",
    context:()=>({scopeKind:"building",scopeLabel:estate?.estate?.name || null,estateId:estate?.estate_id || null,homeId:null,buildingId:spatial.selectedBuildingId}),
    navigation:()=>normalizeOyiNavigation(modules.map(({key,label,href})=>({key,label,href}))),
    starterSeeds:()=>[], operationalObject:()=>null,
    historyPolicy:{source:"backend_threads",localFallback:"none",maxThreads:24},
    uiHints:{voiceEntry:true},
  });
  return <div style={{ height:"var(--oyi-viewport-height, 100dvh)" }}><OyiSpatialWorkspace adapter={adapter} model={spatial.model}
    conversationOnly={conversationOnly} spatialCanvas={spatial.canvas} header={spatial.header}
    activeKey={spatial.activeKey} panelKind={spatialChat?"conversation":"plan"}
    onNavigate={action=>action.kind==="module"?router.push(action.module.href):spatial.onNavigate(action)}
    contextPanel={<div className="p-3">
      <div hidden={spatialChat}>{spatial.plan}<button type="button" className="w-full rounded-xl border border-white/10 p-3 text-left" onClick={()=>setSpatialChat(true)}>Ask Oyi</button></div>
      <div hidden={!spatialChat}><button type="button" className="w-full rounded-xl border border-white/10 p-3 text-left" onClick={()=>setSpatialChat(false)}>‹ Building plan</button>{inlineAssistant}</div>
    </div>} /></div>;
}

function DesktopMore({ modules, active }: { modules: typeof FACILITY_MODULES; active?: string }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => setPosition(null), [pathname]);
  useEffect(() => {
    if (!position) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !panel.current?.contains(target)) setPosition(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setPosition(null); trigger.current?.focus(); }
    };
    const resize = () => setPosition(null);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", resize);
    };
  }, [position]);
  useEffect(() => { if (position) panel.current?.querySelector("a")?.focus(); }, [position]);
  return <>
    <button ref={trigger} className="fcp-more-trigger" type="button" title="More" aria-label="More workspaces" aria-expanded={Boolean(position)} aria-controls="facility-more-panel" onClick={() => {
      if (position) { setPosition(null); return; }
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const height = Math.min(modules.length * 44 + 12, Math.max(0, window.innerHeight - 16), 396);
      setPosition({ left: Math.min(rect.right + 9, window.innerWidth - 224), top: Math.max(8, Math.min(rect.top, window.innerHeight - height - 8)) });
    }}><Ellipsis size={20}/></button>
    {position && <div ref={panel} id="facility-more-panel" aria-label="Additional workspaces" className="fcp-more-panel" style={position} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== trigger.current) setPosition(null);
    }}>{modules.map(item => {
      const Icon = facilityWorkspaceIcon(item.key);
      return <Link key={item.key} href={item.href} aria-current={active === item.key ? "page" : undefined} onClick={() => { setPosition(null); trigger.current?.focus(); }}><Icon size={18}/><span>{item.label}</span></Link>;
    })}</div>}
  </>;
}

function Preview({ context, modules, workspace, children, inlineAssistant }: {
  context: ReturnType<typeof useContextStore.getState>["context"];
  modules: typeof FACILITY_MODULES;
  workspace?: Workspace;
  children?: ReactNode;
  inlineAssistant: ReactNode;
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
  const rechecking = useContextStore(state => state.switching || state.loading);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [sectionHost, setSectionHost] = useState<HTMLDivElement | null>(null);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const viewport = window.matchMedia("(max-width:1023px)");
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
  const moreWorkspaces = modules.filter(item => !prime.includes(item.key) && item.key !== "facility-administration");
  const workspaceLinks = (compact = false) => <nav aria-label="Facility workspaces" className={compact ? "fcp-icons" : "fcp-domains"}>
    <Link href={path} onClick={() => setNavOpen(false)} aria-current={pathname === path ? "page" : undefined} title="Home" aria-label="Home"><House size={20}/>{!compact && "Home"}</Link>
    {prime.flatMap(key => modules.filter(item => item.key === key)).map(item => {
      const Icon = facilityWorkspaceIcon(item.key);
      return <Link key={item.key} href={item.href} onClick={() => setNavOpen(false)} title={item.label} aria-label={item.label} aria-current={currentModule?.key === item.key ? "page" : undefined}><Icon size={20}/>{!compact && item.label}</Link>;
    })}
    {moreWorkspaces.length > 0 && (compact ? <DesktopMore modules={moreWorkspaces} active={currentModule?.key} /> : <details><summary title="More workspaces"><Ellipsis size={20}/> More</summary><div>{moreWorkspaces.map(item => <Link key={item.key} href={item.href} onClick={() => setNavOpen(false)} aria-current={currentModule?.key === item.key ? "page" : undefined}>{item.label}</Link>)}</div></details>)}
  </nav>;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const sevenDaysAgo = new Date(today);
  sevenDaysAgo.setDate(today.getDate() - 7);
  const historyGroups = ["Today", "Previous 7 days", "Earlier"].map(label => ({ label, items: [] as typeof threads }));
  if (!workspace && ready) for (const thread of threads) {
    if (!(thread.title ?? "").toLowerCase().includes(search.trim().toLowerCase())) continue;
    const timestamp = thread.updated_at ? Date.parse(thread.updated_at) : NaN;
    const group = timestamp >= today.getTime() ? 0 : timestamp >= sevenDaysAgo.getTime() ? 1 : 2;
    historyGroups[group].items.push(thread);
  }
  const historyPanel = <><button className="fcp-new" type="button" disabled={!ready || busy} onClick={() => open(null)}><Plus size={18}/> New conversation</button>
    <h2>Conversations</h2>
    <label className="fcp-history-search"><Search size={15} aria-hidden="true"/><input aria-label="Search conversations" placeholder="Search conversations" value={search} onChange={event => setSearch(event.target.value)}/></label>
    <div className="fcp-history-groups">{historyGroups.some(group => group.items.length) ? historyGroups.map(({ label, items }) => items.length ? <section key={label}><h3>{label}</h3>{items.map(item => <button type="button" key={item.id} disabled={busy} className="fcp-thread" aria-current={item.id === threadId ? "true" : undefined} onClick={() => open(item.id)}>{item.title || "Conversation"}</button>)}</section> : null) : <p>{!ready ? "Verifying facility context…" : search.trim() ? "No matching conversations." : "No conversations for this facility."}</p>}</div>
  </>;
  const user = useSessionStore(state => state.user);
  const name = user?.full_name?.trim() || user?.username?.trim() || user?.email?.trim() || "Facility Operator";
  const avatar = [user?.avatar_url, user?.profile_image_url].find(value => value && /^https:\/\//i.test(value)) || "";
  const [failedAvatar, setFailedAvatar] = useState("");
  const [confirmLogout, setConfirmLogout] = useState(false);
  const shellRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node;
      shellRef.current?.querySelectorAll<HTMLDetailsElement>("details.fcp-account[open]").forEach(menu => {
        if (!menu.contains(target)) { menu.open = false; setConfirmLogout(false); }
      });
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  const estateName = context?.estate?.name?.trim() || (context ? "Verified facility" : "Facility unavailable");
  const closeDisclosure = (element: HTMLDetailsElement) => {
    element.open = false;
    element.querySelector("summary")?.focus();
  };
  const accountMenu = <details className="fcp-account" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) { event.currentTarget.open = false; setConfirmLogout(false); }
  }} onKeyDown={event => {
    if (event.key === "Escape") { event.stopPropagation(); closeDisclosure(event.currentTarget); setConfirmLogout(false); }
  }}>
    <summary aria-label="Account and settings" title="Account and settings"><span className="fcp-avatar">
      {avatar && avatar !== failedAvatar ? <Image src={avatar} width={32} height={32} alt="" unoptimized onError={() => setFailedAvatar(avatar)} /> : name.split(/\s+/).slice(0,2).map(word => word[0]).join("").toUpperCase()}
    </span><span className="fcp-account-mobile">{name}<small>Settings</small></span></summary>
    <div className="fcp-account-menu"><strong>{name}</strong><small>My account</small>
      <label className="fcp-account-appearance">Appearance<select aria-label="Appearance" value={theme} onChange={event => selectTheme(event.target.value as Appearance)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label><Link href="/account" onClick={event => { const menu = event.currentTarget.closest("details"); if (menu) menu.open = false; setNavOpen(false); }}><Settings size={15}/> Settings</Link>
      {confirmLogout ? <div className="fcp-account-confirm"><p>Log out of Oyi?</p><button type="button" onClick={() => setConfirmLogout(false)}>Cancel</button><button type="button" onClick={() => void signOut()}>Log out</button></div> :
        <button type="button" aria-label="Sign out" onClick={() => setConfirmLogout(true)}><LogOut size={15}/> Log out</button>}
    </div>
  </details>;
  const estatePicker = <details className="fcp-estate-picker" onKeyDown={event => {
    if (event.key === "Escape") { event.stopPropagation(); closeDisclosure(event.currentTarget); }
  }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}>
    <summary aria-label="Current facility location"><span>{estateName}</span><ChevronDown size={14}/></summary>
    <div><strong>Facility location</strong>{context ? <><p className="fcp-estate-selected"><Building2 size={17}/>{estateName}<Check size={15} aria-label="Current facility"/></p><small>Only your verified facility is available. Switching is not enabled.</small></> : <p>No verified facility available.</p>}</div>
  </details>;
  const securityWorkspace = workspace === "security-access";
  const showWorkspaceDock = Boolean(workspace && context && hasFacilityAssistantDock(pathname));
  const securityChild = securityWorkspace
    ? pathname === "/traffic" ? "Visitors & gates"
      : pathname === "/environment" ? "Environment"
        : pathname === "/cameras" || pathname.startsWith("/cameras/") ? "Cameras" : null
    : null;
  const securityBack = (mobileBar = false) => <Link href="/security-access" className={mobileBar ? "fcp-security-back fcp-security-back-mobile" : "fcp-security-back"} aria-label="Back to Security & Access" onClick={() => setNavOpen(false)}>
    <ArrowLeft size={16} aria-hidden="true" /><span>Security &amp; Access</span>
  </Link>;
  const hasSections = securityWorkspace || workspace === "messages" || ["assets", "maintenance", "traffic-mobility", "wallets", "environment-sensors", "community", "automation", "facility-administration"].includes(workspace || "") && pathname === currentModule?.href;
  const sectionLabel = workspace === "messages" ? "Messages" : currentModule && modules.some(item => item.key === currentModule.key) ? (currentModule.key === "security-access" ? "Security & Access" : currentModule.key === "facility-administration" ? "Facility Administration" : currentModule.label) : "Workspace";
  const utilitiesModule = currentModule?.key === "utilities" && modules.some(item => item.key === "utilities");
  const alternate = currentModule?.key === "estate-structure" && modules.some(item => item.key === "estate-structure") ? ["/estate-structure?panel=occupancy", "Occupancy"] : null;
  const sections = <div className="fcp-contextual" data-security-level={securityWorkspace ? securityChild ? "section" : "overview" : undefined}>
    {securityChild && securityBack()}
    <h2>{securityChild || sectionLabel}</h2>
    {securityWorkspace && !securityChild && context && modules.some(item => item.key === "security-access") && <nav aria-label="Security & Access sections">
      <Link href="/security-access" aria-current={pathname === "/security-access" ? "page" : undefined} onClick={() => setNavOpen(false)}>Overview</Link>
      {(hasPermission(user, "visitors.manage") || hasPermission(user, "estates.read")) && <Link href="/traffic" aria-current={pathname === "/traffic" ? "page" : undefined} onClick={() => setNavOpen(false)}>Visitors &amp; gates <ChevronRight size={14} aria-hidden="true" /></Link>}
      {hasPermission(user, "cameras.view") && <Link href="/cameras" aria-current={pathname === "/cameras" ? "page" : undefined} onClick={() => setNavOpen(false)}>Cameras <ChevronRight size={14} aria-hidden="true" /></Link>}
      {hasPermission(user, "devices.read") && <Link href="/environment" aria-current={pathname === "/environment" ? "page" : undefined} onClick={() => setNavOpen(false)}>Environment <ChevronRight size={14} aria-hidden="true" /></Link>}
    </nav>}
    {!utilitiesModule && !hasSections && currentModule && modules.some(item => item.key === currentModule.key) && <nav aria-label={sectionLabel + " sections"}><Link href={currentModule.href} onClick={() => setNavOpen(false)} aria-current={pathname === currentModule.href && !alternate?.[0].includes("?") ? "page" : undefined}>{currentModule.key==="estate-structure"?"Registry":"Overview"}</Link>
      {alternate && <Link href={alternate[0]} onClick={() => setNavOpen(false)} aria-current={pathname === alternate[0] ? "page" : undefined}>{alternate[1]}</Link>}</nav>}
    <div ref={setSectionHost} />
    {utilitiesModule && <nav aria-label="Utility operations">
      {pathname === "/water" && <Link href="/services" onClick={() => setNavOpen(false)}>Homes &amp; meters</Link>}
      {hasPermission(user, "devices.read") && <Link href="/water" aria-current={pathname === "/water" ? "page" : undefined} onClick={() => setNavOpen(false)}>Water operations</Link>}
    </nav>}
  </div>;
  return <section ref={shellRef} data-theme={theme} data-home={workspace ? undefined : "true"} data-workspace={workspace} data-oyi-dock={showWorkspaceDock ? "true" : undefined} className={workspace ? "fcp fcp-workspace" : "fcp"} onKeyDown={event => { if (event.key === "Escape") setNavOpen(false); }}>
    <aside className="fcp-rail"><ConsumerIdentityOrb /><button type="button" aria-label={workspace ? "Toggle workspace sections" : "Toggle conversations"} aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16" style={{transform: historyOpen ? undefined : "translateX(6px)"}}/></svg></button>{workspaceLinks(true)}{accountMenu}</aside>
    {historyOpen && (!workspace || !mobile) && <aside className="fcp-history" aria-label={workspace ? "Workspace sections" : "Conversation history"}>{workspace ? sections : <div className="fcp-history-stack">{historyPanel}{context && <p className="fcp-history-location">{estateName}</p>}</div>}</aside>}
    <div className="fcp-main" inert={navOpen}>
      <header><button ref={menuRef} className="fcp-menu" type="button" aria-label="Open menu" aria-expanded={navOpen} onClick={() => setNavOpen(true)}><Menu size={21}/></button><span className="fcp-brand"><strong>Oyi</strong><small className="sr-only">Facility Operations</small></span>{estatePicker}
      <div className="fcp-header-actions">{(workspace || context) && <ShellTopbar actionsOnly scoped={!workspace} />}{!workspace && !historyOpen && !mobile && <button className="fcp-header-new" type="button" aria-label="New conversation" disabled={!ready || busy} onClick={() => open(null)}><Plus size={20}/></button>}</div></header>
      {workspace ? <FacilityShellProvider openMenu={() => setNavOpen(true)}>
        <main className="fcp-workspace-content">{securityChild && securityBack(true)}<FacilitySectionTarget.Provider value={{ host: sectionHost, mobile, closeMenu: () => setNavOpen(false) }}>{children}</FacilitySectionTarget.Provider></main>
        {showWorkspaceDock && <FacilityAssistantSheet dock />}
      </FacilityShellProvider> : context ? inlineAssistant : <div className="fcp-intro" role="status"><p>Facility chat requires verified facility context.</p><button type="button" className="fcp-context-recheck" disabled={rechecking} onClick={() => void useContextStore.getState().refresh()}>Recheck facility access</button></div>}
    </div>
    {!workspace && context && <><WorkflowDetailDrawerHost /><InfrastructureDetailDrawerHost /></>}
    {navOpen && <div className="fcp-drawer-wrap"><button className="fcp-backdrop" aria-label="Close menu" onClick={() => setNavOpen(false)}/><aside ref={drawerRef} className="fcp-drawer" role="dialog" aria-modal="true" aria-label="Facility navigation" onKeyDown={(event) => {
      if (event.key !== "Tab") return;
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input, summary")].filter(item => item.getClientRects().length);
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1]?.focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    }}><button aria-label="Close menu" type="button" onClick={() => setNavOpen(false)}><X size={20}/></button>{workspaceLinks()}{workspace ? mobile && sections : historyPanel}<div className="fcp-drawer-location">{estatePicker}</div>{accountMenu}</aside></div>}
  </section>;
}
