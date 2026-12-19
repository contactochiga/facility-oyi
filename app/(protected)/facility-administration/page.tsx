"use client";


import FacilitySectionSlot from "@/components/shell/FacilitySectionSlot";
import { Children, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Camera,
  ChevronRight,
  Eye,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import OisStatusBadge from "@/components/ois/OisStatusBadge";
import SharedButton from "@/components/ui/Button";
import styles from "./SettingsWorkspace.module.css";
import { facilityService, type EstateMembershipRow, type InfrastructureOperations, type AutomationActionPolicy } from "@/services/facilityService";
import { notificationService, type AlertItem, type NotificationPreference, type NotificationCategory } from "@/services/notificationService";
import { authService } from "@/services/authService";
import { cleanupFacilityPushRegistration } from "@/services/pushRegistrationService";
import { hasPermission, PERMISSION_KEYS, permissionsForRole } from "@/lib/oyiFoundation";
import { iconForTab } from "@/lib/oisIconRegistry";
import { useSessionStore } from "@/store/useSessionStore";

// Final Facility commercial UX closure -- this workspace is the
// administrative control plane (governance), distinct from the
// operational modules it sits alongside. "My Profile" and "Facility
// Profile" are consolidated into one Profile tab; the old text-only KPI
// strip is replaced with the compact metric-card language already used
// across Buildings/Assets/Utilities/Maintenance/Automation; large cards
// are reserved for genuine summaries -- registries (Operators, Roles,
// Permissions, Audit, Automation policy, Integrations) use compact tables.
type Tab = "profile" | "operators" | "roles" | "permissions" | "audit" | "automation" | "integrations" | "notifications" | "security";
type LoadStatus = "loading" | "ready" | "error" | "permission";
type Source<T> = { status: LoadStatus; data: T; message?: string };
type Detail = { title: string; subtitle?: string; rows: Array<[string, string]>; href?: string };

const TABS: Array<{ key: Tab; label: string; icon: typeof Users }> = [
  { key: "profile", label: "Profile", icon: iconForTab("profile") },
  { key: "operators", label: "Operators", icon: iconForTab("operators") },
  { key: "roles", label: "Roles", icon: iconForTab("roles") },
  { key: "permissions", label: "Permissions", icon: iconForTab("permissions") },
  { key: "audit", label: "Audit", icon: iconForTab("audit") },
  { key: "automation", label: "Automation", icon: iconForTab("automation") },
  { key: "integrations", label: "Integrations", icon: iconForTab("integrations") },
  { key: "notifications", label: "Notifications", icon: iconForTab("notifications") },
  { key: "security", label: "Security", icon: iconForTab("security") },
];

const ROLE_DEFINITIONS = [
  { key: "estate_admin", label: "Facility Owner", description: "Owns Facility-level governance, homes, staff, residents and operational continuity.", inheritance: "Top Facility role", scope: "Facility-wide" },
  { key: "facility_manager", label: "Facility Manager", description: "Runs daily facility operations across homes, staff, support, residents and devices.", inheritance: "Operational manager", scope: "Facility-wide" },
  { key: "security_operator", label: "Security Operator", description: "Handles visitors, gate access, cameras, incidents and security workflows.", inheritance: "Security-focused", scope: "Facility/security domains" },
  { key: "maintenance_operator", label: "Maintenance Operator", description: "Handles maintenance, support tickets, device posture and resident service workflows.", inheritance: "Support-focused", scope: "Maintenance/support domains" },
  { key: "finance_operator", label: "Finance Operator", description: "Handles wallet, payment and finance operations where enabled.", inheritance: "Finance-focused", scope: "Wallet/service domains" },
  { key: "ochiga_staff", label: "Ochiga Staff", description: "Ochiga support staff with read/support/moderation visibility but not full Facility ownership.", inheritance: "Platform staff", scope: "Support-limited" },
];

// Read-only administrative-visibility layer over the existing, already-
// shipped client-side automation-recommendation policy
// (lib/safeAutomationRuntime.ts). Surfaces the ceiling that policy already
// enforces; adds no execution path.
type AutomationCeiling = "AUTO_ALLOWED" | "MANUAL_ONLY";

const AUTOMATION_DOMAIN_POLICY: Array<{
  domain: string;
  label: string;
  requiredPermissions: string[];
  ceiling: AutomationCeiling;
  hardBlocked: boolean;
}> = [
  { domain: "infrastructure", label: "Infrastructure", requiredPermissions: ["devices.control"], ceiling: "MANUAL_ONLY", hardBlocked: false },
  { domain: "security", label: "Security", requiredPermissions: ["support.assign", "notifications.manage"], ceiling: "MANUAL_ONLY", hardBlocked: true },
  { domain: "maintenance", label: "Maintenance", requiredPermissions: ["support.assign"], ceiling: "MANUAL_ONLY", hardBlocked: false },
  { domain: "utility", label: "Utilities", requiredPermissions: ["devices.control"], ceiling: "MANUAL_ONLY", hardBlocked: false },
  { domain: "environmental", label: "Environment", requiredPermissions: ["devices.control"], ceiling: "MANUAL_ONLY", hardBlocked: false },
  { domain: "visitor", label: "Visitors / Access", requiredPermissions: ["visitors.manage"], ceiling: "MANUAL_ONLY", hardBlocked: true },
  { domain: "financial", label: "Finance", requiredPermissions: ["wallets.manage"], ceiling: "MANUAL_ONLY", hardBlocked: true },
  { domain: "community", label: "Community", requiredPermissions: ["community.moderate"], ceiling: "MANUAL_ONLY", hardBlocked: false },
  { domain: "operational_governance", label: "Assets", requiredPermissions: ["support.assign"], ceiling: "AUTO_ALLOWED", hardBlocked: false },
  { domain: "executive", label: "Briefings", requiredPermissions: ["office.read"], ceiling: "MANUAL_ONLY", hardBlocked: false },
];

const ACTION_LABELS: Record<string, string> = {
  "visitor.approve": "Approve visitor",
  "visitor.revoke": "Revoke visitor access",
  "visitor.expire": "Expire visitor access",
  "maintenance.assign": "Assign maintenance",
  "maintenance.complete": "Complete maintenance",
  "maintenance.cancel": "Cancel maintenance",
  "device.on": "Turn device on",
  "device.off": "Turn device off",
  "device.toggle": "Toggle device",
};
function actionLabel(actionId: string) {
  return ACTION_LABELS[actionId] || actionId.replace(/[._]/g, " ");
}
function domainForAction(actionId: string) {
  if (actionId.startsWith("visitor.")) return "Access";
  if (actionId.startsWith("maintenance.")) return "Maintenance";
  if (actionId.startsWith("device.")) return "Assets";
  return actionId.split(".")[0] || "General";
}

const AUDIT_DOMAINS = [
  "auth",
  "invite",
  "resident",
  "device",
  "visitor",
  "community",
  "message",
  "moderation",
  "admin",
  "settings",
  "wallet",
  "maintenance",
];

function source<T>(data: T, status: LoadStatus = "loading", message?: string): Source<T> {
  return { data, status, message };
}

function fromError<T>(error: any, fallback: T): Source<T> {
  const code = Number(error?.response?.status || 0);
  return source(fallback, code === 401 || code === 403 ? "permission" : "error", String(error?.response?.data?.error || error?.response?.data?.message || error?.message || "Backend unavailable"));
}

async function loadSource<T>(request: Promise<T>, fallback: T): Promise<Source<T>> {
  try {
    return source(await request, "ready");
  } catch (error) {
    return fromError(error, fallback);
  }
}

function text(value: any, fallback = "Unavailable") {
  const next = String(value ?? "").trim();
  return next || fallback;
}

function lower(value: any) {
  return String(value ?? "").toLowerCase();
}

function dateLabel(value?: string | null) {
  if (!value) return "No data yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "No data yet";
  return date.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function sourceLabel<T>(item: Source<T>, empty = "Pending source") {
  if (item.status === "loading") return "Loading";
  if (item.status === "permission") return "Permission required";
  if (item.status === "error") return item.message || "Unavailable";
  return empty;
}

function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section data-settings-card className={`${styles.card} ${className}`}>{children}</section>;
}

function Button({ className = "", variant = "primary", ...props }: ComponentProps<typeof SharedButton>) {
  return <SharedButton {...props} variant={variant} className={`${styles.button} ${styles[variant]} ${className}`} />;
}

function statusTone(value?: string | null) {
  const status = lower(value || "unknown");
  if (/suspended|removed|revoked|failed|error|disconnected|expired/.test(status)) return "critical";
  if (/pending|awaiting|unknown|invited|no configuration|not configured|not ready|setup required/.test(status)) return "pending";
  if (/^(active|connected|ready|configured|enabled|sent|live|healthy)$/.test(status.trim())) return "stable";
  return "unavailable";
}

function Status({ value }: { value: string }) {
  return <OisStatusBadge status={statusTone(value)} label={value} className="uppercase tracking-[0.1em]" />;
}

// Compact administrative registry -- the primary pattern for every
// section below. Cards are reserved for KPIs and genuine summaries.
function Registry({ title, subtitle, toolbar, children }: { title: string; subtitle?: string; toolbar?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 pb-3 pt-4">
        <div>
          <h2 className={`text-sm font-semibold ${styles.ink}`}>{title}</h2>
          {subtitle ? <p className={`mt-1 text-xs leading-5 ${styles.muted}`}>{subtitle}</p> : null}
        </div>
        {toolbar}
      </header>
      {children}
    </Card>
  );
}

const RegistryColumns = createContext<string[]>([]);

function Table({ columns, children }: { columns: string[]; children: React.ReactNode }) {
  return (
    <div className={styles.tableViewport}>
      <table role="table" className={styles.table}>
        <thead role="rowgroup">
          <tr role="row" className={`border-b ${styles.line} text-xs tracking-wide ${styles.muted}`}>
            {columns.map((column) => <th role="columnheader" scope="col" key={column} className="px-4 py-2.5 font-medium">{column}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup"><RegistryColumns.Provider value={columns}>{children}</RegistryColumns.Provider></tbody>
      </table>
    </div>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  const columns = useContext(RegistryColumns);
  return <tr role="row" className={styles.record}>
    {Children.map(children, (child, index) => isValidElement<{ label?: string }>(child) ? cloneElement(child, { label: columns[index] }) : child)}
  </tr>;
}
function Cell({ children, className = "", label }: { children: ReactNode; className?: string; label?: string }) {
  return <td role="cell" className={`px-4 py-3 align-middle ${className}`}>
    <span aria-hidden="true" className={styles.mobileLabel}>{label}</span>
    <div className={styles.cellContent}>{children}</div>
  </td>;
}
function Empty({ text: message, colSpan }: { text: string; colSpan: number }) {
  return <tr><td colSpan={colSpan} className={`px-4 py-8 text-center text-sm ${styles.muted}`}>{message}</td></tr>;
}
function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className={`rounded-xl border ${styles.line} ${styles.panel} px-3 py-3`}><p className={`text-[10px] uppercase tracking-[0.1em] ${styles.muted}`}>{label}</p><div className={`mt-1 text-sm ${styles.ink}`}>{value}</div></div>;
}

function operatorName(member: EstateMembershipRow) {
  const user = member.users || ({} as any);
  return user.full_name || user.username || user.email || "Operator";
}
function operatorEmail(member: EstateMembershipRow) {
  return member.users?.email || "Email unavailable";
}
function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "U";
  return parts.length === 1 ? parts[0].slice(0, 1).toUpperCase() : (parts[0][0] + parts[1][0]).toUpperCase();
}

function sourceArray(data: any, keys: string[]) {
  if (Array.isArray(data)) return data;
  for (const key of keys) if (Array.isArray(data?.[key])) return data[key];
  return [];
}
function readinessCheck(data: any, name: string) {
  return sourceArray(data, ["checks"]).find((item: any) => lower(item.name) === lower(name));
}
function readinessStatus(data: any, name: string) {
  const check = readinessCheck(data, name);
  if (!check) return "Setup required";
  if (lower(check.status) === "healthy") return "Connected";
  if (lower(check.status) === "missing") return "Setup required";
  return text(check.status, "Setup required");
}
function readinessDetail(data: any, name: string) {
  return text(readinessCheck(data, name)?.detail, "No readiness source available.");
}

export default function FacilityAdministrationModule() {
  const { user } = useSessionStore();
  const params = useSearchParams();
  const router = useRouter();
  const requestedTab = params.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(TABS.some((item) => item.key === requestedTab) ? (requestedTab as Tab) : "operators");
  useEffect(() => {
    if (TABS.some((item) => item.key === requestedTab) && requestedTab) setTab(requestedTab);
  }, [requestedTab]);
  const [operators, setOperators] = useState<Source<EstateMembershipRow[]>>(source([]));
  const [invites, setInvites] = useState<Source<any[]>>(source([]));
  const [estates, setEstates] = useState<Source<any[]>>(source([]));
  const [audit, setAudit] = useState<Source<any[]>>(source([]));
  const [infra, setInfra] = useState<Source<InfrastructureOperations | null>>(source(null));
  const [notifications, setNotifications] = useState<Source<AlertItem[]>>(source([]));
  const [pushReadiness, setPushReadiness] = useState<Source<any>>(source(null));
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [auditFilter, setAuditFilter] = useState("all");
  const [detail, setDetail] = useState<Detail | null>(null);

  const canManageStaff = hasPermission(user, "staff.manage");
  const canSettings = hasPermission(user, "settings.manage");
  const canAudit = hasPermission(user, "audit.read");
  const canNotifications = hasPermission(user, "notifications.read");

  const load = useCallback(async () => {
    setLoading(true);
    const [operatorState, inviteState, estateState, auditState, infraState, notificationState, pushState] = await Promise.all([
      loadSource(facilityService.listEstateUsers().then((res) => res.users || []), []),
      canManageStaff ? loadSource(facilityService.listEstateInvites().then((res) => res.invites || []), []) : Promise.resolve(source<any[]>([], "permission", "Permission required")),
      loadSource(facilityService.myEstates().then((res) => res.estates || []), []),
      canAudit ? loadSource(facilityService.auditEvents({ limit: 160 }).then((res) => res.events || []), []) : Promise.resolve(source<any[]>([], "permission", "Permission required")),
      loadSource(facilityService.infrastructureOperations(), null),
      canNotifications ? loadSource(notificationService.unread(), []) : Promise.resolve(source<AlertItem[]>([], "permission", "Permission required")),
      loadSource(facilityService.platformDeploymentReadiness(), null),
    ]);
    setOperators(operatorState);
    setInvites(inviteState);
    setEstates(estateState);
    setAudit(auditState);
    setInfra(infraState);
    setNotifications(notificationState);
    setPushReadiness(pushState);
    setLoading(false);
  }, [canManageStaff, canAudit, canNotifications]);

  useEffect(() => {
    void load();
    const onRealtime = (event: Event) => {
      const name = (event as CustomEvent)?.detail?.event || "";
      if (/audit|notification|staff|settings|device|edge|integration/.test(name)) void load();
    };
    window.addEventListener("facility:realtime-event", onRealtime);
    return () => window.removeEventListener("facility:realtime-event", onRealtime);
  }, [load]);

  const filteredOperators = operators.data.filter((member) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${operatorName(member)} ${operatorEmail(member)} ${member.role} ${member.status}`.toLowerCase().includes(needle);
  });

  const activeOperators = operators.data.filter((item) => lower(item.status) === "active");
  const suspendedOperators = operators.data.filter((item) => /suspended|removed|disabled/.test(lower(item.status)));
  const pendingOperators = operators.data.filter((item) => /invited|pending/.test(lower(item.status)));
  const attentionCount = suspendedOperators.length + pendingOperators.length;

  const filteredAudit = audit.data.filter((item) => {
    const hay = `${item.action || ""} ${item.actor_role || ""} ${item.resource_type || ""} ${item.resource_id || ""}`.toLowerCase();
    const matchesSearch = !query.trim() || hay.includes(query.trim().toLowerCase());
    const matchesDomain = auditFilter === "all" || hay.includes(auditFilter);
    return matchesSearch && matchesDomain;
  });

  const integrations = useMemo(() => {
    const providers = infra.data?.providers || [];
    const tuya = providers.find((provider: any) => /tuya|smart/i.test(`${provider.provider || provider.name || ""}`));
    const edgeNodes = infra.data?.edge_nodes || [];
    const cameraSource = infra.data?.sources?.cameras || null;
    return [
      { name: "Tuya / Smart Life", category: "Device provider", status: tuya ? text(tuya.status || tuya.connection_status, "Connected") : "Setup required", lastSync: tuya ? text(tuya.last_sync_at || tuya.updated_at, "No data yet") : "No data yet", detail: tuya ? "Connected device provider." : "Provider readiness flows through device provider sync." },
      { name: "Oyi Edge", category: "Infrastructure", status: edgeNodes.length ? "Connected" : "Setup required", lastSync: "No data yet", detail: edgeNodes.length ? `${edgeNodes.length} node(s) registered` : "Awaiting Edge registration and heartbeat." },
      { name: "Camera providers", category: "Camera", status: cameraSource?.available ? "Connected" : "Unavailable", lastSync: "No data yet", detail: cameraSource?.reason || "Camera source appears when ONVIF/Edge cameras are bound." },
      { name: "APNs", category: "Push", status: readinessStatus(pushReadiness.data, "APNs"), lastSync: "No data yet", detail: readinessDetail(pushReadiness.data, "APNs") },
      { name: "FCM", category: "Push", status: readinessStatus(pushReadiness.data, "FCM"), lastSync: "No data yet", detail: readinessDetail(pushReadiness.data, "FCM") },
    ];
  }, [infra.data, pushReadiness]);

  const roleRows = ROLE_DEFINITIONS.map((role) => ({ ...role, permissions: permissionsForRole(role.key) }));
  const estate = estates.data[0] || null;

  const kpis = [
    { icon: <Users />, label: "Operators", value: operators.status === "ready" ? operators.data.length : "—", detail: "Facility access" },
    { icon: <UserCheck />, label: "Active", value: operators.status === "ready" ? activeOperators.length : "—", detail: "Available now" },
    { icon: <AlertTriangle />, label: "Attention", value: operators.status === "ready" ? attentionCount : "—", detail: "Needs review" },
    { icon: <Activity />, label: "Audit Events", value: audit.status === "ready" ? audit.data.length : sourceLabel(audit, "—"), detail: "Recorded activity" },
    { icon: <ShieldCheck />, label: "Access Health", value: operators.status !== "ready" ? sourceLabel(operators) : attentionCount ? "Review" : "Stable", detail: operators.status !== "ready" ? "Operator data not verified" : attentionCount ? `${attentionCount} item(s)` : "No memberships flagged" },
  ];

  return (
    <div className={`${styles.workspace} space-y-5`}>
      <header>
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className={`mt-1 text-sm ${styles.muted}`}>{tab === "profile" ? "Your account, preferences and facility information." : "Manage your facility’s people, access and operating policies."}</p>
      </header>

      {tab === "operators" ? (
        <div className={styles.metrics} aria-label="Operator summary">
          {kpis.map(({ label, icon, value, detail }) => (
            <article key={label} data-settings-card className={styles.metric}>
              <div className={styles.metricIcon} aria-hidden="true">{icon}</div>
              <div className="min-w-0">
                <h2 className={`text-xs font-medium ${styles.muted}`}>{label}</h2>
                <p className="text-base font-semibold">{value}</p>
                <p className={`text-xs ${styles.muted}`}>{detail}</p>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      <FacilitySectionSlot><div role="group" aria-label="Settings sections" className={styles.sectionList}>
        {TABS.map((item) => <button key={item.key} type="button" aria-pressed={tab === item.key} onClick={() => {
          setTab(item.key);
          const next = new URLSearchParams(params.toString());
          next.set("tab", item.key);
          router.replace(`?${next}`, { scroll: false });
        }} className={styles.sectionButton}><item.icon className="h-3.5 w-3.5" />{item.label}</button>)}
      </div></FacilitySectionSlot>

      {["operators", "audit"].includes(tab) ? (
        <div className={`${styles.card} flex flex-wrap items-center gap-2 p-2.5`}>
          <Search className={`h-4 w-4 ${styles.muted}`} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label={tab === "audit" ? "Search audit entries" : "Search operators"} placeholder={tab === "audit" ? "Search audit entries..." : "Search operators..."} className={`min-w-0 flex-1 ${styles.control}`} />
          {tab === "audit" ? <select aria-label="Audit domain" value={auditFilter} onChange={(event) => setAuditFilter(event.target.value)} className={styles.control}><option value="all">All domains</option>{AUDIT_DOMAINS.map((domain) => <option key={domain} value={domain}>{domain}</option>)}</select> : null}
        </div>
      ) : null}

      {tab === "profile" ? <ProfileSection estate={estate} estateSource={estates} canSettings={canSettings} onSaved={load} /> : null}
      {tab === "operators" ? <OperatorsSection operators={filteredOperators} source={operators} invites={invites} canManage={canManageStaff} userRole={user?.role || ""} onOpen={setDetail} onReload={load} /> : null}
      {tab === "roles" ? <RolesSection roles={roleRows} onOpen={setDetail} /> : null}
      {tab === "permissions" ? <PermissionsSection roles={roleRows} /> : null}
      {tab === "audit" ? <AuditSection source={audit} rows={filteredAudit} onOpen={setDetail} /> : null}
      {tab === "automation" ? <AutomationSection /> : null}
      {tab === "integrations" ? <IntegrationsSection rows={integrations} onOpen={setDetail} /> : null}
      {tab === "notifications" ? <NotificationsSection push={pushReadiness} /> : null}
      {tab === "security" ? <SecuritySection userRole={user?.role || "operator"} canSettings={canSettings} canAudit={canAudit} audit={audit} operators={operators} /> : null}

      {detail ? <SettingsDetail detail={detail} onClose={() => setDetail(null)} /> : null}
    </div>
  );
}

function SettingsDetail({ detail, onClose }: { detail: Detail; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="settings-detail-title" data-settings-card
      className={`${styles.card} ${styles.dialog}`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="p-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={`text-xs ${styles.muted}`}>Details</p>
            <h2 id="settings-detail-title" className="mt-1 text-lg font-semibold">{detail.title}</h2>
            {detail.subtitle ? <p className={`mt-1 text-sm ${styles.muted}`}>{detail.subtitle}</p> : null}
          </div>
          <button type="button" aria-label="Close details" onClick={onClose} className={`${styles.action} shrink-0`}><X className="h-4 w-4" /></button>
        </header>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">{detail.rows.map(([label, value]) => <Field key={label} label={label} value={value} />)}</div>
        {detail.href ? <Link href={detail.href} className={`mt-5 inline-flex items-center gap-2 text-sm ${styles.link}`}>Open <ChevronRight className="h-4 w-4" /></Link> : null}
      </div>
    </dialog>
  );
}

// ---------------------------
// OPERATORS
// ---------------------------
const GRANTABLE_ROLES: Array<{ value: string; label: string; minActorRole: string[] }> = [
  { value: "estate_admin", label: "Facility Owner", minActorRole: ["estate_admin"] },
  { value: "facility_manager", label: "Facility Manager", minActorRole: ["estate_admin"] },
  { value: "security_operator", label: "Security Operator", minActorRole: ["estate_admin", "facility_manager"] },
  { value: "maintenance_operator", label: "Maintenance Operator", minActorRole: ["estate_admin", "facility_manager"] },
  { value: "finance_operator", label: "Finance Operator", minActorRole: ["estate_admin", "facility_manager"] },
];
function grantableRolesFor(actorRole: string) {
  return GRANTABLE_ROLES.filter((r) => r.minActorRole.includes(actorRole));
}

function OperatorsSection({ operators, source, invites, canManage, userRole, onOpen, onReload }: { operators: EstateMembershipRow[]; source: Source<EstateMembershipRow[]>; invites: Source<any[]>; canManage: boolean; userRole: string; onOpen: (detail: Detail) => void; onReload: () => void }) {
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteResult, setInviteResult] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);

  const grantable = grantableRolesFor(userRole);
  const pendingInvites = invites.data.filter((item) => item.status === "pending");

  async function sendInvite() {
    if (!inviteEmail.trim() || !inviteRole) return;
    setInviteBusy(true);
    setInviteError(null);
    setInviteResult(null);
    try {
      const res = await facilityService.createEstateInvite({ email: inviteEmail.trim(), role: inviteRole });
      setInviteResult(res.email_delivered ? "Invitation sent." : `Invitation created. Email delivery is not configured -- share this link: ${res.invite_url}`);
      setInviteEmail("");
      setInviteRole("");
      setShowInvite(false);
      onReload();
    } catch (err: any) {
      setInviteError(err?.response?.data?.error || err?.message || "Unable to send invitation.");
    } finally {
      setInviteBusy(false);
    }
  }

  async function revoke(inviteId: string) {
    setRowBusy(inviteId);
    try {
      await facilityService.revokeEstateInvite(inviteId);
      onReload();
    } finally {
      setRowBusy(null);
    }
  }

  async function resend(inviteId: string) {
    setRowBusy(inviteId);
    try {
      const res = await facilityService.resendEstateInvite(inviteId);
      if (!res.email_delivered && res.invite_url) setInviteResult(`Email delivery is not configured -- share this link: ${res.invite_url}`);
      onReload();
    } finally {
      setRowBusy(null);
    }
  }

  async function changeRole(member: EstateMembershipRow, role: string) {
    if (!role || role === member.role) return;
    setRowBusy(member.id);
    try {
      await facilityService.updateEstateUser(member.id, { role });
      onReload();
    } catch (err: any) {
      window.alert(err?.response?.data?.error || err?.message || "Unable to update this team member's role.");
    } finally {
      setRowBusy(null);
    }
  }

  async function removeOperator(member: EstateMembershipRow) {
    if (!window.confirm(`Remove ${operatorName(member)} from this Facility?`)) return;
    setRowBusy(member.id);
    try {
      await facilityService.removeEstateUser(member.id);
      onReload();
    } catch (err: any) {
      window.alert(err?.response?.data?.error || err?.message || "Unable to remove this team member.");
    } finally {
      setRowBusy(null);
    }
  }

  return (
    <section className="space-y-4">
      <Registry
        title="Operators"
        subtitle="People with authorized access to this Facility's operating environment."
        toolbar={canManage ? <Button onClick={() => setShowInvite((v) => !v)}>{showInvite ? "Cancel" : "Invite Operator"}</Button> : undefined}
      >
        {showInvite ? (
          <div className={`border-t ${styles.line} p-4`}>
            <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,180px)_auto]">
              <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} aria-label="Operator email" placeholder="Email" className={styles.control} />
              <select aria-label="Role for invited operator" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className={styles.control}>
                <option value="">Select a role</option>
                {grantable.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
              <Button disabled={inviteBusy || !inviteEmail.trim() || !inviteRole} onClick={() => void sendInvite()}>{inviteBusy ? "Sending..." : "Send invite"}</Button>
            </div>
            {inviteError ? <p className={`mt-2 text-xs ${styles.dangerText}`}>{inviteError}</p> : null}
          </div>
        ) : null}
        {inviteResult ? <p className={`border-t ${styles.line} px-4 py-2 text-xs ${styles.positive}`}>{inviteResult}</p> : null}

        {source.status !== "ready" ? (
          <Table columns={["Operator", "Role", "Scope", "Status", "Actions"]}><Empty text={sourceLabel(source, "Awaiting activity source")} colSpan={5} /></Table>
        ) : (
          <Table columns={["Operator", "Role", "Scope", "Status", "Actions"]}>
            {operators.map((member) => {
              const name = operatorName(member);
              return (
                <Row key={member.id}>
                  <Cell>
                    <div className="flex items-center gap-2.5">
                      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border ${styles.line} ${styles.selected} text-[10px] font-semibold ${styles.ink}`}>{initials(name)}</span>
                      <div className="min-w-0">
                        <p className={`break-words text-sm font-medium ${styles.ink}`}>{name}</p>
                        <p className={`break-words text-xs ${styles.muted}`}>{operatorEmail(member)}</p>
                      </div>
                    </div>
                  </Cell>
                  <Cell>
                    {canManage && grantableRolesFor(userRole).length ? (
                      <select aria-label={`Role for ${name}`} value={member.role || ""} disabled={rowBusy === member.id} onChange={(e) => void changeRole(member, e.target.value)} className={`rounded-md border ${styles.line} ${styles.panel} px-2 py-1 text-xs ${styles.ink}`}>
                        <option value={member.role}>{String(member.role || "operator").replace(/_/g, " ")}</option>
                        {grantableRolesFor(userRole).filter((r) => r.value !== member.role).map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                      </select>
                    ) : (
                      <span className={`capitalize ${styles.muted}`}>{String(member.role || "operator").replace(/_/g, " ")}</span>
                    )}
                  </Cell>
                  <Cell className={`${styles.muted}`}>Facility</Cell>
                  <Cell><Status value={member.status || "unknown"} /></Cell>
                  <Cell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button type="button" onClick={() => onOpen({ title: name, subtitle: operatorEmail(member), rows: [["Role", member.role || "operator"], ["Status", member.status || "unknown"], ["Assigned scope", "Facility scope"]], href: "/homes" })} className={`rounded-md border ${styles.line} px-2 py-1 text-xs ${styles.ink} ${styles.hover}`}><Eye className="mr-1 inline h-3 w-3" />Inspect</button>
                      {canManage ? <button type="button" disabled={rowBusy === member.id} onClick={() => void removeOperator(member)} className={`rounded-md border ${styles.line} px-2 py-1 text-xs ${styles.dangerText} ${styles.hover}`}>Remove</button> : null}
                    </div>
                  </Cell>
                </Row>
              );
            })}
            {!operators.length ? <Empty text="No operators found." colSpan={5} /> : null}
          </Table>
        )}
      </Registry>

      <Registry title="Pending Invitations" subtitle="Invited but not yet activated.">
        {invites.status !== "ready" ? (
          <Table columns={["Email", "Role", "Expires", "Actions"]}><Empty text={sourceLabel(invites, "No invitations")} colSpan={4} /></Table>
        ) : (
          <Table columns={["Email", "Role", "Expires", "Actions"]}>
            {pendingInvites.map((invite) => (
              <Row key={invite.id}>
                <Cell>{invite.invited_email}</Cell>
                <Cell className={`capitalize ${styles.muted}`}>{String(invite.role || "").replace(/_/g, " ")}</Cell>
                <Cell className={`${styles.muted}`}>{dateLabel(invite.expires_at)}</Cell>
                <Cell>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button type="button" disabled={rowBusy === invite.id} onClick={() => void resend(invite.id)} className={`rounded-md border ${styles.line} px-2 py-1 text-xs ${styles.ink} ${styles.hover}`}>Resend</button>
                      <button type="button" disabled={rowBusy === invite.id} onClick={() => void revoke(invite.id)} className={`rounded-md border ${styles.line} px-2 py-1 text-xs ${styles.dangerText} ${styles.hover}`}>Revoke</button>
                    </div>
                  ) : null}
                </Cell>
              </Row>
            ))}
            {!pendingInvites.length ? <Empty text="No pending invitations." colSpan={4} /> : null}
          </Table>
        )}
      </Registry>
    </section>
  );
}

// ---------------------------
// ROLES
// ---------------------------
function RolesSection({ roles, onOpen }: { roles: Array<typeof ROLE_DEFINITIONS[number] & { permissions: string[] }>; onOpen: (detail: Detail) => void }) {
  return (
    <Registry title="Roles" subtitle="Canonical role definitions from the shared permission foundation. Custom role creation is read-only until backend support exists.">
      <Table columns={["Role", "Scope", "Permissions", "Inheritance", "Status", "Action"]}>
        {roles.map((role) => (
          <Row key={role.key}>
            <Cell>
              <p className={`font-medium ${styles.ink}`}>{role.label}</p>
              <p className={`mt-0.5 text-xs ${styles.muted}`}>{role.description}</p>
            </Cell>
            <Cell className={`${styles.muted}`}>{role.scope}</Cell>
            <Cell className={`${styles.muted}`}>{role.permissions.length}</Cell>
            <Cell className={`${styles.muted}`}>{role.inheritance}</Cell>
            <Cell><Status value="Read-only" /></Cell>
            <Cell>
              <button type="button" onClick={() => onOpen({ title: role.label, subtitle: role.description, rows: [["Scope", role.scope], ["Inheritance", role.inheritance], ["Assignment", "Supported through Operators role changes"], ["Custom role editing", "Not yet supported"], ["Permissions", role.permissions.join(", ") || "None"]] })} className={`rounded-md border ${styles.line} px-2 py-1 text-xs ${styles.ink} ${styles.hover}`}>Inspect</button>
            </Cell>
          </Row>
        ))}
      </Table>
    </Registry>
  );
}

// ---------------------------
// PERMISSIONS
// ---------------------------
function PermissionsSection({ roles }: { roles: Array<typeof ROLE_DEFINITIONS[number] & { permissions: string[] }> }) {
  const rows = PERMISSION_KEYS.map((key) => {
    const [domain, action] = key.split(".");
    const grantedTo = roles.filter((role) => role.permissions.includes(key)).map((role) => role.label);
    return { key, domain, action, grantedTo };
  });
  return (
    <Registry title="Permissions" subtitle="Access boundaries by domain and action. Server-authoritative -- this view cannot grant platform roles, cross-Facility access, or anything above the current actor's authority.">
      <Table columns={["Permission", "Domain", "Action", "Granted To", "Status"]}>
        {rows.map((row) => (
          <Row key={row.key}>
            <Cell className={`font-mono text-xs ${styles.muted}`}>{row.key}</Cell>
            <Cell className={`capitalize ${styles.ink}`}>{row.domain}</Cell>
            <Cell className={`${styles.muted}`}>{row.action?.replace(/_/g, " ")}</Cell>
            <Cell className={`${styles.muted}`}>{row.grantedTo.length ? row.grantedTo.join(", ") : "No canonical role"}</Cell>
            <Cell><Status value={row.grantedTo.length ? "Active" : "Unassigned"} /></Cell>
          </Row>
        ))}
      </Table>
    </Registry>
  );
}

// ---------------------------
// AUDIT
// ---------------------------
function AuditSection({ source, rows, onOpen }: { source: Source<any[]>; rows: any[]; onOpen: (detail: Detail) => void }) {
  return (
    <Registry title="Audit" subtitle="This Facility's own administrative and security events -- team changes, invitations, profile edits, permission denials.">
      {source.status !== "ready" ? (
        <Table columns={["Actor", "Action", "Domain", "Resource", "Result", "Timestamp"]}><Empty text={sourceLabel(source, "No audit entries")} colSpan={6} /></Table>
      ) : (
        <Table columns={["Actor", "Action", "Domain", "Resource", "Result", "Timestamp"]}>
          {rows.map((item) => (
            <Row key={item.id || `${item.action}-${item.occurred_at}`}>
              <Cell className={`${styles.ink}`}>{item.actor_role || "system"}</Cell>
              <Cell className={`${styles.ink}`}>{item.action || "Audit event"}</Cell>
              <Cell className={`capitalize ${styles.muted}`}>{String(item.resource_type || "").split("_")[0] || "general"}</Cell>
              <Cell className={`${styles.muted}`}>{item.resource_id ? String(item.resource_id).slice(0, 8) : "n/a"}</Cell>
              <Cell><Status value={item.status || "recorded"} /></Cell>
              <Cell className={`whitespace-nowrap ${styles.muted}`}>
                <button type="button" onClick={() => onOpen({ title: item.action || "Audit event", subtitle: dateLabel(item.occurred_at), rows: [["Actor role", item.actor_role || "system"], ["Resource type", item.resource_type || "n/a"], ["Resource ID", item.resource_id || "n/a"], ["Status", item.status || "recorded"], ["Occurred", dateLabel(item.occurred_at)]] })} className={`${styles.linkHover}`}>{dateLabel(item.occurred_at)}</button>
              </Cell>
            </Row>
          ))}
          {!rows.length ? <Empty text="No audit entries match this filter." colSpan={6} /> : null}
        </Table>
      )}
    </Registry>
  );
}

// ---------------------------
// AUTOMATION (governance -- distinct from the operational Automation workspace)
// ---------------------------
function AutomationSection() {
  const [livePolicy, setLivePolicy] = useState<Source<AutomationActionPolicy[]>>(source([]));

  useEffect(() => {
    let cancelled = false;
    facilityService
      .automationPolicy()
      .then((res) => { if (!cancelled) setLivePolicy(source(res.policy || [], "ready")); })
      .catch((err: any) => { if (!cancelled) setLivePolicy(fromError(err, [])); });
    return () => { cancelled = true; };
  }, []);

  return (
    <section className="space-y-4">
      <Registry
        title="Automation Permissions"
        subtitle="What Oyi is authorized to do on this Facility's behalf, by action. This governs policy -- it does not run automations. Operate automations from the main Automation workspace."
        toolbar={<Link href="/automation" className={`inline-flex items-center gap-1.5 text-sm ${styles.link} ${styles.linkHover}`}>Open Automation Workspace <ChevronRight className="h-3.5 w-3.5" /></Link>}
      >
        {livePolicy.status !== "ready" ? (
          <Table columns={["Action", "Domain", "Current Policy", "Approval", "Auto Execution", "Status"]}><Empty text={sourceLabel(livePolicy)} colSpan={6} /></Table>
        ) : (
          <Table columns={["Action", "Domain", "Current Policy", "Approval", "Auto Execution", "Status"]}>
            {livePolicy.data.map((row) => {
              const requiresApproval = row.executionLevel === "approval_required";
              const autoAllowed = row.executionLevel === "auto_allowed";
              return (
                <Row key={row.actionId}>
                  <Cell>
                    <p className={`${styles.ink}`}>{actionLabel(row.actionId)}</p>
                    <p className={`mt-0.5 font-mono text-xs ${styles.muted}`}>{row.actionId}</p>
                  </Cell>
                  <Cell className={`${styles.muted}`}>{domainForAction(row.actionId)}</Cell>
                  <Cell className={`capitalize ${styles.ink}`}>{row.executionLevel.replace(/_/g, " ")}</Cell>
                  <Cell className={`${styles.muted}`}>{requiresApproval ? "Operator" : "—"}</Cell>
                  <Cell><Status value={autoAllowed ? "On" : "Off"} /></Cell>
                  <Cell><Status value={row.executionLevel === "unsupported" ? "Unsupported" : "Active"} /></Cell>
                </Row>
              );
            })}
            {!livePolicy.data.length ? <Empty text="No policy data available." colSpan={6} /> : null}
          </Table>
        )}
      </Registry>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className={`text-sm font-semibold ${styles.ink}`}>Automatic Execution</h3>
          <p className={`mt-2 text-xs leading-5 ${styles.muted}`}>Only explicitly authorized, low-risk actions may execute without operator approval. Every action above defaults to requiring approval unless this Facility has explicitly changed that.</p>
        </Card>
        <Card className="p-4">
          <h3 className={`text-sm font-semibold ${styles.ink}`}>Safety Boundary</h3>
          <p className={`mt-2 text-xs leading-5 ${styles.muted}`}>Critical, irreversible or resident-impacting actions -- security, access and finance -- always require the configured authorization path and never execute automatically.</p>
        </Card>
      </div>
    </section>
  );
}

// ---------------------------
// INTEGRATIONS
// ---------------------------
function IntegrationsSection({ rows, onOpen }: { rows: Array<{ name: string; category: string; status: string; lastSync: string; detail: string }>; onOpen: (detail: Detail) => void }) {
  return (
    <Registry title="Integrations" subtitle="Connected providers and their readiness state.">
      <Table columns={["Integration", "Category", "Connection", "Last Sync", "Action"]}>
        {rows.map((item) => (
          <Row key={item.name}>
            <Cell className={`${styles.ink}`}>{item.name}</Cell>
            <Cell className={`${styles.muted}`}>{item.category}</Cell>
            <Cell><Status value={item.status} /></Cell>
            <Cell className={`${styles.muted}`}>{item.lastSync}</Cell>
            <Cell><button type="button" onClick={() => onOpen({ title: item.name, subtitle: item.category, rows: [["Connection", item.status], ["Last sync", item.lastSync], ["Detail", item.detail]] })} className={`rounded-md border ${styles.line} px-2 py-1 text-xs ${styles.ink} ${styles.hover}`}>Inspect</button></Cell>
          </Row>
        ))}
      </Table>
    </Registry>
  );
}

// ---------------------------
// NOTIFICATIONS (Facility-wide delivery readiness; personal preferences live in Profile)
// ---------------------------
function NotificationsSection({ push }: { push: Source<any> }) {
  const rows = [
    { name: "Push delivery", status: push.status === "ready" ? "Ready" : "Setup required", detail: push.status === "ready" ? "Readiness source loaded." : sourceLabel(push, "No readiness source") },
    { name: "APNs", status: readinessStatus(push.data, "APNs"), detail: readinessDetail(push.data, "APNs") },
    { name: "FCM", status: readinessStatus(push.data, "FCM"), detail: readinessDetail(push.data, "FCM") },
    { name: "Email delivery", status: "Setup required", detail: "No canonical readiness source available yet." },
    { name: "SMS delivery", status: "Setup required", detail: "No canonical readiness source available yet." },
  ];
  return (
    <Registry title="Notifications" subtitle="Facility-wide delivery readiness. Your own category preferences (security, visitors, maintenance, automation and more) are managed in Profile.">
      <Table columns={["Channel", "Status", "Detail"]}>
        {rows.map((row) => (
          <Row key={row.name}>
            <Cell className={`${styles.ink}`}>{row.name}</Cell>
            <Cell><Status value={row.status} /></Cell>
            <Cell className={`${styles.muted}`}>{row.detail}</Cell>
          </Row>
        ))}
      </Table>
    </Registry>
  );
}

// ---------------------------
// SECURITY (account/access security administration -- not the operational Security module)
// ---------------------------
function SecuritySection({ userRole, canSettings, canAudit, audit, operators }: { userRole: string; canSettings: boolean; canAudit: boolean; audit: Source<any[]>; operators: Source<EstateMembershipRow[]> }) {
  const rows = [
    { name: "Authentication", value: "JWT-protected Facility routes" },
    { name: "Session handling", value: "Cleared on sign out by the protected shell" },
    { name: "Team access", value: operators.status === "ready" ? `${operators.data.length} Facility team memberships` : sourceLabel(operators) },
    { name: "Your role", value: userRole.replace(/_/g, " ") },
    { name: "Facility Profile control", value: canSettings ? "Available" : "Permission required" },
    { name: "Audit visibility", value: canAudit ? "Available" : "Permission required" },
  ];
  return (
    <section className="space-y-4">
      <Registry title="Security" subtitle="Account and access security for this Facility. Operational incidents, cameras and alarms remain in the main Security module.">
        <Table columns={["Setting", "State"]}>
          {rows.map((row) => (
            <Row key={row.name}>
              <Cell className={`${styles.ink}`}>{row.name}</Cell>
              <Cell className={`${styles.muted}`}>{row.value}</Cell>
            </Row>
          ))}
        </Table>
      </Registry>
      <Card className="p-4">
        <p className={`text-sm ${styles.muted}`}>Password changes and sign-out live in <Link href="/facility-administration?tab=profile" className={`${styles.link} ${styles.linkHover}`}>Profile</Link>. Recent security-relevant events are visible under <Link href="/facility-administration?tab=audit" className={`${styles.link} ${styles.linkHover}`}>Audit</Link>. {audit.status === "ready" ? `${audit.data.length} entries recorded.` : ""}</p>
      </Card>
    </section>
  );
}

// ---------------------------
// PROFILE (consolidated: Facility Information + Current Operator/Account)
// ---------------------------
const NOTIFICATION_CATEGORY_LABEL: Record<NotificationCategory, { title: string; detail: string }> = {
  security: { title: "Security", detail: "Alarms, motion, access anomalies." },
  visitors: { title: "Visitors", detail: "Approvals and access-window changes." },
  maintenance: { title: "Maintenance", detail: "Work order updates." },
  services: { title: "Services", detail: "Utility and service-provider events." },
  wallet: { title: "Wallet", detail: "Payments and balance changes." },
  proximity: { title: "Proximity", detail: "Location/geofence-based signals." },
  devices: { title: "Devices", detail: "Device status and connectivity." },
  automation: { title: "Automation", detail: "Oyi automation recommendations and actions." },
  community: { title: "Community", detail: "Notices and moderation activity." },
  intelligence: { title: "Intelligence", detail: "Oyi insights and digests." },
};
const NOTIFICATION_CATEGORY_ORDER: NotificationCategory[] = [
  "security", "visitors", "maintenance", "services", "wallet", "devices", "automation", "community", "intelligence", "proximity",
];

function ProfileSection({ estate, estateSource, canSettings, onSaved }: { estate: any; estateSource: Source<any[]>; canSettings: boolean; onSaved: () => void }) {
  const { user, patchUser, clear } = useSessionStore() as any;

  const [form, setForm] = useState({ name: "", type: "", address: "", timezone: "", contact_email: "", contact_phone: "", lat: "", lng: "" });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const [preferences, setPreferences] = useState<NotificationPreference[]>([]);
  const [loadingPreferences, setLoadingPreferences] = useState(true);
  const [savingCategory, setSavingCategory] = useState<NotificationCategory | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);

  const [passwordStep, setPasswordStep] = useState<"idle" | "code_sent" | "done">("idle");
  const [passwordCode, setPasswordCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (!estate) return;
    setForm({
      name: estate.name || "",
      type: estate.type || "",
      address: estate.address || "",
      timezone: estate.timezone || "",
      contact_email: estate.contact_email || "",
      contact_phone: estate.contact_phone || "",
      lat: typeof estate.lat === "number" ? String(estate.lat) : estate.lat || "",
      lng: typeof estate.lng === "number" ? String(estate.lng) : estate.lng || "",
    });
    setDirty(false);
  }, [estate?.id, estate?.name, estate?.type, estate?.address, estate?.timezone, estate?.contact_email, estate?.contact_phone, estate?.lat, estate?.lng]);

  useEffect(() => {
    notificationService
      .preferences()
      .then((items) => setPreferences(items || []))
      .catch(() => setPreferences([]))
      .finally(() => setLoadingPreferences(false));
  }, []);

  function setField<K extends keyof typeof form>(key: K, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setSaved(false);
  }

  async function saveFacility() {
    if (!estate?.id) return;
    const latTrim = form.lat.trim();
    const lngTrim = form.lng.trim();
    const lat = latTrim ? Number(latTrim) : undefined;
    const lng = lngTrim ? Number(lngTrim) : undefined;
    if (latTrim && (!Number.isFinite(lat) || (lat as number) < -90 || (lat as number) > 90)) {
      setSaveError("Latitude must be a number between -90 and 90.");
      return;
    }
    if (lngTrim && (!Number.isFinite(lng) || (lng as number) < -180 || (lng as number) > 180)) {
      setSaveError("Longitude must be a number between -180 and 180.");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await facilityService.updateEstateProfile(estate.id, {
        name: form.name.trim() || undefined,
        type: form.type.trim() || undefined,
        address: form.address.trim(),
        timezone: form.timezone.trim(),
        contact_email: form.contact_email.trim(),
        contact_phone: form.contact_phone.trim(),
        lat,
        lng,
      });
      setDirty(false);
      setSaved(true);
      onSaved();
    } catch (err: any) {
      setSaveError(err?.response?.data?.error || err?.message || "Unable to save Facility profile.");
    } finally {
      setSaving(false);
    }
  }

  function preferenceFor(category: NotificationCategory) {
    return preferences.find((item) => item.category === category);
  }

  async function togglePreferenceChannel(category: NotificationCategory, channel: "push_enabled" | "in_app_enabled", next: boolean) {
    setSavingCategory(category);
    setPrefError(null);
    try {
      const updated = await notificationService.updatePreference(category, { [channel]: next });
      setPreferences((current) => [...current.filter((item) => item.category !== category), updated]);
    } catch (err: any) {
      setPrefError(err?.response?.data?.error || err?.message || "Could not update that preference.");
    } finally {
      setSavingCategory(null);
    }
  }

  async function onAvatarPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { setAvatarError("Choose an image file."); return; }
    if (file.size > 6 * 1024 * 1024) { setAvatarError("Image must be 6MB or smaller."); return; }
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const res = await authService.uploadMyAvatar(file);
      if (!res.ok) { setAvatarError(res.error || "Unable to upload your photo."); return; }
      const url = res.avatar_url || res.profile_image_url || res.user?.avatar_url || res.profile?.avatar_url;
      patchUser({ avatar_url: url || null, profile_image_url: url || null });
    } finally {
      setAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const res = await authService.removeMyAvatar();
      if (!res.ok) { setAvatarError(res.error || "Unable to remove your photo."); return; }
      patchUser({ avatar_url: null, profile_image_url: null });
    } finally {
      setAvatarBusy(false);
    }
  }

  async function sendPasswordResetCode() {
    if (!user?.email) return;
    setPasswordBusy(true);
    setPasswordError(null);
    try {
      const res = await authService.requestPasswordReset(user.email);
      if (!res.ok) { setPasswordError(res.error || "Unable to send a reset code."); return; }
      setPasswordStep("code_sent");
    } finally {
      setPasswordBusy(false);
    }
  }

  async function completePasswordChange() {
    if (!user?.email) return;
    setPasswordBusy(true);
    setPasswordError(null);
    try {
      const res = await authService.completePasswordReset(user.email, passwordCode.trim(), newPassword);
      if (!res.ok) { setPasswordError(res.error || "Unable to update your password."); return; }
      setPasswordStep("done");
      setPasswordCode("");
      setNewPassword("");
    } finally {
      setPasswordBusy(false);
    }
  }

  async function signOut() {
    await cleanupFacilityPushRegistration();
    clear();
    window.location.href = "/login";
  }

  const avatarUrl = user?.avatar_url || user?.profile_image_url || null;
  const displayName = user?.full_name || user?.username || user?.email?.split("@")[0] || "Facility user";
  const roleLabel = String(user?.role || "operator").replace(/_/g, " ");
  const inputClass = `w-full ${styles.control}`;

  return (
    <section className="grid gap-4 xl:grid-cols-2">
      <div className="space-y-4">
        <Card className="p-4 sm:p-5">
          <h2 className={`text-sm font-semibold ${styles.ink}`}>Current Operator</h2>
          <p className={`mt-1 text-xs leading-5 ${styles.muted}`}>Your identity, contact details and photo.</p>
          <div className="mt-4 flex items-center gap-4">
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className={`h-16 w-16 rounded-full border ${styles.line} object-cover`} />
            ) : (
              <div className={`grid h-16 w-16 place-items-center rounded-full border ${styles.line} ${styles.selected} text-lg font-semibold ${styles.ink}`}>{initials(displayName)}</div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <label className={`${styles.upload} inline-flex cursor-pointer items-center gap-2 rounded-lg border ${styles.line} ${styles.panel} px-3 py-2 text-xs ${styles.ink} ${styles.hover}`}>
                <Camera className="h-3.5 w-3.5" />
                {avatarBusy ? "Working..." : avatarUrl ? "Replace photo" : "Upload photo"}
                <input type="file" accept="image/*" className="sr-only" disabled={avatarBusy} onChange={(event) => void onAvatarPick(event)} />
              </label>
              {avatarUrl ? <Button variant="ghost" disabled={avatarBusy} onClick={() => void removeAvatar()} className={`gap-2 ${styles.dangerText}`}><Trash2 className="h-3.5 w-3.5" />Remove</Button> : null}
            </div>
          </div>
          {avatarError ? <p className={`mt-3 text-xs ${styles.dangerText}`}>{avatarError}</p> : null}
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <Field label="Name" value={displayName} />
            <Field label="Email" value={user?.email || "Unavailable"} />
            <Field label="Phone" value={user?.phone || "Not provided"} />
            <Field label="Role" value={<OisStatusBadge status="stable" label={roleLabel} />} />
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <h2 className={`text-sm font-semibold ${styles.ink}`}>Account Security</h2>
          <p className={`mt-1 text-xs leading-5 ${styles.muted}`}>Password and session.</p>
          <div className="mt-4">
            {passwordStep === "idle" ? (
              <div className={`rounded-xl border ${styles.line} ${styles.panel} px-3 py-3`}>
                <p className={`text-sm ${styles.ink}`}>Change password</p>
                <p className={`mt-1 text-xs leading-5 ${styles.muted}`}>We'll send a one-time code to {user?.email || "your account email"}.</p>
                <Button className="mt-3" variant="ghost" disabled={passwordBusy || !user?.email} onClick={() => void sendPasswordResetCode()}>{passwordBusy ? "Sending..." : "Send code"}</Button>
              </div>
            ) : passwordStep === "code_sent" ? (
              <div className={`space-y-2 rounded-xl border ${styles.line} ${styles.panel} px-3 py-3`}>
                <p className={`text-sm ${styles.ink}`}>Enter the code and your new password</p>
                <input value={passwordCode} onChange={(event) => setPasswordCode(event.target.value)} aria-label="Verification code" placeholder="6-digit code" className={inputClass} />
                <input value={newPassword} onChange={(event) => setNewPassword(event.target.value)} aria-label="New password" placeholder="New password" type="password" className={inputClass} />
                {passwordError ? <p className={`text-xs ${styles.dangerText}`}>{passwordError}</p> : null}
                <div className="flex gap-2">
                  <Button disabled={passwordBusy || !passwordCode.trim() || newPassword.length < 8} onClick={() => void completePasswordChange()}>{passwordBusy ? "Updating..." : "Update password"}</Button>
                  <Button variant="ghost" onClick={() => { setPasswordStep("idle"); setPasswordError(null); }}>Cancel</Button>
                </div>
              </div>
            ) : (
              <Field label="Password" value="Updated." />
            )}
          </div>
          <div className={`mt-4 border-t ${styles.line} pt-4`}>
            <p className={`text-[10px] uppercase tracking-[0.1em] ${styles.muted}`}>Danger Zone</p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <p className={`text-xs leading-5 ${styles.muted}`}>Leaving this Facility or deleting your account isn't self-service yet -- contact a Facility Owner.</p>
              <Button variant="danger" onClick={() => void signOut()}>Sign out</Button>
            </div>
          </div>
        </Card>

        <Card className="p-4 sm:p-5">
          <h2 className={`text-sm font-semibold ${styles.ink}`}>Notification Preferences</h2>
          <p className={`mt-1 text-xs leading-5 ${styles.muted}`}>How you're notified, by category.</p>
          <div className="mt-4">
            {loadingPreferences ? (
              <p className={`text-xs ${styles.muted}`}>Loading preferences...</p>
            ) : preferences.length === 0 ? (
              <p className={`text-xs ${styles.muted}`}>Notification preferences are unavailable right now.</p>
            ) : (
              <div className={`divide-y ${styles.divide}`}>
                {NOTIFICATION_CATEGORY_ORDER.map((category) => {
                  const pref = preferenceFor(category);
                  const label = NOTIFICATION_CATEGORY_LABEL[category];
                  const saving = savingCategory === category;
                  return (
                    <div key={category} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div className="min-w-0">
                        <p className={`text-sm ${styles.ink}`}>{label.title}</p>
                        <p className={`text-xs ${styles.muted}`}>{label.detail}</p>
                      </div>
                      <div className="flex shrink-0 gap-3">
                        <label className={`flex items-center gap-1.5 text-xs ${styles.muted}`}><input type="checkbox" checked={Boolean(pref?.in_app_enabled)} disabled={saving} onChange={(event) => void togglePreferenceChannel(category, "in_app_enabled", event.target.checked)} />In-app</label>
                        <label className={`flex items-center gap-1.5 text-xs ${styles.muted}`}><input type="checkbox" checked={Boolean(pref?.push_enabled)} disabled={saving} onChange={(event) => void togglePreferenceChannel(category, "push_enabled", event.target.checked)} />Push</label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {prefError ? <p className={`mt-2 text-xs ${styles.dangerText}`}>{prefError}</p> : null}
          </div>
        </Card>
      </div>

      <div>
        {estateSource.status !== "ready" ? (
          <Card className="p-4 sm:p-5"><h2 className={`text-sm font-semibold ${styles.ink}`}>Facility Information</h2><p className={`mt-3 text-sm ${styles.muted}`}>{sourceLabel(estateSource)}</p></Card>
        ) : (
          <Card className="p-4 sm:p-5">
            <h2 className={`text-sm font-semibold ${styles.ink}`}>Facility Information</h2>
            <p className={`mt-1 text-xs leading-5 ${styles.muted}`}>Customer-editable identity and location. Commercial/deployment status remains Ochiga-controlled.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className={`text-xs ${styles.muted}`}>Facility name<input className={inputClass} value={form.name} disabled={!canSettings} onChange={(e) => setField("name", e.target.value)} /></label>
              <label className={`text-xs ${styles.muted}`}>Type<input className={inputClass} value={form.type} disabled={!canSettings} onChange={(e) => setField("type", e.target.value)} /></label>
              <label className={`text-xs ${styles.muted} sm:col-span-2`}>Address<input className={inputClass} value={form.address} disabled={!canSettings} onChange={(e) => setField("address", e.target.value)} /></label>
              <label className={`text-xs ${styles.muted}`}>Timezone<input className={inputClass} value={form.timezone} disabled={!canSettings} placeholder="e.g. Africa/Lagos" onChange={(e) => setField("timezone", e.target.value)} /></label>
              <label className={`text-xs ${styles.muted}`}>Latitude<input className={inputClass} value={form.lat} disabled={!canSettings} placeholder="e.g. 6.5244" onChange={(e) => setField("lat", e.target.value)} /></label>
              <label className={`text-xs ${styles.muted}`}>Longitude<input className={inputClass} value={form.lng} disabled={!canSettings} placeholder="e.g. 3.3792" onChange={(e) => setField("lng", e.target.value)} /></label>
              <label className={`text-xs ${styles.muted}`}>Contact email<input className={inputClass} value={form.contact_email} disabled={!canSettings} onChange={(e) => setField("contact_email", e.target.value)} /></label>
              <label className={`text-xs ${styles.muted}`}>Contact phone<input className={inputClass} value={form.contact_phone} disabled={!canSettings} onChange={(e) => setField("contact_phone", e.target.value)} /></label>
              <Field label="Logo" value="Not yet supported" />
            </div>
            {saveError ? <p className={`mt-3 text-xs ${styles.dangerText}`}>{saveError}</p> : null}
            {canSettings ? (
              <div className="mt-4 flex items-center gap-2">
                <Button disabled={!dirty || saving} onClick={() => void saveFacility()}>{saving ? "Saving..." : "Save changes"}</Button>
                {saved ? <span className={`text-xs ${styles.positive}`}>Saved.</span> : null}
              </div>
            ) : (
              <p className={`mt-4 text-xs ${styles.muted}`}>Permission required: settings.manage</p>
            )}
          </Card>
        )}
      </div>
    </section>
  );
}
