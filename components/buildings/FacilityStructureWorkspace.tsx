"use client";

import { facilityMessageUnread } from "@/lib/facilityMessageUnread";

import { homeConversation, homeConversationLink } from "@/lib/facilityInboxScope";
import { useFacilityMessageInbox } from "@/services/useFacilityMessageInbox";
import type { ThreadLite } from "@/services/messagesService";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, Building2, ChevronDown, ChevronRight, CircleGauge, DoorOpen, EllipsisVertical,
  Droplets, Home, HousePlug, KeyRound, Layers3, Pencil, Plus, RefreshCw,
  Flame, MessageSquare, Phone, Search, ShieldCheck, UserPlus, Users, Wifi, X, Zap,
} from "lucide-react";
import { useSessionStore } from "@/store/useSessionStore";
import { hasPermission } from "@/lib/oyiFoundation";
import Button from "@/components/ui/Button";
import OisDrawer from "@/components/ois/OisDrawer";
import { facilityService, type EstateBuildingRow, type EstateStructureResponse, type HomeInviteRow, type HomeMembershipRow } from "@/services/facilityService";
import styles from "./FacilityStructureWorkspace.module.css";

type HomeRecord = {
  id: string; estate_id?: string; building_id?: string | null; name?: string; unit?: string | null;
  block?: string | null; floor?: string | number | null; description?: string | null; type?: string | null;
  resident_id?: string | null; resident_name?: string | null; primary_resident_name?: string | null;
  occupancy_status?: string | null; member_count?: number; active_member_count?: number;
  pending_invite_count?: number; expired_invite_count?: number; invited_member_count?: number; suspended_member_count?: number; room_count?: number; device_count?: number;
  electricity_meter?: string | null; water_meter?: string | null; internet_id?: string | null; gate_code?: string | null;
  service_bindings?: Record<string, Record<string, any>>;
};

type RoomRecord = { id: string; name: string; type?: string | null; floor?: number | null };
type WorkspacePanel = { kind: "occupancy" } | { kind: "access" | "rooms"; home: HomeRecord };
type ResidentOption = { id: string; label: string; meta: string; photo?: string | null };
type ContextRead = "loading" | "available" | "unavailable";
function Identity({ name, photo }: { name?: string | null; photo?: string | null }) {
  const [failed, setFailed] = useState(false);
  const safePhoto = photo && (/^https:\/\//i.test(photo) || /^\/(?!\/)/.test(photo)) ? photo : null;
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  return <span aria-hidden="true" className={styles.identity} data-home-identity>
    {safePhoto && !failed ? <img src={safePhoto} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}/> : initials || <Home className="size-4"/>}
  </span>;
}
function occupancyLabel(home: HomeRecord, verified: boolean) {
  if (!verified) return "Occupancy unavailable";
  return ({ occupied: "Occupied", vacant: "Vacant", pending_activation: "Pending activation" } as Record<string, string>)[low(home.occupancy_status)] || "Occupancy unavailable";
}
function primaryMember(members: HomeMembershipRow[], assignedId?: string | null) {
  const active = members.filter(member => member.status === "active");
  return active.find(member => member.users?.id === assignedId) || active.find(member => member.role === "owner") || active[0];
}
function UtilityState({ label, binding, legacy, sourceReady, icon: Icon }: { label: string; binding?: Record<string, unknown>; legacy?: string | null; sourceReady: boolean; icon: typeof Zap }) {
  const reference = String(binding?.meter_id || binding?.account_ref || legacy || "").trim();
  const status = String(binding?.status || "").trim();
  const note = status ? status.replaceAll("_", " ") : binding?.linked === true ? "Linked" : reference ? "Reference on file" : sourceReady ? "Not configured" : "Source unavailable";
  return <div className={styles.utility}><Icon className="size-4 shrink-0"/><div className="min-w-0"><b>{label}</b><span>{note}{reference ? ` · ••••${(reference.length > 4 ? reference.slice(-4) : "")}` : ""}</span></div></div>;
}
type FormState = {
  name: string; building_id: string; unit: string; block: string; description: string; resident_id: string;
  electricity_meter: string; electricity_kct: string; electricity_kctn: string; water_meter: string;
  gas_id: string; internet_id: string; gate_code: string; provider: string; tariff_profile: string; billing_profile: string;
};

const emptyForm: FormState = { name: "", building_id: "", unit: "", block: "", description: "", resident_id: "", electricity_meter: "", electricity_kct: "", electricity_kctn: "", water_meter: "", gas_id: "", internet_id: "", gate_code: "", provider: "", tariff_profile: "", billing_profile: "" };

function low(value: unknown) { return String(value || "").toLowerCase(); }
function occupied(home: HomeRecord) { return low(home.occupancy_status) === "occupied"; }
function invitationState(invite: HomeInviteRow) { return low(invite.lifecycle_status || invite.status || "pending"); }
function floorLabel(home: HomeRecord) {
  const value = home.floor ?? home.block;
  return String(value ?? "").trim();
}
function formFromHome(home: HomeRecord): FormState {
  return {
    name: String(home.name || ""), building_id: String(home.building_id || ""), unit: String(home.unit || ""),
    block: String(home.block || home.floor || ""), description: String(home.description || ""), resident_id: String(home.resident_id || ""),
    electricity_meter: String(home.electricity_meter || ""),
    electricity_kct: String(home.service_bindings?.utility_token?.kct || ""),
    electricity_kctn: String(home.service_bindings?.utility_token?.kctn || ""),
    water_meter: String(home.water_meter || ""),
    gas_id: String(home.service_bindings?.gas_service?.account_ref || home.service_bindings?.gas_service?.meter_id || ""),
    internet_id: String(home.internet_id || ""), gate_code: String(home.gate_code || ""),
    provider: String(home.service_bindings?.utility_token?.provider || home.service_bindings?.water_service?.provider || home.service_bindings?.internet_service?.provider || ""),
    tariff_profile: String(home.service_bindings?.utility_token?.tariff_profile || home.service_bindings?.water_service?.tariff_profile || home.service_bindings?.internet_service?.tariff_profile || ""),
    billing_profile: String(home.service_bindings?.utility_token?.billing_profile || home.service_bindings?.water_service?.billing_profile || home.service_bindings?.internet_service?.billing_profile || ""),
  };
}
function serviceBindings(form: FormState) {
  const common = { provider: form.provider.trim() || undefined, tariff_profile: form.tariff_profile.trim() || undefined, billing_profile: form.billing_profile.trim() || undefined };
  return {
    utility_token: { ...common, account_ref: form.electricity_meter.trim() || undefined, meter_id: form.electricity_meter.trim() || undefined, kct: form.electricity_kct.trim() || undefined, kctn: form.electricity_kctn.trim() || undefined },
    water_service: { ...common, account_ref: form.water_meter.trim() || undefined, meter_id: form.water_meter.trim() || undefined },
    gas_service: { ...common, account_ref: form.gas_id.trim() || undefined, meter_id: form.gas_id.trim() || undefined },
    internet_service: { ...common, account_ref: form.internet_id.trim() || undefined }, service_charge: common, other_facility_fees: common,
  };
}

function Metric({ icon, label, value, detail }: { icon: React.ReactNode; label: string; value: React.ReactNode; detail: string }) {
  return <div className={styles.metric}><p>{icon}{label}</p><b>{value}</b><small>{detail}</small></div>;
}

function HomeMessageShortcut({ thread }: { thread: ThreadLite }) {
  const counts = facilityMessageUnread(thread);
  const unread = counts.total;
  const label = counts.missed > 0 ? `Open resident conversation (${unread} unread, ${counts.missed} missed ${counts.missed === 1 ? "call" : "calls"})` :
    unread > 0 ? `Open resident conversation (${unread} unread)` : "Open resident conversation";
  return <Link prefetch={false} href={homeConversationLink(thread)} title={label} aria-label={label} className={`relative ${styles.iconButton}`}>
    <MessageSquare className="size-4"/>
    {unread > 0 ? <span aria-hidden="true" data-home-message-unread className="absolute right-0.5 top-0.5 size-2 rounded-full bg-emerald-500"/> : null}
  </Link>;
}

function HomeVoiceShortcut({ thread }: { thread: ThreadLite }) {
  if (process.env.NEXT_PUBLIC_OYI_STANDARD_THREAD_VOICE !== "true") return null;
  return <Link prefetch={false} href={homeConversationLink(thread)} title="Open resident call controls"
    aria-label="Open resident call controls" className={styles.iconButton}><Phone className="size-4"/></Link>;
}

function HomeSummary({ home, rooms, members, roomRead, memberRead, sources, canViewUtilities, canReadMessages, actorId, conversation, onManageAccess, onManageRooms }: {
  home: HomeRecord; rooms: RoomRecord[]; members: HomeMembershipRow[]; roomRead?: ContextRead; memberRead?: ContextRead;
  sources: Record<string, string>; canViewUtilities: boolean; canReadMessages: boolean; actorId?: string; conversation?: ThreadLite | null; onManageAccess: () => void; onManageRooms: () => void;
}) {
  const primary = memberRead === "available" ? primaryMember(members, home.resident_id) : undefined;
  const resident = primary?.users?.full_name || primary?.users?.username || home.primary_resident_name || home.resident_name;
  const memberCount = memberRead === "available" ? members.filter(member => member.status === "active").length : sources.memberships === "available" ? home.active_member_count : undefined;
  const roomCount = roomRead === "available" ? rooms.length : sources.rooms === "available" ? home.room_count : undefined;
  const photo = primary?.users?.profile_image_url || primary?.users?.avatar_url;
  const contact = canReadMessages && primary?.users?.id && primary.users.id !== actorId ? primary.users.id : null;
  const services = [
    [Zap, "Power / electricity", "utility_token", home.electricity_meter],
    [Droplets, "Water", "water_service", home.water_meter],
    [Wifi, "Internet", "internet_service", home.internet_id],
    [Flame, "Gas", "gas_service", null],
  ] as const;
  return <div className="space-y-3 border-t border-[var(--line)] bg-[var(--panel)] p-3 sm:p-4" data-home-detail>
    {home.description ? <p className="text-sm text-[var(--muted)]">{home.description}</p> : null}
    <div className="flex flex-wrap items-center gap-2">
      <Identity key={photo || resident || home.id} photo={photo} name={resident}/>
      <div className="min-w-0 flex-1"><p className="text-sm font-medium">{resident || (memberRead === "available" && !memberCount ? "No active resident" : "Resident details unavailable")}</p><p className="text-xs text-[var(--muted)]">{memberCount == null ? "Membership count unavailable" : `${memberCount} active member${memberCount === 1 ? "" : "s"}`}{primary?.role ? ` · ${primary.role}` : ""}</p></div>
      {contact ? <div className="flex items-center gap-1" aria-label="Resident communication">
        {conversation?.peer?.id === contact ? <HomeMessageShortcut thread={conversation}/> : <Link href="/messages" title="Open Messages" aria-label="Open Messages" className={styles.iconButton}><MessageSquare className="size-4"/></Link>}
        {conversation?.peer?.id === contact ? <HomeVoiceShortcut thread={conversation}/> : null}
      </div> : null}
      <button type="button" onClick={onManageAccess} className={styles.quiet}>Manage Access</button>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">Utilities & meters</h4>{canViewUtilities ? <Link href={`/services?home_id=${encodeURIComponent(home.id)}`} className={styles.textLink}>Open Utilities</Link> : null}</div>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {services.map(([Icon, label, key, legacy]) => <UtilityState key={key} icon={Icon} label={label} binding={home.service_bindings?.[key]} legacy={legacy} sourceReady={sources.service_accounts === "available"}/>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
      <p className="text-xs text-[var(--muted)]">{roomCount == null ? "Rooms unavailable" : `${roomCount} rooms`} · {sources.devices === "available" && home.device_count != null ? `${home.device_count} assigned devices` : "Device count unavailable"} · {home.gate_code ? "Gate access configured" : "No gate access recorded"}</p>
      <button type="button" onClick={onManageRooms} className={styles.quiet}>View Rooms</button>
    </div>
  </div>;
}

function OccupancyList({ homes, onOpenAccess }: { homes: HomeRecord[]; onOpenAccess: (home: HomeRecord) => void }) {
  const [filter, setFilter] = useState("all");
  const rows = filter === "all" ? homes : homes.filter(home => low(home.occupancy_status) === filter);
  return <div className="space-y-3" data-occupancy-list>
    <label className={styles.formField}><span>Show homes</span><select value={filter} onChange={event => setFilter(event.target.value)}>
      <option value="all">All homes</option><option value="occupied">Occupied</option><option value="vacant">Vacant</option><option value="pending_activation">Pending activation</option>
    </select></label>
    <ul className={styles.occupancyList}>
      {rows.map(home => <li key={home.id}>
        <Identity/>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><b className="break-words text-sm">{home.name || home.unit || "Unnamed home"}</b>
            <span className={styles.occupancyStatus} data-occupied={occupied(home)}>{occupancyLabel(home, true)}</span>
          </div>
          <p className="mt-1 text-xs text-[var(--muted)]">{[home.unit && home.unit !== home.name ? `Unit ${home.unit}` : null, floorLabel(home) ? `Floor / block ${floorLabel(home)}` : null].filter(Boolean).join(" · ") || "No floor or unit recorded"}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">{home.active_member_count ?? "—"} active · {home.invited_member_count ?? "—"} invited · {home.suspended_member_count ?? "—"} suspended</p>
        </div>
        <button type="button" onClick={() => onOpenAccess(home)} className={styles.quiet}>Review access</button>
      </li>)}
    </ul>
    {!rows.length ? <p className="px-1 py-4 text-sm text-[var(--muted)]">{homes.length ? "No homes match this status." : "No homes have been registered."}</p> : null}
  </div>;
}

function ContextPanel({ panel, homes, rooms, members, invites, loading, unavailable, verifiedOccupancy, estateId, canManage, onClose, onOpenAccess, onInvite, onRooms }: { panel: WorkspacePanel; homes: HomeRecord[]; rooms: RoomRecord[]; members: HomeMembershipRow[]; invites: HomeInviteRow[]; loading: boolean; unavailable: boolean; verifiedOccupancy: boolean; estateId: string; canManage: boolean; onClose: () => void; onOpenAccess: (home: HomeRecord) => void; onInvite: () => void; onRooms: (home: HomeRecord) => void }) {
  const title = panel.kind === "occupancy" ? "Occupancy" : panel.kind === "access" ? `${panel.home.name || "Home"} access` : `${panel.home.name || "Home"} rooms`;
  return <OisDrawer appearance="workspace" open onClose={onClose} title={title} subtitle={panel.kind === "occupancy" ? "Based on active home memberships, not physical presence." : "Manage records for this home."}>
    <div role="dialog" aria-label={title} className="text-[var(--ink)]">
      {loading ? <p role="status" className="py-12 text-center text-sm text-[var(--muted)]">Loading records…</p> : null}
      {panel.kind === "occupancy" && verifiedOccupancy ? <OccupancyList homes={homes} onOpenAccess={onOpenAccess}/> : null}
      {unavailable ? <p role="status" className="py-8 text-sm text-[var(--muted)]">These records are unavailable right now.</p> : null}
      {!loading && !unavailable && panel.kind === "access" ? <div className="space-y-4"><div className="flex items-center justify-between"><div><h3 className="text-xs font-semibold uppercase tracking-[.1em] text-[var(--muted)]">Current members</h3><p className="mt-1 text-xs text-[var(--muted)]">Roles and status use the existing Home membership contract.</p></div>{canManage ? <Button className="h-8 rounded-md px-3 text-xs" onClick={onInvite}><UserPlus className="mr-1.5 h-3 w-3"/>Invite Resident</Button> : null}</div><div className="space-y-1.5">{members.map(member => <article key={member.id} className="flex items-center gap-3 rounded-md border border-[var(--line)] px-3 py-2.5"><Identity name={member.users?.full_name || member.users?.username} photo={member.status === "active" ? member.users?.profile_image_url || member.users?.avatar_url : null}/><span className="min-w-0 flex-1"><b className="block truncate text-xs font-medium text-[var(--ink)]">{member.users?.full_name || member.users?.username || member.users?.email || "Resident"}</b><small className="block truncate text-xs text-[var(--muted)]">{member.users?.email || "Contact unavailable"}</small></span><span className="text-right"><b className="block text-xs capitalize text-[var(--ink)]">{member.role}</b><small className={`capitalize ${member.status === "active" ? "text-[var(--ois-status-stable)]" : "text-[var(--ois-status-warning)]"}`}>{member.status}</small></span></article>)}{!members.length ? <p className="rounded-md border border-[var(--line)] py-8 text-center text-xs text-[var(--muted)]">No current members.</p> : null}</div><h3 className="pt-1 text-xs font-semibold uppercase tracking-[.1em] text-[var(--muted)]">Resident invitations</h3><div className="space-y-1.5">{invites.map(invite => <article key={invite.id} className="flex items-center gap-3 rounded-md border border-[var(--line)] px-3 py-2.5"><UserPlus className="h-4 w-4 text-[var(--ois-status-warning)]"/><span className="min-w-0 flex-1"><b className="block truncate text-xs text-[var(--ink)]">{invite.invited_email || "Resident invitation"}</b><small className="text-xs capitalize text-[var(--muted)]">{invite.role || "resident"} · {invitationState(invite)}</small></span></article>)}{!invites.length ? <p className="text-xs text-[var(--muted)]">No invitations for this Home.</p> : null}</div><Link href={`/homes/${panel.home.id}/users`} className="inline-flex text-xs text-[var(--fcp-link)]">Open advanced member controls</Link></div> : null}
      {!loading && !unavailable && panel.kind === "rooms" ? <div><div className="flex items-center justify-between"><h3 className="text-xs font-semibold uppercase tracking-[.1em] text-[var(--muted)]">Rooms ({rooms.length})</h3><Link href={`/homes/${panel.home.id}/rooms?estateId=${encodeURIComponent(estateId)}`} className="text-xs text-[var(--fcp-link)]">Manage rooms</Link></div><div className="mt-3 grid gap-2 sm:grid-cols-2">{rooms.map(room => <article key={room.id} className="flex items-center gap-3 rounded-md border border-[var(--line)] p-3"><DoorOpen className="h-4 w-4 text-[var(--fcp-link)]"/><span><b className="block text-xs font-medium text-[var(--ink)]">{room.name}</b><small className="text-xs text-[var(--muted)]">{room.type || "Room"}{room.floor == null ? "" : ` · Floor ${room.floor}`}</small></span></article>)}{!rooms.length ? <p className="text-xs text-[var(--muted)]">No rooms configured.</p> : null}</div></div> : null}
    </div>
  </OisDrawer>;
}

function InviteResidentModal({ home, saving, error, onClose, onCreate }: { home: HomeRecord; saving: boolean; error: string | null; onClose: () => void; onCreate: (name: string, email: string, role: string) => void }) {
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [role, setRole] = useState("resident");
  const roles = [["owner", "Home Owner", "Full home access"], ["admin", "Access Lead", "Manage home access"], ["resident", "Resident", "Everyday access"], ["guest", "Guest", "Limited access"]];
  return <div className="fixed inset-0 z-[110] grid place-items-center bg-black/60 p-3 backdrop-blur-[5px]" role="dialog" aria-modal="true" aria-label="Invite Resident"><section className="w-full max-w-[520px] rounded-xl border border-[var(--line)] bg-[var(--card)] shadow-[0_28px_90px_rgba(0,0,0,.72)]"><header className="flex justify-between border-b border-[var(--line)] p-4"><div><h2 className="text-base font-semibold text-[var(--ink)]">Invite Resident</h2><p className="mt-1 text-xs text-[var(--muted)]">Create access for {home.name || "this Home"}.</p></div><button onClick={onClose} aria-label="Close invite"><X className="h-4 w-4 text-[var(--muted)]"/></button></header><div className="space-y-3 p-4">{error ? <p className="rounded-md bg-rose-500/10 p-2 text-xs text-[var(--ois-status-failed)]">{error}</p> : null}<label className="grid gap-1 text-xs text-[var(--muted)]">Resident name<input className="h-9 rounded-md border border-[var(--line)] bg-[var(--panel)] px-3 text-xs text-[var(--ink)] outline-none focus:border-sky-400/40" value={name} onChange={event => setName(event.target.value)}/></label><label className="grid gap-1 text-xs text-[var(--muted)]">Resident email<input type="email" className="h-9 rounded-md border border-[var(--line)] bg-[var(--panel)] px-3 text-xs text-[var(--ink)] outline-none focus:border-sky-400/40" value={email} onChange={event => setEmail(event.target.value)}/></label><div><p className="text-xs text-[var(--muted)]">Access role</p><div className="mt-1.5 grid grid-cols-2 gap-1.5">{roles.map(([value, label, hint]) => <button key={value} type="button" onClick={() => setRole(value)} className={`rounded-md border p-2 text-left ${role === value ? "border-sky-400/35 bg-sky-500/10" : "border-[var(--line)]"}`}><b className="block text-xs text-[var(--ink)]">{label}</b><small className="text-xs text-[var(--muted)]">{hint}</small></button>)}</div></div></div><footer className="flex justify-end gap-2 border-t border-[var(--line)] p-3"><Button variant="ghost" className="h-9 text-xs" onClick={onClose}>Cancel</Button><Button className="h-9 text-xs" disabled={saving || !name.trim() || !email.includes("@") } onClick={() => onCreate(name, email, role)}>{saving ? "Creating…" : "Create Invite"}</Button></footer></section></div>;
}

function HomeEditor({ home, buildings, residents, canAssign, form, saving, error, onChange, onClose, onSave }: { home: HomeRecord | null; buildings: EstateBuildingRow[]; residents: ResidentOption[]; canAssign: boolean; form: FormState; saving: boolean; error: string | null; onChange: (next: FormState) => void; onClose: () => void; onSave: () => void }) {
  const field = (key: keyof FormState, label: string, secret = false) => (
    <label className={styles.formField}><span>{label}</span>
      <input type={secret ? "password" : "text"} autoComplete={secret ? "new-password" : "off"} value={form[key]} required={key === "name"} onChange={event => onChange({ ...form, [key]: event.target.value })}/>
    </label>
  );
  return <div className="fixed inset-0 z-[100] grid place-items-center overflow-hidden bg-black/55 p-2 backdrop-blur-[5px] sm:p-5" role="dialog" aria-modal="true" aria-label={home ? "Edit Home" : "Add Home"}>
    <form onSubmit={event => { event.preventDefault(); if (!saving && form.name.trim()) onSave(); }} data-home-editor className="flex max-h-[calc(100dvh-16px)] w-full max-w-[610px] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] shadow-xl sm:max-h-[min(820px,calc(100dvh-40px))]">
      <header className="flex items-start justify-between gap-2 border-b border-[var(--line)] px-4 py-3.5 sm:px-5">
        <div><h2 className="text-base font-semibold">{home ? "Edit Home" : "Add Home / Unit"}</h2><p className="mt-1 text-sm text-[var(--muted)]">Set up the unit and resident. Open a section below for service and access details.</p></div>
        <button type="button" onClick={onClose} disabled={saving} aria-label="Close editor" className={styles.iconButton}><X className="size-4"/></button>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
        {error ? <p role="alert" className={styles.notice}>{error}</p> : null}
        <section aria-label="Home and resident">
          <h3 className="mb-2 text-sm font-semibold">Home & resident</h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {field("name", "Home / unit name")}
            <label className={styles.formField}><span>Building</span>
              <select value={form.building_id} onChange={event => onChange({ ...form, building_id: event.target.value })}>
                <option value="">Standalone / no building</option>{buildings.map(building => <option key={building.id} value={building.id}>{building.name}</option>)}
              </select>
            </label>
            {field("block", "Floor or block")}{field("unit", "Unit identifier")}
            <div className="sm:col-span-2"><label className={styles.formField}><span>Assigned resident</span>
              <select disabled={!canAssign || !residents.length} value={form.resident_id} onChange={event => onChange({ ...form, resident_id: event.target.value })}>
                <option value="">{!canAssign ? "Assignment unavailable for this role" : residents.length ? "Assign resident later" : "No residents available to select"}</option>
                {form.resident_id && !residents.some(resident => resident.id === form.resident_id) ? <option value={form.resident_id}>Current assignment retained</option> : null}
                {residents.map(resident => <option key={resident.id} value={resident.id}>{resident.label}{resident.meta ? ` · ${resident.meta}` : ""}</option>)}
              </select>
            </label></div>
            <div className="sm:col-span-2">{field("description", "Description (optional)")}</div>
          </div>
        </section>
        <details className={styles.editorSection}>
          <summary><Zap className="size-4"/><span><b>Utilities & meters</b><small>Power, water, internet and gas</small></span><ChevronDown className="size-4"/></summary>
          <div className="grid gap-2.5 p-3 sm:grid-cols-2">{field("electricity_meter", "Electricity meter ID")}{field("water_meter", "Water meter ID")}{field("internet_id", "Internet account / ID")}{field("gas_id", "Gas service ID")}</div>
        </details>
        <details className={styles.editorSection}>
          <summary><ShieldCheck className="size-4"/><span><b>Access & vending settings</b><small>Gate access and electricity configuration</small></span><ChevronDown className="size-4"/></summary>
          <div className="grid gap-2.5 p-3 sm:grid-cols-2">{field("gate_code", "Gate / access configuration", true)}{field("electricity_kct", "Electricity KCT", true)}{field("electricity_kctn", "Electricity KCTN", true)}</div>
        </details>
        <details className={styles.editorSection}>
          <summary><Layers3 className="size-4"/><span><b>Provider & billing</b><small>Provider, tariff and billing profile</small></span><ChevronDown className="size-4"/></summary>
          <div className="grid gap-2.5 p-3 sm:grid-cols-3">{field("provider", "Provider")}{field("tariff_profile", "Tariff profile")}{field("billing_profile", "Billing profile")}</div>
        </details>
      </div>
      <footer className="flex justify-end gap-2 border-t border-[var(--line)] bg-[var(--card)] px-4 py-3 sm:px-5">
        <Button variant="ghost" className={styles.cancelButton} disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={saving || !form.name.trim()}>{saving ? "Saving…" : home ? "Save Changes" : "Create Home"}</Button>
      </footer>
    </form>
  </div>;
}

export default function FacilityStructureWorkspace() {
  const searchParams = useSearchParams();
  const user = useSessionStore(state => state.user);
  const inbox = useFacilityMessageInbox(hasPermission(user, "community.read"));
  const canRegister = hasPermission(user, "homes.write");
  const canAssign = hasPermission(user, "staff.manage");
  const canViewUtilities = hasPermission(user, "estates.read") || hasPermission(user, "devices.read");
  const [data, setData] = useState<EstateStructureResponse | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(""); const [openBuildings, setOpenBuildings] = useState<Set<string>>(new Set());
  const [openFloors, setOpenFloors] = useState<Set<string>>(new Set()); const [openHome, setOpenHome] = useState<string | null>(null);
  const [rooms, setRooms] = useState<Record<string, RoomRecord[]>>({});
  const [contextRead, setContextRead] = useState<Record<string, { rooms: ContextRead; members: ContextRead }>>({});
  const readVersions = useRef(new Map<string, number>());
  const registryVersion = useRef(0);
  const [residents, setResidents] = useState<ResidentOption[]>([]); const [editorHome, setEditorHome] = useState<HomeRecord | null | undefined>(undefined);
  const [form, setForm] = useState<FormState>(emptyForm); const [saving, setSaving] = useState(false); const [editorError, setEditorError] = useState<string | null>(null);
  const [buildingModal, setBuildingModal] = useState(false); const [buildingName, setBuildingName] = useState(""); const [buildingFloors, setBuildingFloors] = useState("");
  const [panel, setPanel] = useState<WorkspacePanel | null>(null);
  const [membersByHome, setMembersByHome] = useState<Record<string, HomeMembershipRow[]>>({}); const [invitesByHome, setInvitesByHome] = useState<Record<string, HomeInviteRow[]>>({}); const [canManageByHome, setCanManageByHome] = useState<Record<string, boolean>>({});
  const [menuHome, setMenuHome] = useState<string | null>(null); const [inviteHome, setInviteHome] = useState<HomeRecord | null>(null);

  const load = useCallback(async () => {
    const version = ++registryVersion.current;
    setLoading(true); setError(null);
    try {
      const structure = await facilityService.estateStructure();
      if (!structure?.estate?.id || !Array.isArray(structure.homes) || !Array.isArray(structure.buildings)) throw new Error("Registry unavailable");
      if (version !== registryVersion.current) return;
      setData(structure);
      if (canAssign) {
        try {
          const response = await facilityService.listEstateUsers();
          if (response.estate_id !== structure.estate.id) { if (version === registryVersion.current) setResidents([]); return; }
          if (version !== registryVersion.current) return;
          setResidents((response.users || []).flatMap(row => row.users?.id ? [{
            id: row.users.id, label: row.users.full_name || row.users.username || row.users.email || "Resident",
            meta: row.users.email || row.role || "", photo: row.status === "active" ? row.users.avatar_url : null,
          }] : []));
        } catch { if (version === registryVersion.current) setResidents([]); }
      } else setResidents([]);
    } catch {
      if (version === registryVersion.current) setError("The building registry is unavailable. Use Refresh to try again.");
    } finally { if (version === registryVersion.current) setLoading(false); }
  }, [canAssign]);
  useEffect(() => {
    void load();
    const listener = (event: Event) => {
      const name = String((event as CustomEvent)?.detail?.event || "");
      if (/estate|building|home|room|resident|invite|access|service|device/.test(name)) void load();
    };
    window.addEventListener("facility:realtime-event", listener);
    return () => { ++registryVersion.current; window.removeEventListener("facility:realtime-event", listener); };
  }, [load]);
  // Home Registry consolidation -- the old standalone /occupancy page now
  // redirects here with ?panel=occupancy so it lands on the equivalent
  // canonical panel instead of a bare module root.
  useEffect(() => { if (searchParams?.get("panel") === "occupancy") setPanel({ kind: "occupancy" }); }, [searchParams]);

  const homes = (data?.homes || []) as HomeRecord[]; const buildings = data?.buildings || []; const summary = data?.summary;
  const visibleHomes = useMemo(() => { const needle = query.trim().toLowerCase(); return needle ? homes.filter(home => [home.name, home.unit, home.block, home.floor, home.description, buildings.find(building => building.id === home.building_id)?.name].some(value => low(value).includes(needle))) : homes; }, [homes, query, buildings]);
  const grouped = useMemo(() => buildings.map(building => ({ building, homes: visibleHomes.filter(home => String(home.building_id || "") === String(building.id)) })).filter(group => !query || low(group.building.name).includes(low(query)) || group.homes.length), [buildings, visibleHomes, query]);
  const standalone = visibleHomes.filter(home => !home.building_id || !buildings.some(building => String(building.id) === String(home.building_id)));
  const attention = useMemo(() => (data?.invitations || []).filter(invite => ["pending", "expired", "revoked"].includes(invitationState(invite)) || invite.delivery_status === "failed"), [data]);
  const sources = data?.sources || {};
  const occupancyReady = sources.memberships === "available";
  const attentionReady = occupancyReady && sources.invites === "available";
  const panelRead = panel?.kind === "rooms" ? contextRead[panel.home.id]?.rooms : panel?.kind === "access" ? contextRead[panel.home.id]?.members : undefined;

  const toggle = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, key: string) => setter(current => { const next = new Set(current); next.has(key) ? next.delete(key) : next.add(key); return next; });
  const loadHomeContext = async (home: HomeRecord) => {
    const version = (readVersions.current.get(home.id) || 0) + 1;
    readVersions.current.set(home.id, version);
    setContextRead(current => ({ ...current, [home.id]: { rooms: "loading", members: "loading" } }));
    const [roomRead, memberRead] = await Promise.allSettled([facilityService.listRooms(home.id), facilityService.listHomeUsers(home.id)]);
    if (version !== readVersions.current.get(home.id)) return;
    const roomData = roomRead.status === "fulfilled" && Array.isArray(roomRead.value.rooms) ? roomRead.value.rooms : null;
    const memberData = memberRead.status === "fulfilled" && memberRead.value.home_id === home.id && Array.isArray(memberRead.value.users) ? memberRead.value : null;
    setRooms(current => ({ ...current, [home.id]: roomData || [] }));
    setMembersByHome(current => ({ ...current, [home.id]: memberData?.users || [] }));
    setInvitesByHome(current => ({ ...current, [home.id]: memberData?.invites || [] }));
    setCanManageByHome(current => ({ ...current, [home.id]: Boolean(memberData?.can_manage) }));
    setContextRead(current => ({ ...current, [home.id]: { rooms: roomData ? "available" : "unavailable", members: memberData ? "available" : "unavailable" } }));
  };
  const openPanel = (next: WorkspacePanel) => { setPanel(next); setMenuHome(null); if (next.kind !== "occupancy") void loadHomeContext(next.home); };
  const createInvite = async (name: string, email: string, role: string) => { if (!inviteHome) return; setSaving(true); setEditorError(null); try { await facilityService.inviteHomeUser(inviteHome.id, { full_name: name, email, role, permissions: {} }); const target = inviteHome; setInviteHome(null); await loadHomeContext(target); setPanel({ kind: "access", home: target }); await load(); } catch (requestError: any) { setEditorError(requestError?.response?.data?.error || requestError?.message || "Unable to create invite."); } finally { setSaving(false); } };
  const openEditor = (home: HomeRecord | null, buildingId = "") => { if (!canRegister) return; setEditorHome(home); setForm(home ? formFromHome(home) : { ...emptyForm, building_id: buildingId }); setEditorError(null); };
  const saveHome = async () => { if (!canRegister || !data?.estate?.id) return; setSaving(true); setEditorError(null); const payload = { building_id: form.building_id || null, name: form.name.trim(), unit: form.unit.trim() || undefined, block: form.block.trim() || undefined, description: form.description.trim() || undefined, resident_id: form.resident_id || undefined, electricity_meter: form.electricity_meter.trim() || undefined, water_meter: form.water_meter.trim() || undefined, internet_id: form.internet_id.trim() || undefined, gate_code: form.gate_code.trim() || undefined, service_bindings: serviceBindings(form) }; try { if (editorHome?.id) await facilityService.updateHome(editorHome.id, payload); else await facilityService.createHome({ estate_id: data.estate.id, ...payload, building_id: form.building_id || undefined, type: "home" }); setEditorHome(undefined); await load(); } catch (requestError: any) { setEditorError(requestError?.response?.data?.error || "Unable to save this Home."); } finally { setSaving(false); } };
  const validFloorCount = !buildingFloors.trim() || (/^\d+$/.test(buildingFloors.trim()) && Number.isSafeInteger(Number(buildingFloors)));
  const addBuilding = async () => { if (!canRegister || !data?.estate?.id || !buildingName.trim() || !validFloorCount) return; setSaving(true); setEditorError(null); try { await facilityService.createBuilding({ estate_id: data.estate.id, name: buildingName.trim(), floors: buildingFloors ? Number(buildingFloors) : undefined }); setBuildingModal(false); setBuildingName(""); setBuildingFloors(""); await load(); } catch (requestError: any) { setEditorError(requestError?.response?.data?.error || "Unable to add this building."); } finally { setSaving(false); } };

  const renderHome = (home: HomeRecord) => {
    const expanded = openHome === home.id;
    const menuOpen = menuHome === home.id;
    const resident = residents.find(item => item.id === home.resident_id);
    const primary = contextRead[home.id]?.members === "available" ? primaryMember(membersByHome[home.id] || [], home.resident_id) : undefined;
    const residentId = primary?.users?.id || home.resident_id;
    const conversation = residentId !== user?.id && data?.estate?.id === user?.estate_id
      ? homeConversation(inbox, data?.estate?.id, home.id, residentId) : null;
    const photo = primary?.users?.profile_image_url || primary?.users?.avatar_url || resident?.photo;
    const name = primary?.users?.full_name || primary?.users?.username || resident?.label || home.primary_resident_name || home.resident_name;
    const toggleHome = () => { setOpenHome(expanded ? null : home.id); setMenuHome(null); if (!expanded) void loadHomeContext(home); };
    const location = [home.unit && home.unit !== home.name ? `Unit ${home.unit}` : null, floorLabel(home) ? `Floor / block ${floorLabel(home)}` : null].filter(Boolean).join(" · ");
    return <div key={home.id} data-home-row className={`${styles.homeNode} border border-[var(--line)] bg-[var(--card)]`}>
      <div className="flex items-center gap-2 px-2.5 py-2">
        <button type="button" onClick={toggleHome} aria-expanded={expanded} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <Identity key={photo || name || home.id} photo={photo} name={name}/>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-sm font-semibold">{home.name || home.unit || "Unnamed Home"}</b>
            <small className="block truncate text-xs text-[var(--muted)]">{[location, name].filter(Boolean).join(" · ") || home.type || "Standalone home"}</small>
          </span>
          <span className={styles.homeStatus} data-occupied={occupancyReady && occupied(home)}>{occupancyLabel(home, occupancyReady)}</span>
          {expanded ? <ChevronDown className="size-4 shrink-0"/> : <ChevronRight className="size-4 shrink-0"/>}
        </button>
        {conversation && !(expanded && primary?.users?.id === conversation.peer?.id) ? <><HomeMessageShortcut thread={conversation}/><HomeVoiceShortcut thread={conversation}/></> : null}
        <div className="relative">
          <button type="button" className={styles.iconButton} onClick={() => setMenuHome(menuOpen ? null : home.id)} aria-label={`More actions for ${home.name || "Home"}`} aria-expanded={menuOpen}><EllipsisVertical className="size-4"/></button>
          {menuOpen ? <div className={styles.homeMenu}>
            {canRegister ? <button onClick={() => { setMenuHome(null); openEditor(home); }}>Edit Home</button> : null}
            <button onClick={() => openPanel({ kind: "access", home })}>Manage Access</button>
            <button onClick={() => openPanel({ kind: "rooms", home })}>View Rooms</button>
            {canViewUtilities ? <Link href="/services">Open Utilities</Link> : null}
          </div> : null}
        </div>
      </div>
      {expanded ? <HomeSummary home={home} rooms={rooms[home.id] || []} members={membersByHome[home.id] || []} roomRead={contextRead[home.id]?.rooms} memberRead={contextRead[home.id]?.members} sources={sources} canViewUtilities={canViewUtilities} canReadMessages={hasPermission(user, "community.read")} actorId={user?.id} conversation={conversation} onManageAccess={() => openPanel({ kind: "access", home })} onManageRooms={() => openPanel({ kind: "rooms", home })}/> : null}
    </div>;
  };

  return <div className={`${styles.workspace} space-y-4 pb-4`} data-buildings-registry>
    <header className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-xl font-semibold tracking-tight">Buildings</h1><p className="mt-1 text-sm text-[var(--muted)]">Register buildings, organise homes and manage resident and utility assignments.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-label="Refresh" title="Refresh" className={styles.iconButton} onClick={() => void load()}><RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`}/></button>
        {canRegister ? <><button type="button" className={styles.quiet} disabled={!data || !!error} onClick={() => openEditor(null)}><Plus className="size-4"/>Add Home / Unit</button><Button disabled={!data || !!error} onClick={() => { setEditorError(null); setBuildingModal(true); }}><Plus className="mr-1.5 size-4"/>Add Building</Button></> : null}
      </div>
    </header>
    {error ? <p role="alert" className={styles.notice}>{error}</p> : null}
    {!data && loading ? <p role="status" className="text-sm text-[var(--muted)]">Loading the building registry…</p> : null}
    {data && !error ? <>
    <section className={styles.metrics} aria-label="Facility registry totals">
      <Metric icon={<Building2 className="size-4"/>} label="Buildings" value={summary?.buildings ?? buildings.length} detail="Registered"/>
      <Metric icon={<HousePlug className="size-4"/>} label="Homes / units" value={summary?.homes ?? homes.length} detail="Registered"/>
      <Metric icon={<Users className="size-4"/>} label="Occupied" value={occupancyReady ? summary?.occupied_homes ?? "—" : "—"} detail={occupancyReady ? "Active membership" : "Source unavailable"}/>
      <Metric icon={<Home className="size-4"/>} label="Vacant" value={occupancyReady ? summary?.vacant_homes ?? "—" : "—"} detail={occupancyReady ? "Vacant in registry" : "Source unavailable"}/>
    </section>
    <section className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_260px]"><div className={styles.surface}>
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold">Building & home registry</h2><p className="mt-1 text-xs text-[var(--muted)]">Buildings, floors and registered homes in {data.estate.name}.</p></div><button type="button" onClick={() => setPanel({ kind: "occupancy" })} className={styles.quiet}><CircleGauge className="size-4"/>Occupancy</button></div>
      <label className={styles.search}><Search className="size-4 shrink-0"/><input aria-label="Search the registry" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search buildings, floors or homes"/></label>
      <div className="mt-3 space-y-2">
      {grouped.map(({ building, homes: buildingHomes }) => { const open = openBuildings.has(building.id); const floorGroups = new Map<string, HomeRecord[]>(); const direct: HomeRecord[] = []; buildingHomes.forEach(home => { const floor = floorLabel(home); if (!floor) direct.push(home); else floorGroups.set(floor, [...(floorGroups.get(floor) || []), home]); }); const countOccupied = buildingHomes.filter(occupied).length; const issues = buildingHomes.reduce((sum, home) => sum + Number(home.pending_invite_count || 0) + Number(home.expired_invite_count || 0), 0); return <div key={building.id} data-building-row className="rounded-lg border border-[var(--line)] bg-[var(--panel)]"><button type="button" onClick={() => toggle(setOpenBuildings, building.id)} aria-expanded={open} className={styles.structureRow}><span className={styles.structureIdentity}><Building2 className="h-5 w-5 text-[var(--fcp-link)]"/><span className="min-w-0"><b className="block truncate text-xs text-[var(--ink)]">{building.name}</b><small className="text-xs text-[var(--muted)]">{[building.building_ref && building.building_ref !== building.name ? building.building_ref : null, building.floors != null ? `${building.floors} floors` : null, `${buildingHomes.length} homes`].filter(Boolean).join(" · ")}</small></span></span><span className={styles.structureMetric}><b className="text-[var(--ois-status-stable)]">{occupancyReady && buildingHomes.length ? `${Math.round(countOccupied / buildingHomes.length * 100)}%` : "—"}</b><small>occupied</small></span><span className={styles.structureMetric}><b>{buildingHomes.length}</b><small>units</small></span><span className={styles.structureMetric}><b className={issues ? "text-[var(--ois-status-warning)]" : ""}>{attentionReady ? issues : "—"}</b><small>issues</small></span>{open ? <ChevronDown className="h-4 w-4 text-[var(--muted)]"/> : <ChevronRight className="h-4 w-4 text-[var(--muted)]"/>}</button>{open ? <div className="space-y-2 border-t border-[var(--line)] p-2 sm:p-3">{[...floorGroups.entries()].map(([floor, floorHomes]) => { const floorKey = `${building.id}:${floor}`; const floorOpen = openFloors.has(floorKey); const floorOccupied = floorHomes.filter(occupied).length; const floorIssues = floorHomes.reduce((sum, home) => sum + Number(home.pending_invite_count || 0) + Number(home.expired_invite_count || 0), 0); return <div key={floorKey} data-floor-row className="rounded-lg border border-[var(--line)]"><button type="button" onClick={() => toggle(setOpenFloors, floorKey)} aria-expanded={floorOpen} className={styles.structureRow}><span className={styles.structureIdentity}><Layers3 className="h-4 w-4 text-[var(--fcp-link)]"/><span><b className="block text-xs font-medium text-[var(--ink)]">{/^floor/i.test(floor) ? floor : `Floor / block ${floor}`}</b><small className="text-xs text-[var(--muted)]">{floorHomes.length} units</small></span></span><span className={styles.structureMetric}><b className="text-[var(--ois-status-stable)]">{occupancyReady && floorHomes.length ? `${Math.round(floorOccupied / floorHomes.length * 100)}%` : "—"}</b><small>occupied</small></span><span className={styles.structureMetric}><b>{floorHomes.length}</b><small>units</small></span><span className={styles.structureMetric}><b className={floorIssues ? "text-[var(--ois-status-warning)]" : ""}>{attentionReady ? floorIssues : "—"}</b><small>issues</small></span>{floorOpen ? <ChevronDown className="h-4 w-4 text-[var(--muted)]"/> : <ChevronRight className="h-4 w-4 text-[var(--muted)]"/>}</button>{floorOpen ? <div className="space-y-2 border-t border-[var(--line)] p-2">{floorHomes.map(renderHome)}</div> : null}</div>; })}{direct.map(renderHome)}{!buildingHomes.length ? <p className="px-2 py-2 text-xs text-[var(--muted)]">{query ? "No homes match this search." : "No homes assigned to this building."}</p> : null}{canRegister ? <button type="button" className={styles.textLink} onClick={() => openEditor(null, building.id)}>+ Add home to this building</button> : null}</div> : null}</div>; })}
      {standalone.length ? <div className="rounded-md border border-[var(--line)] bg-[var(--panel)] p-1.5"><div className="flex items-center gap-2 px-2 py-1.5"><Home className="h-[15px] w-[15px] stroke-[1.6] text-[var(--fcp-link)]"/><span><b className="block text-xs font-medium text-[var(--ink)]">Standalone homes</b><small className="text-xs text-[var(--muted)]">Not assigned to a building</small></span></div><div className="space-y-1">{standalone.map(renderHome)}</div></div> : null}
      {!loading && !grouped.length && !standalone.length ? <p className="px-4 py-8 text-center text-sm text-[var(--muted)]">{query ? "No buildings or homes match your search." : "No buildings or homes have been registered yet."}</p> : null}
      </div></div>
      <aside className="space-y-3">
        <div className={styles.surface}><h2 className="text-sm font-semibold">Needs attention</h2><p className="mt-1 text-xs text-[var(--muted)]">Resident assignments and invitations.</p>
          {!attentionReady ? <p className="mt-3 text-xs text-[var(--muted)]">Some occupancy or invitation records are unavailable.</p> : null}
          <div className="mt-2 divide-y divide-[var(--line)]">
            {attention.slice(0, 5).map(invite => <Link key={invite.id} href={`/homes/${invite.home_id}/users`} className="flex items-center gap-2 py-2.5 text-xs"><AlertTriangle className="size-4 shrink-0 text-[var(--ois-status-warning)]"/><span className="min-w-0 flex-1"><b className="block truncate">{homes.find(home => home.id === invite.home_id)?.name || "Home invitation"}</b><small className="text-xs text-[var(--muted)]">{invitationState(invite)} · {invite.delivery_status || "delivery pending"}</small></span><ChevronRight className="size-4"/></Link>)}
            {occupancyReady && summary?.homes_without_residents ? <button className="block w-full py-2.5 text-left text-xs" type="button" onClick={() => setPanel({ kind: "occupancy" })}>{summary.homes_without_residents} homes without an active member →</button> : null}
            {attentionReady && !attention.length && !summary?.homes_without_residents ? <p className="text-xs text-[var(--muted)]">No assignment or invitation issues shown.</p> : null}
          </div>
        </div>
        <div className={styles.surface}><h2 className="text-sm font-semibold">Building services</h2><p className="mt-1 text-xs leading-5 text-[var(--muted)]">Manage power, water and other accounts in Utilities. Use Assets and Maintenance for mechanical, electrical and plumbing equipment and work orders.</p>
          <div className="mt-2 flex flex-wrap gap-2">{canViewUtilities ? <Link href="/services" className={styles.quiet}>Utilities</Link> : null}{hasPermission(user, "devices.read") ? <Link href="/hardware-devices" className={styles.quiet}>Assets</Link> : null}{hasPermission(user, "support.read") || hasPermission(user, "support.assign") ? <Link href="/maintenance" className={styles.quiet}>Maintenance</Link> : null}</div>
        </div>
      </aside>
    </section></> : null}
    {editorHome !== undefined ? <HomeEditor home={editorHome} buildings={buildings} residents={residents} canAssign={canAssign} form={form} saving={saving} error={editorError} onChange={setForm} onClose={() => setEditorHome(undefined)} onSave={() => void saveHome()}/> : null}
    {panel ? <ContextPanel panel={panel} homes={homes} rooms={panel.kind === "occupancy" ? [] : rooms[panel.home.id] || []} members={panel.kind === "access" ? membersByHome[panel.home.id] || [] : []} invites={panel.kind === "access" ? invitesByHome[panel.home.id] || [] : []} loading={panel.kind === "occupancy" ? loading && !data : panelRead === "loading"} unavailable={panel.kind === "occupancy" ? !occupancyReady && !loading : panelRead !== "available" && panelRead !== "loading"} verifiedOccupancy={occupancyReady} estateId={data?.estate?.id || ""} canManage={panel.kind === "access" ? Boolean(canManageByHome[panel.home.id]) : false} onClose={() => setPanel(null)} onOpenAccess={home => openPanel({ kind: "access", home })} onInvite={() => panel.kind === "access" && setInviteHome(panel.home)} onRooms={home => openPanel({ kind: "rooms", home })}/> : null}
    {inviteHome ? <InviteResidentModal home={inviteHome} saving={saving} error={editorError} onClose={() => { setInviteHome(null); setEditorError(null); }} onCreate={(name, email, role) => void createInvite(name, email, role)}/> : null}
    {buildingModal ? <div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-4 backdrop-blur-[5px]" role="dialog" aria-modal="true" aria-label="Add Building"><div className="w-full max-w-md rounded-xl border border-[var(--line)] bg-[var(--card)] p-5 shadow-[0_28px_90px_rgba(0,0,0,.72)]"><div className="flex justify-between"><div><h2 className="text-base font-semibold text-[var(--ink)]">Add Building</h2><p className="mt-1 text-xs text-[var(--muted)]">Register a building before assigning homes or units.</p></div><button aria-label="Close building registration" onClick={() => setBuildingModal(false)}><X className="h-5 w-5 text-[var(--muted)]"/></button></div><div className="mt-5 grid gap-3"><input value={buildingName} onChange={event => setBuildingName(event.target.value)} aria-label="Building name" placeholder="Building name" className="min-h-11 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 text-sm text-[var(--ink)] outline-none"/><input value={buildingFloors} onChange={event => setBuildingFloors(event.target.value)} inputMode="numeric" aria-label="Number of floors" placeholder="Number of floors (optional)" className="min-h-11 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 text-sm text-[var(--ink)] outline-none"/>{!validFloorCount ? <p className={styles.notice}>Enter a whole number of floors.</p> : null}{editorError ? <p role="alert" className={styles.notice}>{editorError}</p> : null}<div className="flex justify-end gap-2"><Button variant="ghost" className={styles.cancelButton} onClick={() => setBuildingModal(false)}>Cancel</Button><Button onClick={() => void addBuilding()} disabled={saving || !buildingName.trim() || !validFloorCount}>Add Building</Button></div></div></div></div> : null}
  </div>;
}
