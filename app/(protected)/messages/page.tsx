"use client";

// OYI Facility -- Final Messages + Buildings/Home Registry consolidation
// pass. Messages is rebuilt against the real, already-shipped 1:1 direct
// messaging system (Ochiga-backend's dm_threads/dm_messages/
// dm_thread_members, src/controllers/messagesController.ts, mounted at
// /messages) -- no new messaging backend was created. Real-time delivery
// reuses the existing Socket.IO "dm:new" event (already emitted server-
// side to every thread member's `user:${id}` room, which this client
// already joins on connect) -- see services/facilityRealtime.ts.
//
// Genuinely NOT supported, and intentionally not faked:
//  - Group/team channels. dm_threads.kind allows 'group' at the schema
//    level, but no backend route creates one -- only 1:1 direct threads
//    are creatable. "Facility Team" here means a 1:1 conversation with a
//    real facility-role team member, not a shared channel.
//  - Conversation assignment ("assigned to Utilities Team"). No
//    assignee/team field exists on dm_threads. Omitted, not simulated.
//  - Voice/video calling. Audited Ochiga-backend's telephony stack in
//    full: Twilio has zero configured credentials, and more fundamentally
//    there is no HTTP route a frontend can call to place a resident call
//    at all (Backend's internal voice-dispatch pipeline is only invoked by
//    internal Oyi AI/automation/goal machinery). The call control stays
//    visible (matching the approved reference) but permanently disabled
//    with an honest tooltip -- never wired to a fake success path.
import { facilityMessageUnread } from "@/lib/facilityMessageUnread";

import { useFacilityStandardVoice } from "@/components/messages/useFacilityStandardVoice";
import { exactFacilityInboxThread, isMaintenanceInboxThread, isSecurityInboxThread, parseFacilityInboxRoute, verifiedMaintenanceInboxContext, type InboxShortcut } from "@/lib/facilityInboxScope";
import { groupPersonInbox, combinePersonMessages, isFacilityRole, type InboxCategory as Category } from "@/lib/facilityPersonInbox";
import { FACILITY_INBOX_CHANGED, useFacilityMessageInbox } from "@/services/useFacilityMessageInbox";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import FacilitySectionSlot from "@/components/shell/FacilitySectionSlot";
import "./inbox.css";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  ChevronRight,
  Droplets,
  FileText,
  Flame,
  Image as ImageIcon,
  Info,
  MessageSquare,
  MoreVertical,
  Paperclip,
  Phone,
  Plus,
  Radio,
  Search,
  Send,
  ShieldAlert,
  Smile,
  Wifi,
  Wrench,
  Zap,
} from "lucide-react";
import OisCard from "@/components/ois/OisCard";
import OisDrawer from "@/components/ois/OisDrawer";
import OisStatusBadge, { type OisStatus } from "@/components/ois/OisStatusBadge";
import Topbar from "@/components/shell/Topbar";
import Button from "@/components/ui/Button";
import messagesService, { type MessageLite, type ModerationReport, type ResidentLite, type ThreadLite } from "@/services/messagesService";
import { facilityService } from "@/services/facilityService";
import { maintenanceService, type MaintenanceItem } from "@/services/maintenanceService";
import { communityService, type CommunityPost } from "@/services/communityService";
import { hasPermission } from "@/lib/oyiFoundation";
import { messageAvatarUrls } from "@/lib/messageAvatar";
import { useSessionStore } from "@/store/useSessionStore";

const CATEGORIES: Array<{ key: Category; label: string }> = [
  { key: "all", label: "All Messages" },
  { key: "residents", label: "Residents" },
  { key: "facility_team", label: "Facility Team" },
  { key: "maintenance", label: "Maintenance" },
  { key: "security", label: "Security" },
];

function nameOf(peer: any) {
  return peer?.full_name || peer?.username || peer?.email || "Facility user";
}
function initials(name: string) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "U";
  return parts.length === 1 ? parts[0].slice(0, 1).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
function timeLabel(value?: string | null) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function relativeLabel(value?: string | null) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const minutes = Math.round((Date.now() - d.getTime()) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString([], { month: "short", day: "2-digit" });
}
function dayLabel(value?: string | null) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, today)) return "Today";
  if (sameDay(d, yesterday)) return "Yesterday";
  return d.toLocaleDateString([], { month: "long", day: "numeric", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}
function occupancyTone(status?: string | null): OisStatus {
  const value = String(status || "").toLowerCase();
  if (value === "occupied") return "stable";
  if (value === "vacant") return "unavailable";
  if (value === "pending_activation") return "pending";
  return "unavailable";
}
function serviceState(home: any, key: string): { label: string; tone: OisStatus } {
  const service = home?.service_bindings?.[key] || {};
  const status = String(service.status || "").toLowerCase();
  if (status === "interruption_reported" || status === "outage") return { label: "Interruption reported", tone: "warning" };
  if (status) return { label: status.replace(/_/g, " "), tone: "stable" };
  if (service.provider || service.account_ref || service.meter_id) return { label: "Active", tone: "stable" };
  return { label: "Not configured", tone: "unavailable" };
}
function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

const QUICK_EMOJI = ["👍", "🙏", "✅", "⚠️", "🔧", "💧", "⚡", "🙌"];

function Avatar({ peer, compact = false }: { peer?: ResidentLite | null; compact?: boolean }) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = messageAvatarUrls(peer).find(url => !failed.includes(url));
  return (
    <span aria-hidden="true" className={`relative inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--fm-line)] bg-sky-500/15 text-[11px] font-semibold text-[var(--fm-link)] ${compact ? "h-7 w-7" : "h-9 w-9"}`}>
      {initials(nameOf(peer))}
      {src ? <img src={src} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full rounded-full object-cover" onError={() => setFailed(current => current.includes(src) ? current : [...current, src])}/> : null}
      {!compact && peer?.is_online ? <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--fm-card)] bg-emerald-400" /> : null}
    </span>
  );
}

export default function FacilityMessagesPage() {
  const { user } = useSessionStore() as any;
  const [estateId, setEstateId] = useState<string | null>(null);
  const [homes, setHomes] = useState<any[]>([]);
  const [residents, setResidents] = useState<ResidentLite[]>([]);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [announcements, setAnnouncements] = useState<CommunityPost[]>([]);
  const [maintenanceItems, setMaintenanceItems] = useState<MaintenanceItem[]>([]);

  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const activeThreadRef = useRef<string | null>(null);
  const [activePersonKey, setActivePersonKey] = useState<string | null>(null);
  const [replyConfirmed, setReplyConfirmed] = useState(false);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const threadVersion = useRef(0);
  const [reportsAvailable, setReportsAvailable] = useState(false);
  const [messages, setMessages] = useState<MessageLite[]>([]);
  const [category, setCategory] = useState<Category>(()=>["security","security_operator"].includes(String(user?.role||"").toLowerCase())?"security":["maintenance_operator","maintenance"].includes(String(user?.role||"").toLowerCase())?"maintenance":"all");
  const [search, setSearch] = useState("");
  const [residentFocus, setResidentFocus] = useState<string | null>(null);
  const [shortcut, setShortcut] = useState<InboxShortcut | null>(null);
  useEffect(() => {
    // A local filter of the authorized inbox. Do not open a new thread,
    // send a message, or treat the URL as authority to read a home.
    function readShortcut(value:string) {
      const {shortcut:target,residentFocus:focus}=parseFacilityInboxRoute(value);
      setShortcut(target);
      setResidentFocus(focus);
    }
    const pending=(event:Event)=>{const value=(event as CustomEvent)?.detail;if(typeof value==="string")readShortcut(value);};
    readShortcut(window.location.search);
    window.addEventListener("facility:open-standard-voice-thread",pending);
    return ()=>window.removeEventListener("facility:open-standard-voice-thread",pending);
  }, []);
  function clearResidentFocus() {
    const url = new URL(window.location.href);
    url.searchParams.delete("resident");
    window.history.replaceState(null, "", url);
    setResidentFocus(null);
  }
  const [compose, setCompose] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const [newMessageOpen, setNewMessageOpen] = useState(false);
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  const [announceTitle, setAnnounceTitle] = useState("");
  const [announceBody, setAnnounceBody] = useState("");
  const [announceSaving, setAnnounceSaving] = useState(false);
  const [reportTarget, setReportTarget] = useState<MessageLite | null>(null);
  const [reportReason, setReportReason] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const securityOnly = ["security","security_operator"].includes(String(user?.role||"").toLowerCase()) && hasPermission(user,"visitors.manage");
  const maintenanceOnly = ["maintenance","maintenance_operator"].includes(String(user?.role||"").toLowerCase()) && hasPermission(user,"support.read");
  const canRead = hasPermission(user, "community.read") || securityOnly || maintenanceOnly;
  const threads = useFacilityMessageInbox(canRead);
  const canWrite = hasPermission(user, "community.write");
  const canModerate = hasPermission(user, "community.moderate") || hasPermission(user, "support.assign");
  const canAnnounce = hasPermission(user, "community.manage_announcements") || hasPermission(user, "community.broadcast");

  const focusedThreads = useMemo(() =>
    residentFocus ? threads.filter(thread => thread.kind === "direct" && thread.peer?.id?.toLowerCase() === residentFocus) : threads,
  [threads, residentFocus]);
  const categoryGroups = useMemo(() => groupPersonInbox(focusedThreads, user?.estate_id, category), [focusedThreads, user?.estate_id, category]);
  const filteredGroups = useMemo(() => groupPersonInbox(focusedThreads, user?.estate_id, category, search), [focusedThreads, user?.estate_id, category, search]);
  const allGroups = useMemo(() => groupPersonInbox(threads, user?.estate_id, "all"), [threads, user?.estate_id]);
  const activeGroup = categoryGroups.find(group => group.key === activePersonKey);
  const activeThread = useMemo(() => threads.find((t) => t.id === activeThreadId) || null, [threads, activeThreadId]);
  const viewThreads = activePersonKey ? (activeGroup?.threads || []) : (activeThread ? [activeThread] : []);
  const viewIds = JSON.stringify(viewThreads.map(t => t.id).sort());
  const replyReady = Boolean(activeThread && viewThreads.some(t => t.id === activeThread.id) &&
    (!activePersonKey || (viewThreads.length === 1 || replyConfirmed)));
  const viewThreadRef = useRef(viewIds);
  viewThreadRef.current = viewIds;
  const scopeRef = useRef({ actor: user?.id, estate: user?.estate_id });
  scopeRef.current = { actor: user?.id, estate: user?.estate_id };
  function contextLabel(thread: ThreadLite) {
    const home = homes.find(h => h.id === thread.home_id);
    const context = verifiedMaintenanceInboxContext(thread);
    const domain = context ? `Maintenance · ${context.label}${context.historyOnly ? " · History only" : ""}` :
      isSecurityInboxThread(thread) ? (thread.shared_facility_thread ? "Resident / Security" : "Security") : "Conversation";
    return [home?.name || home?.unit || (thread.home_id ? "Home details unavailable" : ""), domain].filter(Boolean).join(" · ");
  }
  const activeHome = useMemo(() => homes.find((h) => String(h.id) === String(activeThread?.home_id)) || null, [homes, activeThread]);

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const overview = await facilityService.overview().catch(() => null);
      const id = String((overview as any)?.estate?.id || (overview as any)?.estate_id || user?.estate_id || "");
      setEstateId(id || null);
      const [people, reportRows, announcementRows, maintenanceRows, structure] = await Promise.all([
        canWrite ? messagesService.listResidents().catch(() => []) : Promise.resolve([]),
        canModerate ? messagesService.listReports("open", 80).catch(() => null) : Promise.resolve(null),
        id && !securityOnly && !maintenanceOnly ? communityService.listByEstate(id).catch(() => []) : Promise.resolve([]),
        securityOnly ? Promise.resolve([]) : maintenanceService.list().catch(() => []),
        securityOnly ? Promise.resolve(null) : facilityService.estateStructure().catch(() => null),
      ]);
      setResidents(Array.isArray(people) ? people : []);
      setReports(Array.isArray(reportRows) ? reportRows : []);
      setReportsAvailable(Array.isArray(reportRows));
      setAnnouncements((Array.isArray(announcementRows) ? announcementRows : []).filter((post) => String(post.category || "").toLowerCase() === "announcement"));
      setMaintenanceItems(Array.isArray(maintenanceRows) ? maintenanceRows : []);
      setHomes((structure as any)?.homes || []);
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || "Unable to load Messages.");
    } finally {
      setLoading(false);
    }
  }, [canRead, canWrite, canModerate, securityOnly, maintenanceOnly, user?.estate_id]);

  const selectThread = useCallback((threadId: string | null, personKey: string | null = null, confirmed = false) => {
    setActivePersonKey(personKey);
    setReplyConfirmed(confirmed);
    if (activeThreadRef.current !== threadId) {
      activeThreadRef.current = threadId;
      threadVersion.current++;
      setMessages([]);
      setCompose("");
      setMenuOpen(false);
      setEmojiOpen(false);
      setActiveThreadId(threadId);
    }
    setMobileDetailOpen(Boolean(threadId));
  }, []);

  useEffect(() => {
    if (!shortcut || user?.estate_id !== shortcut.estate) return;
    const exact=exactFacilityInboxThread(threads,shortcut);
    if (exact?.id === shortcut.thread) { selectThread(exact.id); setShortcut(null); }
  }, [shortcut, threads, selectThread, user?.estate_id]);

  const loadMessages = useCallback(async (threadId: string | null) => {
    if (!canRead || !threadId || activeThreadRef.current !== threadId) return;
    const ids: string[] = JSON.parse(viewIds);
    if (!ids.length || !ids.includes(threadId)) return;
    const version = ++threadVersion.current;
    const {actor, estate} = scopeRef.current;
    const stillActive = () => activeThreadRef.current === threadId && threadVersion.current === version &&
      viewThreadRef.current === viewIds && scopeRef.current.actor === actor && scopeRef.current.estate === estate;
    setMessagesLoading(true);
    try {
      const results = await Promise.allSettled(ids.map(async id => ({threadId:id, rows:await messagesService.listMessages(id)})));
      if (!stillActive()) return;
      const successful = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      setMessages(combinePersonMessages(successful));
      if (successful.length !== ids.length) setError("Some conversation history could not be loaded.");
      // Mark only messages obtained from their exact authorized thread.
      const reads = await Promise.all(successful.map(async ({threadId:id,rows}) => {
        const last = rows.filter(row => row.thread_id === id).at(-1);
        if (!last || !stillActive()) return null;
        return messagesService.markRead(id, last.id);
      }));
      if (!stillActive()) return;
      if (reads.some(read => read?.ok === true)) window.dispatchEvent(new Event(FACILITY_INBOX_CHANGED));
      if (reads.some(read => read && read.ok !== true)) setError("Conversation opened, but its unread state could not be updated.");
    } catch {
      if (stillActive()) setError("Unable to load or mark this conversation as read.");
    } finally {
      if (stillActive()) setMessagesLoading(false);
    }
  }, [canRead, viewIds, user?.estate_id, user?.id]);

  const activeMaintenanceContext = activeThread ? verifiedMaintenanceInboxContext(activeThread) : null;
  const isJobThread = activeThread?.kind === "maintenance" || activeThread?.context?.kind === "maintenance";
  const securityThread = activeThread?.category==="security" && activeThread?.shared_facility_thread!==true;
  const threadCanWrite = replyReady && (canWrite || (securityOnly && securityThread) || (maintenanceOnly && Boolean(activeMaintenanceContext))) && (!isJobThread || Boolean(activeMaintenanceContext && !activeMaintenanceContext.historyOnly));
  const threadCanAttach = threadCanWrite && !isJobThread && !securityThread;
  const jobVoiceAllowed = process.env.NEXT_PUBLIC_OYI_MAINTENANCE_VOICE === "true" && Boolean(activeMaintenanceContext && !activeMaintenanceContext.historyOnly);
  const standardVoice = useFacilityStandardVoice(activeThread, replyReady && canRead && !securityThread && (!isJobThread || jobVoiceAllowed), loadMessages);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setMessages([]); void loadMessages(activeThreadId); return () => { threadVersion.current++; }; }, [activeThreadId, loadMessages]);
  useEffect(() => { timelineRef.current?.scrollTo({ top: timelineRef.current.scrollHeight }); }, [messages]);

  useEffect(() => {
    if (!canRead) return;
    function onDm(event: Event) {
      const msg = (event as CustomEvent)?.detail as MessageLite | undefined;
      if (msg?.thread_id && (JSON.parse(viewThreadRef.current) as string[]).includes(msg.thread_id)) void loadMessages(activeThreadRef.current);
    }
    function onReconnect() { void loadMessages(activeThreadRef.current); }
    window.addEventListener("facility:dm-message", onDm);
    window.addEventListener("facility:realtime-connected", onReconnect);
    return () => {
      window.removeEventListener("facility:dm-message", onDm);
      window.removeEventListener("facility:realtime-connected", onReconnect);
    };
  }, [canRead, loadMessages]);

  const residentPeople = useMemo(() => residents.filter((r) => !isFacilityRole(r.role)), [residents]);
  const facilityPeople = useMemo(() => residents.filter((r) => isFacilityRole(r.role)), [residents]);

  const totalUnread = useMemo(() => threads.reduce((sum, t) => sum + facilityMessageUnread(t).total, 0), [threads]);
  const homeMaintenance = useMemo(() => {
    if (!activeThread?.home_id) return [];
    return maintenanceItems.filter((item) => String(item.home_id || "") === String(activeThread.home_id)).slice(0, 3);
  }, [maintenanceItems, activeThread]);

  function groupedMessages() {
    const groups: Array<{ day: string; items: MessageLite[] }> = [];
    for (const message of messages) {
      const day = dayLabel(message.created_at);
      const last = groups[groups.length - 1];
      if (last && last.day === day) last.items.push(message);
      else groups.push({ day, items: [message] });
    }
    return groups;
  }

  async function startDirect(peerId: string) {
    if (!canWrite) { setError("Permission required: community.write."); return; }
    const result: any = await messagesService.openDirect(peerId);
    if (result?.error) { setError(result.error); return; }
    setNewMessageOpen(false);
    await load();
    if (result?.thread?.id) selectThread(String(result.thread.id));
  }

  async function send() {
    if (!activeThreadId || !compose.trim() || !threadCanWrite) return;
    const body = compose.trim();
    setCompose("");
    setSending(true);
    const result: any = await messagesService.sendMessage(activeThreadId, body);
    setSending(false);
    if (result?.error) { if (activeThreadRef.current === activeThreadId) { setError(result.error); setCompose(body); } return; }
    await loadMessages(activeThreadId);
    await load();
  }

  async function sendAttachment(file: File, mediaType: "image" | "file") {
    if (!activeThreadId || !threadCanAttach) return;
    setError(null);
    try {
      const base64 = await readFileAsBase64(file);
      const uploaded = await messagesService.uploadMedia({ base64, mime: file.type || "application/octet-stream", filename: file.name, mediaType });
      if ((uploaded as any)?.error || !(uploaded as any)?.url) { setError((uploaded as any)?.error || "Unable to upload attachment."); return; }
      const result: any = await messagesService.sendMedia(activeThreadId, { url: (uploaded as any).url, mediaType, filename: file.name });
      if (result?.error) { setError(result.error); return; }
      await loadMessages(activeThreadId);
      await load();
    } catch (err: any) {
      setError(err?.message || "Unable to send attachment.");
    }
  }

  async function toggleArchive() {
    if (!activeThreadId || !replyReady) return;
    setMenuOpen(false);
    const result: any = await messagesService.setArchived(activeThreadId, true);
    if (result?.error) { setError(result.error); return; }
    setNotice("Conversation archived.");
    if (activeThreadRef.current === activeThreadId) selectThread(null);
    await load();
  }

  async function submitReport() {
    if (!reportTarget || !reportReason.trim()) return;
    try {
      const res = await (await import("@/services/api")).default.post(`/messages/message/${reportTarget.id}/report`, { reason: reportReason.trim() });
      if (res?.data?.ok) { setNotice("Message reported for review."); setReportTarget(null); setReportReason(""); }
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || "Unable to report this message.");
    }
  }

  async function createAnnouncement() {
    if (!estateId || !announceTitle.trim()) return;
    setAnnounceSaving(true);
    try {
      await communityService.createPost({ estateId, title: announceTitle.trim(), content: announceBody.trim() || null, category: "announcement" });
      setAnnounceTitle(""); setAnnounceBody(""); setAnnouncementsOpen(false);
      setNotice("Announcement posted.");
      await load();
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || "Unable to post announcement.");
    } finally {
      setAnnounceSaving(false);
    }
  }

  if (!canRead) {
    return (
      <div className="fm-inbox">
        <Topbar title="Messages" subtitle="Communication across your facility." />
        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-5 text-sm text-[var(--ois-status-warning)]">Permission required: community.read.</div>
      </div>
    );
  }

  return (
    <div className="fm-inbox">
      <Topbar title="Messages" subtitle="Communication across your facility." />

      {error ? <div role="alert" className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-[var(--fm-danger)]">{error}</div> : null}
      {notice ? <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-[var(--fm-stable)]">{notice}</div> : null}

      <div className="fm-toolbar">
        <div className="fm-status" aria-label="Inbox status">
          {loading ? <span>Loading inbox…</span> : <><span>{allGroups.length} conversations</span><span>{totalUnread} unread</span></>}
          {canModerate && reportsAvailable && reports.length > 0 ? <span className="fm-attention"><AlertTriangle size={14}/>{reports.length} open reports</span> : null}
        </div>
        <div className="fm-toolbar-actions">
          <Button onClick={() => setNewMessageOpen(true)} disabled={!canWrite} className="gap-2"><Plus className="h-4 w-4" />New Message</Button>
          <Button variant="secondary" onClick={() => setAnnouncementsOpen(true)} className="fm-neutral-action gap-2"><Radio className="h-4 w-4" />Announcements</Button>
        </div>
      </div>

      <section className="fm-panes" data-detail={mobileDetailOpen}>
        {/* LEFT -- inbox */}
        <OisCard className={"fm-inbox-pane"}>
          <div className="space-y-2.5 border-b border-[var(--fm-line)] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fm-muted)]" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search conversations" placeholder="Search conversations…" className="w-full rounded-lg border border-[var(--fm-line)] bg-[var(--fm-panel)] py-2 pl-8 pr-3 text-xs text-[var(--fm-ink)] outline-none placeholder:text-[var(--fm-muted)] focus:border-sky-400/40" />
            </div>
            {residentFocus ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--fm-line)] bg-[var(--fm-panel)] px-3 py-2 text-xs text-[var(--fm-ink)]">
              <span>Showing existing conversations with the selected resident</span>
              <button type="button" className="font-medium text-[var(--fm-link)]" onClick={clearResidentFocus}>Show all</button>
            </div> : null}
            <FacilitySectionSlot><nav className="fm-lanes" aria-label="Message filters">
              {CATEGORIES.map((item) => {
                const count = groupPersonInbox(focusedThreads, user?.estate_id, item.key).length;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={category === item.key}
                    onClick={() => {
                      setCategory(item.key);
                      selectThread(null);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition ${category === item.key ? "border-sky-400/35 bg-sky-500/10 text-[var(--fm-link)]" : "border-[var(--fm-line)] bg-[var(--fm-panel)] text-[var(--fm-muted)] hover:text-[var(--fm-ink)]"}`}
                  >
                    {item.label}<span className="text-[10px] text-[var(--fm-muted)]">{count}</span>
                  </button>
                );
              })}
            </nav></FacilitySectionSlot>
          </div>
          <div className="fm-list" aria-label="Conversations">
            {filteredGroups.map((group) => {
              const thread = group.latest;
              const maintenanceContext = verifiedMaintenanceInboxContext(thread);
              const unreadCount = {total: group.threads.reduce((sum,t) => sum + facilityMessageUnread(t).total, 0)};
              const unread = unreadCount.total > 0;
              return (
                <button
                  key={group.key}
                  type="button"
                  onClick={() => selectThread(String(thread.id), group.key)}
                  className={`flex w-full items-start gap-2.5 border-b border-[var(--fm-line)] px-3 py-2.5 text-left transition hover:bg-[var(--fm-panel)] ${activePersonKey === group.key || (!activePersonKey && group.threads.some(t => t.id === activeThreadId)) ? "bg-sky-500/[0.06]" : ""}`}
                >
                  <Avatar key={thread.peer?.id} peer={thread.peer} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <b className="truncate text-[12.5px] font-medium text-[var(--fm-ink)]">{nameOf(thread.peer)}</b>
                      <span className="shrink-0 text-[10px] text-[var(--fm-muted)]">{relativeLabel(thread.last_message_at)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      {maintenanceContext ? <span className="truncate text-[11px] font-medium text-[var(--fm-muted)]">
                        {maintenanceContext.label}{maintenanceContext.historyOnly ? " · History only" : ""}
                      </span> : null}
                      <span className="truncate text-[11px] text-[var(--fm-muted)]">{thread.last_message?.body || "No messages yet"}</span>
                      {unread ? <span className="grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-sky-700 px-1 text-[9px] font-semibold text-white">{unreadCount.total}</span> : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[9.5px] uppercase tracking-[0.06em] text-[var(--fm-muted)]">{group.threads.length > 1 ? Array.from(new Set(group.threads.map(t=>verifiedMaintenanceInboxContext(t) ? "Maintenance" : isSecurityInboxThread(t) ? "Security" : "Resident"))).join(" · ") : maintenanceContext ? "Maintenance" : isSecurityInboxThread(thread)?"Security":thread.peer?.role ? String(thread.peer.role).replace(/_/g, " ") : "Facility"}</span>
                  </span>
                </button>
              );
            })}
            {!filteredGroups.length ? <p className="p-6 text-center text-xs text-[var(--fm-muted)]">{loading ? "Loading conversations…" : residentFocus ? "No matching conversation is shown for this resident." : "No conversations in this lane."}</p> : null}
          </div>
        </OisCard>

        {/* CENTRE -- active conversation */}
        <OisCard className={"fm-thread-pane"}>
          {activeThread ? (
            <>
              <header className="flex items-center gap-2.5 border-b border-[var(--fm-line)] px-3.5 py-3">
                <button type="button" onClick={() => selectThread(null)} className="fm-back grid h-8 w-8 shrink-0 place-items-center rounded-md text-[var(--fm-muted)] hover:bg-[var(--fm-panel)]" aria-label="Back to conversations"><ArrowLeft className="h-4 w-4" /></button>
                <Avatar key={activeThread.peer?.id} peer={activeThread.peer} />
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-[13px] font-semibold text-[var(--fm-ink)]">{nameOf(activeThread.peer)}</b>
                  <p className="truncate text-[10.5px] text-[var(--fm-muted)]">{viewThreads.length > 1 ? `${new Set(viewThreads.map(t=>t.home_id).filter(Boolean)).size} linked homes · ` : activeHome ? `${activeHome.name || activeHome.unit || "Home"} · ` : ""}{activeThread.peer?.role ? String(activeThread.peer.role).replace(/_/g, " ") : "Resident"}</p>
                </div>
                <div className="flex items-center gap-1">
                  {standardVoice.button || <button type="button" disabled title="Voice calling isn't available yet -- no telephony route exists for resident/team calls" className="grid h-8 w-8 cursor-not-allowed place-items-center rounded-md text-[var(--fm-muted)]" aria-label="Call (unavailable)"><Phone className="h-4 w-4" /></button>}
                  {replyReady && activeThread.home_id ? (
                    <Link href="/estate-structure" title="View home" className="grid h-8 w-8 place-items-center rounded-md text-[var(--fm-muted)] hover:bg-[var(--fm-panel)] hover:text-[var(--fm-ink)]" aria-label="View home"><Building2 className="h-4 w-4" /></Link>
                  ) : null}
                  <div className="relative">
                    <button type="button" onClick={() => setMenuOpen((v) => !v)} title="More actions" className="grid h-8 w-8 place-items-center rounded-md text-[var(--fm-muted)] hover:bg-[var(--fm-panel)] hover:text-[var(--fm-ink)]" aria-label="More actions"><MoreVertical className="h-4 w-4" /></button>
                    {menuOpen ? (
                      <div className="absolute right-0 top-9 z-20 w-48 overflow-hidden rounded-lg border border-[var(--fm-line)] bg-[var(--fm-card)] py-1 shadow-xl">
                        {replyReady && activeThread.home_id ? <Link href="/estate-structure" onClick={() => setMenuOpen(false)} className="block px-3 py-1.5 text-left text-xs text-[var(--fm-ink)] hover:bg-[var(--fm-panel)]">View home</Link> : null}
                        <button type="button" onClick={() => void toggleArchive()} disabled={!replyReady} className="block w-full px-3 py-1.5 text-left text-xs text-[var(--fm-ink)] hover:bg-[var(--fm-panel)]">Archive selected thread</button>
                        <button type="button" onClick={() => { const last = messages[messages.length - 1]; if (last) { setReportTarget(last); setMenuOpen(false); } }} disabled={!messages.length} className="block w-full px-3 py-1.5 text-left text-xs text-[var(--fm-danger)] hover:bg-rose-500/10 disabled:opacity-40">Report latest message</button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </header>

              {viewThreads.length > 1 ? <div className="flex flex-wrap items-center gap-2 border-b border-[var(--fm-line)] px-3.5 py-2 text-xs text-[var(--fm-muted)]">
                <label htmlFor="reply-context">Reply or call in</label>
                <select id="reply-context" value={replyConfirmed ? activeThreadId || "" : ""} onChange={e=>{if(e.target.value && viewThreads.some(t=>t.id===e.target.value)) selectThread(e.target.value,activePersonKey,true);}}
                  className="min-w-0 flex-1 rounded-md border border-[var(--fm-line)] bg-[var(--fm-panel)] p-2 text-[var(--fm-ink)]">
                  <option value="" disabled>Choose home or request</option>
                  {viewThreads.map(t=><option key={t.id} value={t.id}>{contextLabel(t)}</option>)}
                </select>
                <span>All selected-category history is shown below.</span>
              </div> : null}
              {standardVoice.notice}
              <div ref={timelineRef} className="fm-timeline space-y-4 px-3.5 py-3.5">
                {groupedMessages().map((group) => (
                  <div key={group.day} className="space-y-2">
                    <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.08em] text-[var(--fm-muted)]"><span className="h-px flex-1 bg-[var(--fm-panel)]" />{group.day}<span className="h-px flex-1 bg-[var(--fm-panel)]" /></div>
                    {group.items.map((message) => {
                      const source = viewThreads.find(t=>t.id===message.thread_id);
                      if (!source) return null;
                      const context = viewThreads.length > 1 ? contextLabel(source) : null;
                      const call = message.metadata?.call;
                      if (message.message_type === "system_call" && message.sender_id === null && !message.is_hidden &&
                        call?.mode === "standard" && call.kind === "voice" &&
                        (source.kind==="direct" && !call.maintenanceRequestId && !call.assignmentId ||
                         source.kind==="maintenance" && source.context?.kind==="maintenance" &&
                         call.maintenanceRequestId===source.context.request_id && typeof call.assignmentId==="string" &&
                         /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(call.assignmentId))) {
                        const mine = call.callerId === user?.id;
                        const theirs = call.callerId === source.peer?.id;
                        const role = mine ? "justify-end" : theirs ? "justify-start" : "justify-center";
                        const outcome = call.outcome === "missed" ? (mine ? "No answer" : "Missed") :
                          call.outcome === "accepted" ? (mine ? "Answered" : "Received · Answered") :
                          call.outcome === "interrupted" ? "Failed · Connection interrupted" :
                          call.outcome === "declined" ? "Declined" : call.outcome === "cancelled" ? "Cancelled" : null;
                        const seconds = call.durationSeconds;
                        const duration = (mine || theirs) && call.outcome === "accepted" && typeof seconds === "number" &&
                          Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= 3600
                          ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : null;
                        return <div key={message.id} className={`flex ${role}`}><div className="flex items-center gap-2 rounded-xl bg-[var(--fm-panel)] px-3 py-2 text-xs">
                          <Phone className="h-3.5 w-3.5" aria-hidden="true"/><div><b>Voice call</b>{context ? <p className="text-[10px] opacity-70">{context}</p> : null}<p>{(mine||theirs)&&outcome ? outcome : message.body}{duration ? <> · <span aria-label={`Call duration ${duration}`}>{duration}</span></> : null}</p></div><time>{timeLabel(message.created_at)}</time>
                          {theirs&&call.outcome==="missed"&&source.id===activeThreadId&&replyReady&&standardVoice.canCall?<button type="button" className="min-h-10 px-1 underline" onClick={standardVoice.returnCall}>Return call</button>:null}
                        </div></div>;
                      }
                      const outgoing = String(message.sender_id || "") === String(user?.id || "");
                      const peer = source.peer;
                      const isDirectPeer = !outgoing && source.kind === "direct" && Boolean(peer?.id) && message.sender_id === peer?.id;
                      const mediaUrl = message.metadata?.media_url || null;
                      return (
                        <div key={message.id} className={`flex items-end gap-2 ${outgoing ? "justify-end" : "justify-start"}`}>
                          {isDirectPeer ? <Avatar key={peer?.id} peer={peer} compact /> : null}
                          <div className={`max-w-[75%] rounded-xl px-3 py-2 text-[12.5px] leading-5 ${outgoing ? "bg-sky-700 text-white" : "bg-[var(--fm-panel)] text-[var(--fm-ink)]"}`}>
                            {mediaUrl && message.message_type === "image" ? <img src={mediaUrl} alt={message.metadata?.filename || "attachment"} className="mb-1.5 max-h-56 rounded-lg object-cover" /> : null}
                            {mediaUrl && message.message_type === "file" ? <a href={mediaUrl} target="_blank" rel="noreferrer" className="mb-1.5 flex items-center gap-2 rounded-lg border border-[var(--fm-line)] bg-[var(--fm-panel)] px-2.5 py-2 text-[11px] underline"><FileText className="h-3.5 w-3.5 shrink-0" />{message.metadata?.filename || "Attachment"}</a> : null}
                            {context ? <p className="mb-1 text-[10px] font-medium opacity-70">{context}</p> : null}
                            {message.metadata?.oyi_security_route==="visitor_security_v1" && !message.is_hidden ? <p className="mb-1 text-[10px] font-medium opacity-70">Security · Visitor access</p> : null}
                            {message.body ? <p className={message.is_hidden ? "italic text-[var(--fm-muted)]" : ""}>{message.is_hidden ? "Message hidden by moderation." : message.body}</p> : null}
                            <span className={`mt-1 block text-right text-[9.5px] ${outgoing ? "text-sky-100/70" : "text-[var(--fm-muted)]"}`}>{timeLabel(message.created_at)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
                {!messages.length ? <p className="py-10 text-center text-xs text-[var(--fm-muted)]">{messagesLoading ? "Loading conversation history…" : "No messages in this conversation yet."}</p> : null}
              </div>

              <div className="fm-composer border-t border-[var(--fm-line)] p-3">
                <div className="fm-compose-row flex items-end gap-2">
                  <div className="flex gap-0.5">
                    {threadCanAttach ? <>
                    <button type="button" title="Attach file" onClick={() => fileInputRef.current?.click()} disabled={!threadCanWrite} className="grid h-9 w-9 place-items-center rounded-md text-[var(--fm-muted)] hover:bg-[var(--fm-panel)] hover:text-[var(--fm-ink)] disabled:opacity-40"><Paperclip className="h-4 w-4" /></button>
                    <button type="button" title="Attach image" onClick={() => imageInputRef.current?.click()} disabled={!threadCanWrite} className="grid h-9 w-9 place-items-center rounded-md text-[var(--fm-muted)] hover:bg-[var(--fm-panel)] hover:text-[var(--fm-ink)] disabled:opacity-40"><ImageIcon className="h-4 w-4" /></button>
                    </> : null}
                    <div className="relative">
                      <button type="button" title="Emoji" onClick={() => setEmojiOpen((v) => !v)} disabled={!threadCanWrite} className="grid h-9 w-9 place-items-center rounded-md text-[var(--fm-muted)] hover:bg-[var(--fm-panel)] hover:text-[var(--fm-ink)] disabled:opacity-40"><Smile className="h-4 w-4" /></button>
                      {emojiOpen && threadCanWrite ? (
                        <div className="absolute bottom-10 left-0 z-20 flex gap-1 rounded-lg border border-[var(--fm-line)] bg-[var(--fm-card)] p-1.5 shadow-xl">
                          {QUICK_EMOJI.map((emoji) => <button key={emoji} type="button" onClick={() => { setCompose((c) => c + emoji); setEmojiOpen(false); }} className="grid h-7 w-7 place-items-center rounded-md text-base hover:bg-[var(--fm-panel)]">{emoji}</button>)}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <textarea
                    value={compose}
                    onChange={(e) => setCompose(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
                    rows={1}
                    aria-label="Message"
                    placeholder={!replyReady ? "Choose a home or request to reply" : activeMaintenanceContext?.historyOnly ? "This maintenance conversation is history only" : threadCanWrite ? "Type your message…" : "Permission required: community.write"}
                    disabled={!threadCanWrite}
                    className="max-h-28 min-h-9 flex-1 resize-none rounded-lg border border-[var(--fm-line)] bg-[var(--fm-panel)] px-3 py-2 text-[12.5px] text-[var(--fm-ink)] outline-none placeholder:text-[var(--fm-muted)] focus:border-sky-400/40 disabled:opacity-50"
                  />
                  <Button onClick={() => void send()} disabled={!threadCanWrite || sending || !compose.trim()} className="h-9 gap-1.5 px-3"><Send className="h-3.5 w-3.5" />Send</Button>
                </div>
                <input ref={fileInputRef} type="file" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void sendAttachment(file, "file"); e.target.value = ""; }} />
                <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void sendAttachment(file, "image"); e.target.value = ""; }} />
              </div>
            </>
          ) : (
            <div className="grid flex-1 place-items-center p-8 text-center">
              <div>
                <MessageSquare className="mx-auto h-6 w-6 text-[var(--fm-muted)]" />
                <p className="mt-3 text-sm text-[var(--fm-muted)]">Select a conversation, or start a new one.</p>
              </div>
            </div>
          )}
        </OisCard>

        {/* RIGHT -- operational context */}
        <details className="fm-conversation-context"><summary>Conversation and contact details</summary><div className="space-y-3">
          {activeThread && replyReady ? (
            <>
              <OisCard className="p-3.5">
                <h3 className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--fm-ink)]"><Info className="h-3.5 w-3.5 text-[var(--fm-link)]" />Context</h3>
                <div className="mt-2.5 space-y-1.5 text-[11.5px]">
                  <div className="flex justify-between"><span className="text-[var(--fm-muted)]">Resident</span><span className="text-[var(--fm-ink)]">{nameOf(activeThread.peer)}</span></div>
                  {activeHome ? (
                    <>
                      <div className="flex justify-between"><span className="text-[var(--fm-muted)]">Home</span><span className="text-[var(--fm-ink)]">{activeHome.name || activeHome.unit || "—"}</span></div>
                      <div className="flex justify-between"><span className="text-[var(--fm-muted)]">Building / block</span><span className="text-[var(--fm-ink)]">{activeHome.block || "Property level"}</span></div>
                      <div className="flex justify-between"><span className="text-[var(--fm-muted)]">Occupancy</span><OisStatusBadge status={occupancyTone(activeHome.occupancy_status)} label={String(activeHome.occupancy_status || "Unavailable").replace(/_/g, " ")} /></div>
                    </>
                  ) : <p className="text-[10.5px] text-[var(--fm-muted)]">No Home is linked to this conversation.</p>}
                </div>
              </OisCard>

              {activeHome ? (
                <OisCard className="p-3.5">
                  <div className="flex items-center justify-between"><h3 className="text-[12px] font-semibold text-[var(--fm-ink)]">Active Services</h3></div>
                  <div className="mt-2.5 space-y-1.5">
                    {[[Zap, "Electricity", "utility_token"], [Droplets, "Water", "water_service"], [Wifi, "Internet", "internet_service"], [Flame, "Gas", "gas_service"]].map(([Icon, label, key]: any) => {
                      const state = serviceState(activeHome, key);
                      return <div key={label} className="flex items-center justify-between rounded-md border border-[var(--fm-line)] bg-[var(--fm-panel)] px-2.5 py-1.5"><span className="flex items-center gap-2 text-[11px] text-[var(--fm-ink)]"><Icon className="h-3.5 w-3.5 text-[var(--fm-link)]" />{label}</span><OisStatusBadge status={state.tone} label={state.label} /></div>;
                    })}
                  </div>
                </OisCard>
              ) : null}

              <OisCard className="p-3.5">
                <div className="flex items-center justify-between"><h3 className="text-[12px] font-semibold text-[var(--fm-ink)]">Recent Maintenance</h3><Link href="/maintenance" className="text-[10.5px] text-[var(--fm-link)] hover:text-[var(--fm-link)]">View all</Link></div>
                <div className="mt-2.5 space-y-1.5">
                  {homeMaintenance.map((item) => (
                    <Link key={item.id} href="/maintenance" className="block rounded-md border border-[var(--fm-line)] bg-[var(--fm-panel)] px-2.5 py-2 hover:bg-[var(--fm-panel)]">
                      <p className="truncate text-[11px] text-[var(--fm-ink)]">{item.title}</p>
                      <p className="mt-0.5 text-[10px] capitalize text-[var(--fm-muted)]">{String(item.status || "").replace(/_/g, " ")} · {relativeLabel(item.created_at)}</p>
                    </Link>
                  ))}
                  {!homeMaintenance.length ? <p className="text-[10.5px] text-[var(--fm-muted)]">{activeThread.home_id ? "No recent maintenance for this Home." : "No Home linked -- maintenance context unavailable."}</p> : null}
                </div>
              </OisCard>

              <OisCard className="p-3.5">
                <h3 className="text-[12px] font-semibold text-[var(--fm-ink)]">Quick Actions</h3>
                <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                  <Link href={activeThread.home_id ? `/maintenance?action=create&home_id=${encodeURIComponent(activeThread.home_id)}` : "/maintenance"} className="flex items-center gap-1.5 rounded-md border border-[var(--fm-line)] bg-[var(--fm-panel)] px-2 py-2 text-left text-[10.5px] text-[var(--fm-ink)] hover:bg-[var(--fm-panel)]"><Wrench className="h-3.5 w-3.5 text-[var(--fm-link)]" />Create Work Order</Link>
                  <Link href="/estate-structure" className="flex items-center gap-1.5 rounded-md border border-[var(--fm-line)] bg-[var(--fm-panel)] px-2 py-2 text-left text-[10.5px] text-[var(--fm-ink)] hover:bg-[var(--fm-panel)]"><Building2 className="h-3.5 w-3.5 text-[var(--fm-link)]" />View Home Profile</Link>
                  <Link href="/maintenance" className="flex items-center gap-1.5 rounded-md border border-[var(--fm-line)] bg-[var(--fm-panel)] px-2 py-2 text-left text-[10.5px] text-[var(--fm-ink)] hover:bg-[var(--fm-panel)]"><ClipboardIcon />View Maintenance</Link>
                  <button type="button" onClick={() => { const last = messages[messages.length - 1]; if (last) setReportTarget(last); }} disabled={!messages.length} className="flex items-center gap-1.5 rounded-md border border-[var(--fm-line)] bg-[var(--fm-panel)] px-2 py-2 text-left text-[10.5px] text-[var(--fm-danger)] hover:bg-rose-500/5 disabled:opacity-40"><ShieldAlert className="h-3.5 w-3.5" />Escalate</button>
                </div>
              </OisCard>
            </>
          ) : (
            <OisCard className="p-4 text-center text-xs text-[var(--fm-muted)]">Select a conversation to see operational context.</OisCard>
          )}
        </div></details>
      </section>

      {/* NEW MESSAGE */}
      <OisDrawer open={newMessageOpen} onClose={() => setNewMessageOpen(false)} title="New Message" subtitle="Start a direct conversation with a resident or Facility team member." width="md">
        <div className="space-y-4">
          {[["Residents", residentPeople], ["Facility Team", facilityPeople]].map(([label, list]: any) => (
            <div key={label}>
              <h4 className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--fm-muted)]">{label}</h4>
              <div className="mt-2 space-y-1">
                {(list as ResidentLite[]).map((person) => (
                  <button key={person.id} type="button" onClick={() => void startDirect(String(person.id))} disabled={!canWrite} className="flex w-full items-center gap-2.5 rounded-lg border border-[var(--fm-line)] px-2.5 py-2 text-left hover:bg-[var(--fm-panel)] disabled:opacity-40">
                    <Avatar key={person.id} peer={person} />
                    <span className="min-w-0 flex-1"><b className="block truncate text-[12px] text-[var(--fm-ink)]">{nameOf(person)}</b><span className="block truncate text-[10.5px] text-[var(--fm-muted)]">{person.role ? String(person.role).replace(/_/g, " ") : "Resident"}</span></span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--fm-muted)]" />
                  </button>
                ))}
                {!list.length ? <p className="text-[11px] text-[var(--fm-muted)]">No one in this lane.</p> : null}
              </div>
            </div>
          ))}
        </div>
      </OisDrawer>

      {/* ANNOUNCEMENTS -- canonical Community capability, not a second backend */}
      <OisDrawer open={announcementsOpen} onClose={() => setAnnouncementsOpen(false)} title="Announcements" subtitle="Posted through the canonical Community announcements capability." width="md" footer={canAnnounce ? (
        <div className="w-full space-y-2">
          <input value={announceTitle} onChange={(e) => setAnnounceTitle(e.target.value)} placeholder="Announcement title" className="w-full rounded-lg border border-[var(--fm-line)] bg-[var(--fm-panel)] px-3 py-2 text-sm text-[var(--fm-ink)] outline-none focus:border-sky-400/40" />
          <textarea value={announceBody} onChange={(e) => setAnnounceBody(e.target.value)} rows={3} placeholder="Announcement details" className="w-full rounded-lg border border-[var(--fm-line)] bg-[var(--fm-panel)] px-3 py-2 text-sm text-[var(--fm-ink)] outline-none focus:border-sky-400/40" />
          <Button className="w-full" disabled={!announceTitle.trim() || announceSaving} onClick={() => void createAnnouncement()}>{announceSaving ? "Posting…" : "Post Announcement"}</Button>
        </div>
      ) : null}>
        <div className="space-y-2">
          {announcements.map((post) => (
            <OisCard key={post.id} variant="evidence" className="p-3">
              <p className="text-[12.5px] font-medium text-[var(--fm-ink)]">{post.title}</p>
              {post.content ? <p className="mt-1 text-[11.5px] leading-5 text-[var(--fm-muted)]">{post.content}</p> : null}
              <p className="mt-2 text-[10px] text-[var(--fm-muted)]">{post.author_name || post.created_by_name || "Facility"} · {relativeLabel(post.created_at)}</p>
            </OisCard>
          ))}
          {!announcements.length ? <p className="py-8 text-center text-xs text-[var(--fm-muted)]">No announcements posted yet.</p> : null}
          {!canAnnounce ? <p className="rounded-lg border border-dashed border-[var(--fm-line)] p-3 text-center text-[11px] text-[var(--fm-muted)]">Permission required to post: community.manage_announcements.</p> : null}
        </div>
      </OisDrawer>

      {/* REPORT MESSAGE -- real moderation capability */}
      <OisDrawer open={Boolean(reportTarget)} onClose={() => { setReportTarget(null); setReportReason(""); }} title="Report message" subtitle={reportTarget?.body ? `"${reportTarget.body.slice(0, 80)}"` : undefined} width="sm" footer={<Button className="w-full" disabled={!reportReason.trim()} onClick={() => void submitReport()}>Submit report</Button>}>
        <textarea value={reportReason} onChange={(e) => setReportReason(e.target.value)} rows={4} placeholder="Reason for reporting this message" className="w-full rounded-lg border border-[var(--fm-line)] bg-[var(--fm-panel)] px-3 py-2 text-sm text-[var(--fm-ink)] outline-none focus:border-sky-400/40" />
      </OisDrawer>
    </div>
  );
}

function ClipboardIcon() {
  return <FileText className="h-3.5 w-3.5 text-[var(--fm-link)]" />;
}
