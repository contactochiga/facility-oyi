"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import OisCard from "@/components/ois/OisCard";
import OisDrawer from "@/components/ois/OisDrawer";
import OisStatusBadge from "@/components/ois/OisStatusBadge";
import FacilitySectionSlot from "@/components/shell/FacilitySectionSlot";
import Topbar from "@/components/shell/Topbar";
import Button from "@/components/ui/Button";
import { formatMoney } from "@/lib/format";
import { facilityService, type EstateServicePaymentRow, type InfrastructureServiceAccountRow, type InfrastructureServiceEventRow, type InfrastructureServiceTransactionRow } from "@/services/facilityService";
import { serviceConfigService, type ServiceConfig, type ServiceConfigPricingInput } from "@/services/serviceConfigService";
import { ChevronDown, ChevronRight, Droplets, Flame, Globe2, Home, Landmark, Search, Wifi, Zap } from "lucide-react";

const SERVICE_LABELS: Record<string, string> = {
  utility_token: "Electricity",
  water_service: "Water Supply",
  gas_service: "Gas",
  internet_service: "Internet",
  fiber_internet: "Fiber / ISP",
  generator_recovery: "Generator Recovery",
  solar_battery_service: "Solar / Battery",
  service_charge: "Estate Fees",
  other_facility_fees: "Facility Services",
};

// Facility <-> Consumer Utilities acceptance: each utility type needs
// different pricing semantics, not one universal tariff form. This maps
// each service_key to the typed pricing UI it should show. Types not
// listed here (generator_recovery, solar_battery_service) keep the
// original generic unit_cost/unit_name/billing_mode fields -- they were
// not part of the typed-pricing scope, and forcing them into one of these
// shapes without a clear commercial model would be guessing.
type PricingKind = "electricity" | "water" | "gas" | "subscription" | "recurring" | "generic";

function pricingKindFor(serviceKey: string): PricingKind {
  if (serviceKey === "utility_token") return "electricity";
  if (serviceKey === "water_service") return "water";
  if (serviceKey === "gas_service") return "gas";
  if (serviceKey === "internet_service" || serviceKey === "fiber_internet") return "subscription";
  if (serviceKey === "service_charge" || serviceKey === "other_facility_fees") return "recurring";
  return "generic";
}

const PRICING_KIND_LABELS: Record<Exclude<PricingKind, "generic">, { rateLabel: string; defaultUnit: string; unitEditable: boolean }> = {
  electricity: { rateLabel: "Rate (₦ / kWh)", defaultUnit: "kWh", unitEditable: false },
  water: { rateLabel: "Rate (₦ / m³)", defaultUnit: "m3", unitEditable: false },
  gas: { rateLabel: "Rate", defaultUnit: "kg", unitEditable: true },
  subscription: { rateLabel: "Price", defaultUnit: "", unitEditable: false },
  recurring: { rateLabel: "Amount", defaultUnit: "", unitEditable: false },
};

function emptyPlanRow() {
  return { plan_name: "", rate_amount: "", billing_frequency: "monthly", provider: "" };
}

const SERVICE_DOMAINS = [
  {
    key: "power",
    title: "Power & Energy",
    description: "Electricity, generator recovery, and solar continuity services.",
    serviceKeys: ["utility_token", "generator_recovery", "solar_battery_service"],
    iconKey: "power",
  },
  {
    key: "water",
    title: "Water",
    description: "Water supply, borehole, and metering readiness.",
    serviceKeys: ["water_service"],
    iconKey: "water",
  },
  {
    key: "internet",
    title: "Internet",
    description: "Fiber, ISP, and bandwidth-linked resident subscriptions.",
    serviceKeys: ["internet_service", "fiber_internet"],
    iconKey: "internet",
  },
  {
    key: "gas",
    title: "Gas",
    description: "Gas supply, refill readiness, and household continuity.",
    serviceKeys: ["gas_service"],
    iconKey: "gas",
  },
  {
    key: "fees",
    title: "Estate Fees",
    description: "Dues, levies, and service-charge policy execution.",
    serviceKeys: ["service_charge"],
    iconKey: "fees",
  },
  {
    key: "facility",
    title: "Facility Services",
    description: "Waste, sanitation, parking, and operational service support.",
    serviceKeys: ["other_facility_fees"],
    iconKey: "facility",
  },
  {
    key: "custom",
    title: "Custom",
    description: "Reserved for future resident-consumable services and special programs.",
    serviceKeys: [],
    iconKey: "custom",
  },
] as const;

const DOMAIN_FILTERS = ["All", ...SERVICE_DOMAINS.map((domain) => domain.title)] as const;
const STATUS_FILTERS = ["All", "Ready", "Pending", "Issues"] as const;


function toneFor(value?: string | null) {
  const text = String(value || "").toLowerCase();
  if (/unsupported|offline|unavailable|cancelled|inactive|not_ready/.test(text)) return "unavailable";
  if (/issue|failed|warning|degraded|blocked|manual_review/.test(text)) return "warning";
  if (/^(ready|stable|active|available|online|completed|healthy|paid|settled|success)$/.test(text)) return "stable";
  return "pending";
}

function textFor(value: unknown, fallback = "Pending source") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function when(value?: string | null) {
  if (!value) return "No recent activity";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "No recent activity"
    : date.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function eventLabel(eventType: string) {
  if (eventType === "service.account.provisioned") return "Service Provisioned";
  if (eventType === "service.assignment.created") return "Service Assignment Created";
  if (eventType === "service.status.changed") return "Service Status Changed";
  if (eventType === "service.vending.ready") return "Vending Ready";
  if (eventType === "service.transaction.initiated") return "Transaction Initiated";
  if (eventType === "service.transaction.failed") return "Transaction Failed";
  if (eventType === "service.issue.reported") return "Issue Reported";
  if (eventType === "wallet.service_payment.updated") return "Payment Updated";
  if (eventType === "home.service_registry.updated") return "Registry Updated";
  if (eventType === "service.config.updated") return "Policy Updated";
  return eventType.replace(/\./g, " ");
}

function serviceDomainFor(serviceKey?: string | null) {
  const key = String(serviceKey || "").trim();
  return SERVICE_DOMAINS.find((domain) => (domain.serviceKeys as readonly string[]).includes(key)) || SERVICE_DOMAINS[SERVICE_DOMAINS.length - 1];
}

function matchesStatusFilter(account: InfrastructureServiceAccountRow, filter: (typeof STATUS_FILTERS)[number]) {
  if (filter === "All") return true;
  const haystack = `${account.status} ${account.vending_readiness} ${account.provider_health} ${account.last_transaction_status}`.toLowerCase();
  if (filter === "Ready") return /ready|stable|active/.test(haystack);
  if (filter === "Pending") return /pending|manual_review|setup/.test(haystack);
  return /issue|failed|warning|blocked|unsupported|degraded|offline/.test(haystack);
}

function policyMeta(config: ServiceConfig) {
  const raw = config.metadata && typeof config.metadata === "object" ? config.metadata : {};
  const policy = raw.policy && typeof raw.policy === "object" ? raw.policy : {};
  return {
    domain: String(policy.domain || serviceDomainFor(config.service_key).title),
    childLabel: String(policy.child_label || SERVICE_LABELS[config.service_key] || config.title || "Service"),
    policyLabel: String(policy.policy_label || `${SERVICE_LABELS[config.service_key] || config.title || "Service"} policy`),
    providerLane: String(policy.provider_lane || "provider"),
    version: String(policy.version || "v1"),
    effectiveFrom: String(policy.effective_from || config.updated_at || config.created_at || ""),
  };
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return <div className="min-w-0 border-t border-[var(--line)] py-3">
    <dt className="text-xs font-medium text-[var(--muted)]">{label}</dt>
    <dd className="mt-1 break-words text-sm text-[var(--ink)]">{value}</dd>
  </div>;
}

function UtilityDetailGroup({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-2">
    <h3 className="text-sm font-semibold text-[var(--ink)]">{title}</h3>
    <dl className="grid gap-x-5 sm:grid-cols-2">{children}</dl>
  </section>;
}

function UtilityFormGroup({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <fieldset className="min-w-0 border-t border-[var(--line)] pt-3">
    <legend className="pr-3 text-sm font-semibold text-[var(--ink)]">{title}</legend>
    {description ? <p className="mb-3 text-[13px] leading-5 text-[var(--muted)]">{description}</p> : null}
    <div className="grid gap-3 sm:grid-cols-2">{children}</div>
  </fieldset>;
}

function inputClassName() {
  return "h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 text-sm text-[var(--ink)] outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--fcp-accent)]";
}

function UtilityIcon({ serviceKey }: { serviceKey: string }) {
  const Icon = serviceKey === "water_service" ? Droplets : serviceKey === "gas_service" ? Flame : /internet|fiber/.test(serviceKey) ? Wifi : serviceKey === "service_charge" ? Landmark : Zap;
  return <Icon className="h-4 w-4" />;
}

function recordStatus(value?: string | null) {
  const status = String(value ?? "").trim().replace(/[_-]+/g, " ");
  return status ? status[0].toUpperCase() + status.slice(1) : "Not reported";
}

function UtilityRecordRow({ title, description, meta, status }: {
  title: ReactNode;
  description: ReactNode;
  meta: ReactNode;
  status?: string | null;
}) {
  return <div data-utility-record className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-t border-[var(--line)] bg-[var(--card)] px-3 py-3 text-[var(--ink)] sm:px-4">
    <div className="min-w-0 flex-1">
      <p className="break-words text-sm font-medium">{title}</p>
      <p className="mt-0.5 break-words text-sm tabular-nums">{description}</p>
      <p className="mt-1 break-words text-xs text-[var(--muted)]">{meta}</p>
    </div>
    <span className="max-w-full shrink-0 break-words rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 py-1 text-xs font-medium text-[var(--ink)]">{recordStatus(status)}</span>
  </div>;
}

function UtilityRecordGroup({ title, caption, children }: { title: string; caption: string; children: ReactNode }) {
  return <section className="overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--card)]">
    <header className="px-3 py-3 sm:px-4"><h3 className="text-sm font-semibold">{title}</h3><p className="mt-0.5 text-xs text-[var(--muted)]">{caption}</p></header>
    {children}
  </section>;
}

const VIEWS = ["Homes & meters", "Service policies", "Providers", "Transactions"] as const;

function UtilitiesRegistryWorkspace({
  configs, transactions, payments, providers, filtered, activeDomain, setActiveDomain,
  search, setSearch, scopedHome, onClearScope, loading, error, onRefresh, onSelectAccount, onSelectPolicy,
}: {
  configs: ServiceConfig[];
  transactions: InfrastructureServiceTransactionRow[];
  payments: EstateServicePaymentRow[];
  providers: Array<{ name: string; health: string; connected: number }>;
  filtered: InfrastructureServiceAccountRow[];
  activeDomain: (typeof DOMAIN_FILTERS)[number];
  setActiveDomain: (value: (typeof DOMAIN_FILTERS)[number]) => void;
  search: string;
  scopedHome: string | null;
  onClearScope: () => void;
  setSearch: (value: string) => void;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onSelectAccount: (account: InfrastructureServiceAccountRow) => void;
  onSelectPolicy: (policy: ServiceConfig) => void;
}) {
  const [view, setView] = useState<(typeof VIEWS)[number]>(VIEWS[0]);
  const [expandedHomes, setExpandedHomes] = useState<Set<string>>(new Set());
  const homes = useMemo(() => {
    const groups = new Map<string, InfrastructureServiceAccountRow[]>();
    for (const account of filtered) {
      const key = account.home_id ? `home:${account.home_id}` : `account:${account.id}`;
      groups.set(key, [...(groups.get(key) ?? []), account]);
    }
    return [...groups.entries()].map(([key, services]) => ({
      key, label: textFor(services[0]?.home_label, services[0]?.home_id ? "Home assigned" : "Unassigned service"),
      services, attention: services.filter((account) => matchesStatusFilter(account, "Issues")).length,
    })).sort((a, b) => a.label.localeCompare(b.label));
  }, [filtered]);

  function toggleHome(key: string) {
    setExpandedHomes(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  return <>
    <FacilitySectionSlot>
      <nav aria-label="Utilities workspace" className="overflow-x-auto rounded-[9px] border border-[var(--line)] bg-[var(--card)] px-2">
        <div className="flex min-w-max">
          {VIEWS.map(label => <button key={label} type="button" aria-current={view === label ? "page" : undefined} aria-pressed={view === label} onClick={() => setView(label)} className={`border-b-2 px-4 py-3 text-[13px] font-medium ${view === label ? "border-[var(--fcp-accent)] text-[var(--ink)]" : "border-transparent text-[var(--muted)] hover:text-[var(--ink)]"}`}>{label}</button>)}
        </div>
      </nav>
    </FacilitySectionSlot>
    <section data-utilities-workspace aria-label={view} className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--card)] text-[var(--ink)]">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
        <div>
          <h2 className="text-sm font-semibold">{view}</h2>
          <p className="mt-0.5 text-[13px] text-[var(--muted)]">{{
            "Homes & meters": "Open a home to see its meters and utility accounts.",
            "Service policies": "Manage tariffs, billing and electricity purchase settings.",
            Providers: "See provider health and linked accounts.",
            Transactions: "Review settlement status and recorded wallet payments.",
          }[view]}</p>
        </div>
        <Button variant="ghost" className="h-9 px-3" onClick={onRefresh} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</Button>
      </header>
      {error ? <p role="alert" className="mx-4 mb-4 rounded-lg border border-amber-500/35 px-3 py-2 text-sm text-[var(--ink)]">{error}</p> : null}
      {view === "Homes & meters" ? <>
        {scopedHome ? <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-4 py-2 text-sm"><span>Selected home{homes[0] ? `: ${homes[0].label}` : ""}</span><button type="button" onClick={onClearScope} className="text-[var(--fcp-link)] underline">Show all homes</button></div> : null}
        <div className="flex flex-wrap gap-2 border-t border-[var(--line)] px-4 py-3">
          <label className="flex h-10 min-w-48 flex-1 items-center gap-2 rounded-lg border border-[var(--line)] px-3 md:max-w-sm">
            <Search className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
            <input aria-label="Search utility accounts" value={search} onChange={event => { setExpandedHomes(new Set()); setSearch(event.target.value); }} placeholder="Search home, meter or resident" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--muted)]" />
          </label>
          <select aria-label="Utility type" value={activeDomain} onChange={event => setActiveDomain(event.target.value as (typeof DOMAIN_FILTERS)[number])} className={`max-w-full sm:w-auto ${inputClassName()}`}>
            {DOMAIN_FILTERS.map(category => <option key={category} value={category}>{category === "All" ? "All utilities" : category}</option>)}
          </select>
        </div>
        <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
          {homes.map(home => {
            const expanded = Boolean(scopedHome || search.trim()) !== expandedHomes.has(home.key);
            return <section key={home.key} data-utility-home={home.key}>
              <button type="button" aria-expanded={expanded} onClick={() => toggleHome(home.key)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--panel)]">
                <Home className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <strong className="block break-words text-sm font-medium">{home.label}</strong>
                  <span className="text-xs text-[var(--muted)]">{home.services.length} {home.services.length === 1 ? "account" : "accounts"}{home.attention ? ` · ${home.attention} need review` : ""}</span>
                </span>
                {expanded ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}
              </button>
              {expanded ? <div className="mx-4 mb-2 border-l border-[var(--line)] pl-2 sm:ml-8">
                {home.services.map(account => <button type="button" key={account.id} onClick={() => onSelectAccount(account)} className="flex w-full flex-wrap items-center gap-2 rounded-lg p-2.5 text-left hover:bg-[var(--panel)]">
                  <span className="shrink-0 text-[var(--fcp-accent)]"><UtilityIcon serviceKey={account.service_key} /></span>
                  <span className="min-w-0 flex-1">
                    <strong className="block break-words text-sm font-medium">{SERVICE_LABELS[account.service_key] || account.service_title}</strong>
                    <span className="block break-words text-xs text-[var(--muted)]">{textFor(account.meter_number || account.identifier || account.account_number, "No meter or account number")}{account.provider ? ` · ${account.provider}` : ""}</span>
                  </span>
                  <OisStatusBadge status={toneFor(account.vending_readiness || account.status)} label={textFor(account.vending_readiness || account.status, "Not reported")} />
                </button>)}
              </div> : null}
            </section>;
          })}
        </div>
        {!homes.length && !loading && !error ? <p className="px-4 py-10 text-center text-sm text-[var(--muted)]">No utility accounts match this view.</p> : null}
      </> : null}
      {view === "Service policies" ? <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
        {configs.map(policy => <button type="button" key={policy.service_key} onClick={() => onSelectPolicy(policy)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--panel)]">
          <span className="shrink-0 text-[var(--fcp-accent)]"><UtilityIcon serviceKey={policy.service_key} /></span>
          <span className="min-w-0 flex-1"><strong className="block break-words text-sm font-medium">{policy.title || SERVICE_LABELS[policy.service_key] || policy.service_key}</strong><span className="text-xs text-[var(--muted)]">{policyMeta(policy).domain}</span></span>
          <OisStatusBadge status={policy.active ? "stable" : "pending"} label={policy.active ? "Active" : "Inactive"} />
          <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
        </button>)}
        {!configs.length && !loading && !error ? <p className="px-4 py-10 text-center text-sm text-[var(--muted)]">No service policies found.</p> : null}
      </div> : null}
      {view === "Providers" ? <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
        {providers.map(provider => <div key={provider.name} className="flex flex-wrap items-center gap-3 px-4 py-3">
          <Globe2 className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
          <span className="min-w-0 flex-1"><strong className="block break-words text-sm font-medium">{provider.name}</strong><span className="text-xs text-[var(--muted)]">{provider.connected} linked</span></span>
          <OisStatusBadge status={toneFor(provider.health)} label={textFor(provider.health, "Not reported")} />
        </div>)}
        {!providers.length && !loading && !error ? <p className="px-4 py-10 text-center text-sm text-[var(--muted)]">No providers found.</p> : null}
      </div> : null}
      {view === "Transactions" ? <div className="space-y-4 border-t border-[var(--line)] p-4">
        <div><h3 className="mb-2 text-sm font-medium">Service transactions</h3>
          {transactions.map(row => <UtilityRecordRow key={row.id} title={textFor(SERVICE_LABELS[row.service_key || ""] || row.transaction_type, "Service transaction")} description={row.amount == null ? "No amount recorded" : formatMoney(Number(row.amount), row.currency || "NGN")} meta={`Settlement: ${recordStatus(row.settlement_status)} · ${when(row.created_at)}`} status={row.status} />)}
          {!transactions.length && !loading && !error ? <p className="text-sm text-[var(--muted)]">No service transactions recorded.</p> : null}
        </div>
        <div><h3 className="mb-2 text-sm font-medium">Wallet payments</h3>
          {payments.map(row => <UtilityRecordRow key={row.id} title={textFor(row.service_title || SERVICE_LABELS[row.service_key || ""], "Wallet payment")} description={row.amount == null ? "No amount recorded" : formatMoney(Number(row.amount), "NGN")} meta={`${textFor(row.home_label || row.home_name, "Home not reported")} · ${when(row.created_at)}`} status={row.status} />)}
          {!payments.length && !loading && !error ? <p className="text-sm text-[var(--muted)]">No wallet payments recorded.</p> : null}
        </div>
      </div> : null}
    </section>
  </>;
}

export default function FacilityInfrastructureServicesPage() {
  const [loading, setLoading] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estateId, setEstateId] = useState("");
  const [configs, setConfigs] = useState<ServiceConfig[]>([]);
  const [accounts, setAccounts] = useState<InfrastructureServiceAccountRow[]>([]);
  const [payments, setPayments] = useState<EstateServicePaymentRow[]>([]);
  const [transactions, setTransactions] = useState<InfrastructureServiceTransactionRow[]>([]);
  const [events, setEvents] = useState<InfrastructureServiceEventRow[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<InfrastructureServiceAccountRow | null>(null);
  const [policySaved, setPolicySaved] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [selectedPolicy, setSelectedPolicy] = useState<ServiceConfig | null>(null);
  const [policyDraft, setPolicyDraft] = useState({
    title: "",
    suggested_amount: "",
    unit_cost: "",
    unit_name: "",
    billing_mode: "fixed",
    policyVersion: "v1",
    effectiveFrom: "",
    resident_purchases_enabled: false,
    minimum_purchase_amount: "",
    maximum_purchase_amount: "",
    fixed_fee: "",
    percentage_fee: "",
    tax_percentage: "",
    fulfilment_method: "token",
    vending_mode: "facility",
    issuer_name: "",
    support_contact: "",
    pricing_rate_amount: "",
    pricing_unit_name: "",
    pricing_payment_timing: "",
    pricing_billing_frequency: "monthly",
    pricing_provider: "",
    pricing_plans: [emptyPlanRow()],
  });
  const [activeDomain, setActiveDomain] = useState<(typeof DOMAIN_FILTERS)[number]>("All");
  const [search, setSearch] = useState("");
  const [scopedHome, setScopedHome] = useState<string | null>(null);
  function clearScope() {
    const url = new URL(window.location.href);
    url.searchParams.delete("home_id");
    window.history.replaceState(null, "", url);
    setScopedHome(null);
  }

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const overview = await facilityService.overview();
      const nextEstateId = String((overview as any)?.estate?.id || (overview as any)?.estate_id || "").trim();
      if (!nextEstateId) throw new Error("Facility scope is unavailable. Refresh to try again.");
      setEstateId(nextEstateId);
      const [configResult, accountResult, paymentResult, transactionResult, eventResult] = await Promise.all([
        serviceConfigService.list(),
        facilityService.listInfrastructureServiceAccounts({ estate_id: nextEstateId }),
        facilityService.listEstateServicePayments(nextEstateId, 20),
        facilityService.listInfrastructureServiceTransactions(nextEstateId, 40),
        facilityService.listInfrastructureServiceEvents(nextEstateId, 40),
      ]);
      if (configResult.error || ![configResult.configs, accountResult.accounts, paymentResult.payments, transactionResult.transactions, eventResult.events].every(Array.isArray)) {
        throw new Error("Utility records are unavailable. Refresh to try again.");
      }
      setConfigs(configResult.configs || []);
      setAccounts(accountResult.accounts || []);
      setPayments(paymentResult.payments || []);
      setTransactions(transactionResult.transactions || []);
      setEvents(eventResult.events || []);
    } catch (err: any) {
      setError(err?.message || "Failed to load infrastructure services");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const home = new URLSearchParams(window.location.search).get("home_id");
    if (home && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(home)) setScopedHome(home.toLowerCase());
    void load();
  }, []);

  useEffect(() => {
    const onRealtime = (event: Event) => {
      const name = String((event as CustomEvent)?.detail?.event || "");
      if (/utility|service|wallet|provider/.test(name)) void load();
    };
    window.addEventListener("facility:realtime-event", onRealtime);
    return () => window.removeEventListener("facility:realtime-event", onRealtime);
  }, []);

  useEffect(() => {
    if (!selectedPolicy) return;
    const meta = policyMeta(selectedPolicy);
    const electricity = selectedPolicy.metadata?.electricity && typeof selectedPolicy.metadata.electricity === "object" ? selectedPolicy.metadata.electricity : {};
    const kind = pricingKindFor(selectedPolicy.service_key);
    const plans = selectedPolicy.pricing_plans || [];
    const primaryPlan = plans.find((plan) => plan.pricing_type !== "subscription") || null;
    const subscriptionPlans = plans.filter((plan) => plan.pricing_type === "subscription");
    setPolicyDraft({
      title: selectedPolicy.title || SERVICE_LABELS[selectedPolicy.service_key] || "Service policy",
      suggested_amount: String(selectedPolicy.suggested_amount ?? ""),
      unit_cost: selectedPolicy.unit_cost == null ? "" : String(selectedPolicy.unit_cost),
      unit_name: String(selectedPolicy.unit_name || ""),
      billing_mode: String(selectedPolicy.billing_mode || "fixed"),
      policyVersion: meta.version,
      effectiveFrom: meta.effectiveFrom ? meta.effectiveFrom.slice(0, 16) : "",
      resident_purchases_enabled: Boolean(electricity.resident_purchases_enabled),
      minimum_purchase_amount: electricity.minimum_purchase_amount == null ? "" : String(electricity.minimum_purchase_amount),
      maximum_purchase_amount: electricity.maximum_purchase_amount == null ? "" : String(electricity.maximum_purchase_amount),
      fixed_fee: electricity.fixed_fee == null ? "" : String(electricity.fixed_fee),
      percentage_fee: electricity.percentage_fee == null ? "" : String(electricity.percentage_fee),
      tax_percentage: electricity.tax_percentage == null ? "" : String(electricity.tax_percentage),
      fulfilment_method: String(electricity.fulfilment_method || "token"),
      vending_mode: String(electricity.vending_mode || "facility"),
      issuer_name: String(electricity.issuer_name || ""),
      support_contact: String(electricity.support_contact || ""),
      pricing_rate_amount: primaryPlan ? String(primaryPlan.rate_amount ?? "") : "",
      pricing_unit_name: primaryPlan?.unit_name || (kind !== "generic" ? PRICING_KIND_LABELS[kind]?.defaultUnit || "" : ""),
      pricing_payment_timing: primaryPlan?.payment_timing || "",
      pricing_billing_frequency: primaryPlan?.billing_frequency || "monthly",
      pricing_provider: primaryPlan?.provider || "",
      pricing_plans: subscriptionPlans.length
        ? subscriptionPlans.map((plan) => ({
            plan_name: plan.plan_name || "",
            rate_amount: String(plan.rate_amount ?? ""),
            billing_frequency: plan.billing_frequency || "monthly",
            provider: plan.provider || "",
          }))
        : [emptyPlanRow()],
    });
  }, [selectedPolicy]);

  const providerRows = useMemo(() => {
    const byProvider = new Map<string, {
      name: string;
      type: string;
      health: string;
      connected: number;
      provisioning: number;
      transactions: number;
      lastSync: string | null;
    }>();
    for (const account of accounts) {
      const name = account.provider || "Provider pending";
      const current = byProvider.get(name) || {
        name,
        type: textFor(account.provider_type, "service provider"),
        health: account.provider_health || "unknown",
        connected: 0,
        provisioning: 0,
        transactions: 0,
        lastSync: null,
      };
      current.connected += account.linked ? 1 : 0;
      current.provisioning += /pending|setup|manual_review/.test(String(account.status || account.vending_readiness || "").toLowerCase()) ? 1 : 0;
      current.transactions += transactions.filter((row) => row.provider === account.provider).length;
      current.lastSync = current.lastSync && account.last_activity_at
        ? (new Date(current.lastSync) > new Date(account.last_activity_at) ? current.lastSync : account.last_activity_at)
        : current.lastSync || account.last_activity_at || null;
      if (/offline|degraded|issues|unsupported/.test(String(account.provider_health || "").toLowerCase())) current.health = account.provider_health || current.health;
      byProvider.set(name, current);
    }
    return [...byProvider.values()];
  }, [accounts, transactions]);

  const filteredAccounts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return accounts
      .filter((account) => !scopedHome || account.home_id === scopedHome)
      .filter((account) => activeDomain === "All" || serviceDomainFor(account.service_key).title === activeDomain)
      .filter((account) => {
        if (!query) return true;
        return `${account.resident_name} ${account.home_label} ${account.service_title} ${account.identifier} ${account.meter_number} ${account.account_number} ${account.provider} ${account.tariff_profile} ${account.billing_profile} ${account.status}`
          .toLowerCase()
          .includes(query);
      })
      .slice()
      .sort((a, b) => {
        return String(b.last_activity_at || "").localeCompare(String(a.last_activity_at || ""));
      });
  }, [accounts, activeDomain, scopedHome, search]);

  async function savePolicy() {
    if (!selectedPolicy || !estateId) return;
    setSavingPolicy(true);
    setPolicySaved(false);
    setPolicyError(null);
    const nextMetadata = {
      ...(selectedPolicy.metadata || {}),
      policy: {
        ...(selectedPolicy.metadata?.policy || {}),
        version: policyDraft.policyVersion.trim() || "v1",
        effective_from: policyDraft.effectiveFrom || new Date().toISOString(),
      },
      ...(selectedPolicy.service_key === "utility_token" ? {
        electricity: {
          ...(selectedPolicy.metadata?.electricity || {}),
          resident_purchases_enabled: Boolean(policyDraft.resident_purchases_enabled),
          tariff_per_kwh: policyDraft.unit_cost === "" ? null : Number(policyDraft.unit_cost),
          minimum_purchase_amount: policyDraft.minimum_purchase_amount === "" ? null : Number(policyDraft.minimum_purchase_amount),
          maximum_purchase_amount: policyDraft.maximum_purchase_amount === "" ? null : Number(policyDraft.maximum_purchase_amount),
          fixed_fee: policyDraft.fixed_fee === "" ? null : Number(policyDraft.fixed_fee),
          percentage_fee: policyDraft.percentage_fee === "" ? null : Number(policyDraft.percentage_fee),
          tax_percentage: policyDraft.tax_percentage === "" ? null : Number(policyDraft.tax_percentage),
          fulfilment_method: policyDraft.fulfilment_method,
          vending_mode: policyDraft.vending_mode,
          issuer_name: policyDraft.issuer_name.trim() || null,
          support_contact: policyDraft.support_contact.trim() || null,
          effective_from: policyDraft.effectiveFrom || new Date().toISOString(),
        },
      } : {}),
    };
    const kind = pricingKindFor(selectedPolicy.service_key);
    let pricing: ServiceConfigPricingInput | undefined;
    if (kind === "electricity" || kind === "water" || kind === "gas") {
      if (policyDraft.pricing_rate_amount !== "") {
        pricing = {
          pricing_type: "usage_based",
          unit_name: policyDraft.pricing_unit_name.trim() || PRICING_KIND_LABELS[kind].defaultUnit,
          rate_amount: Number(policyDraft.pricing_rate_amount),
          payment_timing: policyDraft.pricing_payment_timing || null,
          provider: policyDraft.pricing_provider.trim() || null,
          effective_from: policyDraft.effectiveFrom || null,
        };
      }
    } else if (kind === "recurring") {
      if (policyDraft.pricing_rate_amount !== "") {
        pricing = {
          pricing_type: "recurring",
          rate_amount: Number(policyDraft.pricing_rate_amount),
          billing_frequency: policyDraft.pricing_billing_frequency || "monthly",
          provider: policyDraft.pricing_provider.trim() || null,
          effective_from: policyDraft.effectiveFrom || null,
        };
      }
    } else if (kind === "subscription") {
      const plans = policyDraft.pricing_plans
        .filter((plan) => plan.plan_name.trim() && plan.rate_amount !== "")
        .map((plan) => ({
          plan_name: plan.plan_name.trim(),
          rate_amount: Number(plan.rate_amount),
          billing_frequency: plan.billing_frequency || "monthly",
          provider: plan.provider.trim() || null,
        }));
      if (plans.length) {
        pricing = { pricing_type: "subscription", plans };
      }
    }

    const result = await serviceConfigService.update(selectedPolicy.service_key, {
      estate_id: estateId,
      title: policyDraft.title,
      suggested_amount: policyDraft.suggested_amount === "" ? null : Number(policyDraft.suggested_amount),
      unit_cost: policyDraft.unit_cost === "" ? null : Number(policyDraft.unit_cost),
      unit_name: policyDraft.unit_name || null,
      billing_mode: policyDraft.billing_mode,
      metadata: nextMetadata,
      ...(pricing ? { pricing } : {}),
    });
    setSavingPolicy(false);
    if (result.error) {
      setPolicyError(result.error);
      return;
    }
    if (result.config) {
      setConfigs((current) => current.map((item) => item.service_key === result.config?.service_key ? result.config : item));
      setSelectedPolicy(result.config);
      setPolicySaved(true);
    }
  }

  return (
    <div className="space-y-4">
      <Topbar title="Utilities & Meters" subtitle="Utility accounts, tariffs and payments" />
      <UtilitiesRegistryWorkspace configs={configs} transactions={transactions} payments={payments} providers={providerRows} filtered={filteredAccounts} activeDomain={activeDomain} setActiveDomain={setActiveDomain} search={search} setSearch={setSearch} scopedHome={scopedHome} onClearScope={clearScope} loading={loading} error={error} onRefresh={() => void load()} onSelectAccount={setSelectedAccount} onSelectPolicy={policy => { setPolicyError(null); setPolicySaved(false); setSelectedPolicy(policy); }} />

      <OisDrawer
        appearance="workspace"
        open={Boolean(selectedAccount)}
        onClose={() => setSelectedAccount(null)}
        title={selectedAccount ? textFor(SERVICE_LABELS[selectedAccount.service_key] || selectedAccount.service_title) : "Infrastructure service"}
        subtitle={selectedAccount ? textFor(selectedAccount.home_label, "Service account") : undefined}
        width="sm"
      >
        {selectedAccount ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2" aria-label="Account status">
              <OisStatusBadge status={toneFor(selectedAccount.provider_health)} label={`Provider: ${textFor(selectedAccount.provider_health, "Not reported")}`} />
              <OisStatusBadge status={toneFor(selectedAccount.vending_readiness)} label={`Readiness: ${textFor(selectedAccount.vending_readiness, "Not reported")}`} />
            </div>
            <UtilityDetailGroup title="Account & meter">
              <Field label="Resident" value={textFor(selectedAccount.resident_name, "Not assigned")} />
              <Field label="Home" value={textFor(selectedAccount.home_label, "Not assigned")} />
              <Field label="Meter ID" value={textFor(selectedAccount.meter_number, "Not recorded")} />
              <Field label="Account ID" value={textFor(selectedAccount.account_number, "Not recorded")} />
              <Field label="Provider" value={textFor(selectedAccount.provider, "Not configured")} />
              <Field label="Service reference" value={textFor(selectedAccount.identifier, "Not recorded")} />
            </UtilityDetailGroup>
            <UtilityDetailGroup title="Billing & activity">
              <Field label="Tariff" value={textFor(selectedAccount.tariff_profile, "Not configured")} />
              <Field label="Billing" value={textFor(selectedAccount.billing_profile, "Not configured")} />
              <Field label="Wallet" value={selectedAccount.wallet_linked === true ? "Linked" : selectedAccount.wallet_linked === false ? "Not linked" : "Not reported"} />
              <Field label="Outstanding" value={selectedAccount.outstanding != null ? formatMoney(Number(selectedAccount.outstanding), "NGN") : "Not reported"} />
              <Field label="Last activity" value={when(selectedAccount.last_activity_at)} />
              <Field label="Transaction state" value={textFor(selectedAccount.last_transaction_status, "No transaction yet")} />
            </UtilityDetailGroup>
            {selectedAccount.service_key === "utility_token" || selectedAccount.kct || selectedAccount.kctn ? <details className="rounded-lg border border-[var(--line)] px-3 py-3">
              <summary className="cursor-pointer text-sm font-medium">Meter technical details</summary>
              <dl className="mt-3 grid gap-x-5 sm:grid-cols-2">
                <Field label="KCT" value={textFor(selectedAccount.kct, "Not recorded")} />
                <Field label="KCTN" value={textFor(selectedAccount.kctn, "Not recorded")} />
              </dl>
            </details> : null}
            <UtilityRecordGroup title="Transactions" caption="Recent transactions for this utility at the selected home.">{transactions.filter((item) => Boolean(selectedAccount.home_id) && item.home_id === selectedAccount.home_id && item.service_key === selectedAccount.service_key).slice(0, 6).map((item) => <UtilityRecordRow key={item.id} title={textFor(item.transaction_type, "Service transaction")} description={item.amount != null ? formatMoney(Number(item.amount), item.currency || "NGN") : "No amount recorded"} meta={`Settlement: ${recordStatus(item.settlement_status)} · ${when(item.created_at)}`} status={item.status} />)}{!transactions.some((item) => Boolean(selectedAccount.home_id) && item.home_id === selectedAccount.home_id && item.service_key === selectedAccount.service_key) ? <p className="py-5 text-center text-xs text-[var(--muted)]">No transactions found in the loaded history.</p> : null}</UtilityRecordGroup>
            <UtilityRecordGroup title="History" caption="Recent changes for this utility at the selected home.">{events.filter((item) => Boolean(selectedAccount.home_id) && item.home_id === selectedAccount.home_id && item.service_key === selectedAccount.service_key).slice(0, 6).map((item) => <UtilityRecordRow key={item.id} title={eventLabel(item.event_type)} description={textFor((item.payload as any)?.reason || (item.payload as any)?.status, "Runtime event")} meta={when(item.created_at)} status={typeof item.payload?.status === "string" ? item.payload.status : undefined} />)}{!events.some((item) => Boolean(selectedAccount.home_id) && item.home_id === selectedAccount.home_id && item.service_key === selectedAccount.service_key) ? <p className="py-5 text-center text-xs text-[var(--muted)]">No service events found in the loaded history.</p> : null}</UtilityRecordGroup>
          </div>
        ) : null}
      </OisDrawer>

      <OisDrawer
        appearance="workspace"
        open={Boolean(selectedPolicy)}
        onClose={() => { setSelectedPolicy(null); setPolicyError(null); }}
        title={selectedPolicy ? policyMeta(selectedPolicy).policyLabel : "Infrastructure policy"}
        subtitle={selectedPolicy ? `${policyMeta(selectedPolicy).domain} • ${policyMeta(selectedPolicy).childLabel}` : undefined}
        width="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" className="h-10 rounded-[12px] px-4" onClick={() => { setSelectedPolicy(null); setPolicyError(null); }}>Close</Button>
            <Button className="h-10 rounded-[12px] px-4" onClick={() => void savePolicy()} disabled={savingPolicy || !estateId}>
              {savingPolicy ? "Saving..." : "Save Policy"}
            </Button>
          </div>
        }
      >
        {selectedPolicy ? (
          <div className="space-y-5" data-utility-policy-form onChange={() => setPolicySaved(false)}>
            {policySaved ? <p role="status" className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)]">Policy saved.</p> : null}
            {policyError ? <p role="alert" className="text-sm text-[var(--ink)]">{policyError}</p> : null}
            <OisStatusBadge status={selectedPolicy.active ? "stable" : "pending"} label={selectedPolicy.active ? "Active policy" : "Inactive policy"} />
            <UtilityFormGroup title="Policy details">
              <label className="space-y-2">
                <span className="text-[13px] font-medium text-[var(--ink)]">Policy title</span>
                <input className={inputClassName()} value={policyDraft.title} onChange={(event) => setPolicyDraft((current) => ({ ...current, title: event.target.value }))} />
              </label>
              <label className="space-y-2">
                <span className="text-[13px] font-medium text-[var(--ink)]">Suggested amount</span>
                <input className={inputClassName()} inputMode="decimal" value={policyDraft.suggested_amount} onChange={(event) => setPolicyDraft((current) => ({ ...current, suggested_amount: event.target.value }))} />
              </label>
              <label className="space-y-2">
                <span className="text-[13px] font-medium text-[var(--ink)]">Policy version</span>
                <input className={inputClassName()} value={policyDraft.policyVersion} onChange={(event) => setPolicyDraft((current) => ({ ...current, policyVersion: event.target.value }))} />
              </label>
              <label className="space-y-2 sm:col-span-2">
                <span className="text-[13px] font-medium text-[var(--ink)]">Effective from</span>
                <input className={inputClassName()} type="datetime-local" value={policyDraft.effectiveFrom} onChange={(event) => setPolicyDraft((current) => ({ ...current, effectiveFrom: event.target.value }))} />
              </label>
            </UtilityFormGroup>
            <UtilityFormGroup title="Rates & billing">
              {(() => {
                const kind = pricingKindFor(selectedPolicy.service_key);
                if (kind === "generic") {
                  return (
                    <>
                      <label className="space-y-2">
                        <span className="text-[13px] font-medium text-[var(--ink)]">Unit rate</span>
                        <input className={inputClassName()} inputMode="decimal" value={policyDraft.unit_cost} onChange={(event) => setPolicyDraft((current) => ({ ...current, unit_cost: event.target.value }))} />
                      </label>
                      <label className="space-y-2">
                        <span className="text-[13px] font-medium text-[var(--ink)]">Unit name</span>
                        <input className={inputClassName()} value={policyDraft.unit_name} onChange={(event) => setPolicyDraft((current) => ({ ...current, unit_name: event.target.value }))} />
                      </label>
                      <label className="space-y-2">
                        <span className="text-[13px] font-medium text-[var(--ink)]">Billing mode</span>
                        <select className={inputClassName()} value={policyDraft.billing_mode} onChange={(event) => setPolicyDraft((current) => ({ ...current, billing_mode: event.target.value }))}>
                          <option value="fixed">Fixed</option>
                          <option value="metered">Metered</option>
                          <option value="wallet_only">Wallet only</option>
                        </select>
                      </label>
                    </>
                  );
                }
                if (kind === "electricity" || kind === "water" || kind === "gas") {
                  const labels = PRICING_KIND_LABELS[kind];
                  return (
                    <>
                      <label className="space-y-2">
                        <span className="text-[13px] font-medium text-[var(--ink)]">{labels.rateLabel}</span>
                        <input className={inputClassName()} inputMode="decimal" placeholder="0.00" value={policyDraft.pricing_rate_amount} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_rate_amount: event.target.value }))} />
                      </label>
                      {labels.unitEditable ? (
                        <label className="space-y-2">
                          <span className="text-[13px] font-medium text-[var(--ink)]">Unit</span>
                          <input className={inputClassName()} placeholder={labels.defaultUnit} value={policyDraft.pricing_unit_name} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_unit_name: event.target.value }))} />
                        </label>
                      ) : null}
                      <label className="space-y-2">
                        <span className="text-[13px] font-medium text-[var(--ink)]">Billing mode</span>
                        <select className={inputClassName()} value={policyDraft.pricing_payment_timing} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_payment_timing: event.target.value }))}>
                          <option value="">Not specified</option>
                          <option value="prepaid">Prepaid</option>
                          <option value="postpaid">Postpaid</option>
                        </select>
                      </label>
                      <label className="space-y-2">
                        <span className="text-[13px] font-medium text-[var(--ink)]">Source / provider</span>
                        <input className={inputClassName()} placeholder="e.g. EKEDC Distribution Tariff" value={policyDraft.pricing_provider} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_provider: event.target.value }))} />
                      </label>
                    </>
                  );
                }
                if (kind === "recurring") {
                  return (
                    <>
                      <label className="space-y-2">
                        <span className="text-[13px] font-medium text-[var(--ink)]">Amount</span>
                        <input className={inputClassName()} inputMode="decimal" placeholder="0.00" value={policyDraft.pricing_rate_amount} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_rate_amount: event.target.value }))} />
                      </label>
                      <label className="space-y-2">
                        <span className="text-[13px] font-medium text-[var(--ink)]">Frequency</span>
                        <select className={inputClassName()} value={policyDraft.pricing_billing_frequency} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_billing_frequency: event.target.value }))}>
                          <option value="monthly">Monthly</option>
                          <option value="quarterly">Quarterly</option>
                          <option value="yearly">Yearly</option>
                          <option value="once">One-off</option>
                        </select>
                      </label>
                    </>
                  );
                }
                if (kind === "subscription") {
                  return (
                    <div className="space-y-3 sm:col-span-2">
                      <span className="text-[13px] font-medium text-[var(--ink)]">Plans</span>
                      {policyDraft.pricing_plans.map((plan, index) => (
                        <div key={index} className="grid gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] p-3 sm:grid-cols-2">
                          <input aria-label={`Plan ${index + 1} name`} className={inputClassName()} placeholder="Plan (e.g. 100 Mbps)" value={plan.plan_name} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_plans: current.pricing_plans.map((row, i) => i === index ? { ...row, plan_name: event.target.value } : row) }))} />
                          <input aria-label={`Plan ${index + 1} price`} className={inputClassName()} inputMode="decimal" placeholder="Price" value={plan.rate_amount} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_plans: current.pricing_plans.map((row, i) => i === index ? { ...row, rate_amount: event.target.value } : row) }))} />
                          <select aria-label={`Plan ${index + 1} billing frequency`} className={inputClassName()} value={plan.billing_frequency} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_plans: current.pricing_plans.map((row, i) => i === index ? { ...row, billing_frequency: event.target.value } : row) }))}>
                            <option value="monthly">Monthly</option>
                            <option value="quarterly">Quarterly</option>
                            <option value="yearly">Yearly</option>
                          </select>
                          <div className="flex items-center gap-2">
                            <input aria-label={`Plan ${index + 1} provider`} className={inputClassName()} placeholder="Provider (optional)" value={plan.provider} onChange={(event) => setPolicyDraft((current) => ({ ...current, pricing_plans: current.pricing_plans.map((row, i) => i === index ? { ...row, provider: event.target.value } : row) }))} />
                            {policyDraft.pricing_plans.length > 1 ? (
                              <button type="button" className="shrink-0 text-xs text-[var(--ink)] underline" onClick={() => setPolicyDraft((current) => ({ ...current, pricing_plans: current.pricing_plans.filter((_, i) => i !== index) }))}>Remove</button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                      <button type="button" className="text-sm text-[var(--fcp-link)] underline" onClick={() => setPolicyDraft((current) => ({ ...current, pricing_plans: [...current.pricing_plans, emptyPlanRow()] }))}>+ Add another plan</button>
                    </div>
                  );
                }
                return null;
              })()}
            </UtilityFormGroup>
              {selectedPolicy.service_key === "utility_token" ? (
                <>
                <UtilityFormGroup title="Purchase controls" description="These settings affect eligible resident wallets. A test token can still debit a wallet.">
                  <label className="flex items-center justify-between gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--card)] px-3 py-3 sm:col-span-2">
                    <span>
                      <span className="block text-[13px] font-medium text-[var(--ink)]">Resident purchases</span>
                      <span className="mt-1 block text-xs text-[var(--muted)]">Enable Buy Electricity for eligible home meters.</span>
                    </span>
                    <input type="checkbox" checked={policyDraft.resident_purchases_enabled} onChange={(event) => setPolicyDraft((current) => ({ ...current, resident_purchases_enabled: event.target.checked }))} />
                  </label>
                  <label className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--ink)]">Minimum purchase</span>
                    <input className={inputClassName()} inputMode="decimal" value={policyDraft.minimum_purchase_amount} onChange={(event) => setPolicyDraft((current) => ({ ...current, minimum_purchase_amount: event.target.value }))} />
                  </label>
                  <label className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--ink)]">Maximum purchase</span>
                    <input className={inputClassName()} inputMode="decimal" value={policyDraft.maximum_purchase_amount} onChange={(event) => setPolicyDraft((current) => ({ ...current, maximum_purchase_amount: event.target.value }))} />
                  </label>
                </UtilityFormGroup>
                <UtilityFormGroup title="Fees & taxes">
                  <label className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--ink)]">Fixed fee</span>
                    <input className={inputClassName()} inputMode="decimal" value={policyDraft.fixed_fee} onChange={(event) => setPolicyDraft((current) => ({ ...current, fixed_fee: event.target.value }))} />
                  </label>
                  <label className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--ink)]">Percentage fee</span>
                    <input className={inputClassName()} inputMode="decimal" value={policyDraft.percentage_fee} onChange={(event) => setPolicyDraft((current) => ({ ...current, percentage_fee: event.target.value }))} />
                  </label>
                  <label className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--ink)]">Tax percentage</span>
                    <input className={inputClassName()} inputMode="decimal" value={policyDraft.tax_percentage} onChange={(event) => setPolicyDraft((current) => ({ ...current, tax_percentage: event.target.value }))} />
                  </label>
                </UtilityFormGroup>
                <UtilityFormGroup title="Fulfilment & support" description="A configured mode does not confirm that live vending is available.">
                  <label className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--ink)]">Fulfilment method</span>
                    <select className={inputClassName()} value={policyDraft.fulfilment_method} onChange={(event) => setPolicyDraft((current) => ({ ...current, fulfilment_method: event.target.value }))}>
                      <option value="token">Token</option>
                      <option value="direct_meter_credit">Direct meter credit</option>
                    </select>
                  </label>
                  <label className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--ink)]">Vending mode</span>
                    <select className={inputClassName()} value={policyDraft.vending_mode} onChange={(event) => setPolicyDraft((current) => ({ ...current, vending_mode: event.target.value }))}>
                      <option value="facility">Facility controlled</option>
                      <option value="external_provider">External provider</option>
                      <option value="test">Test tokens (wallet can still be debited)</option>
                    </select>
                  </label>
                  <label className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--ink)]">Receipt issuer</span>
                    <input className={inputClassName()} value={policyDraft.issuer_name} onChange={(event) => setPolicyDraft((current) => ({ ...current, issuer_name: event.target.value }))} />
                  </label>
                  <label className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--ink)]">Support contact</span>
                    <input className={inputClassName()} value={policyDraft.support_contact} onChange={(event) => setPolicyDraft((current) => ({ ...current, support_contact: event.target.value }))} />
                  </label>
                </UtilityFormGroup>
                </>
              ) : null}
          </div>
        ) : null}
      </OisDrawer>
    </div>
  );
}
