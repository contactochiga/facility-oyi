"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Droplets, RefreshCw, Wrench } from "lucide-react";
import OisStatusBadge from "@/components/ois/OisStatusBadge";
import Topbar from "@/components/shell/Topbar";
import { deviceService, type FacilityDevice } from "@/services/deviceService";
import { maintenanceService, type MaintenanceItem } from "@/services/maintenanceService";

type Feed<T> = { state: "loading" | "unavailable" } | { state: "ready"; rows: T[] };

const waterTerms = /\b(?:water|plumb\w*|pump\w*|tank\w*|borehole\w*|leak\w*|pipe\w*|drain\w*|sewage|sink\w*|toilet\w*|valve\w*)\b/i;
const closedStatuses = new Set(["completed", "verified", "resolved", "closed", "cancelled"]);
const sectionClass = "min-w-0 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--card)] text-[var(--ink)]";
const rowsClass = "divide-y divide-[var(--line)] border-t border-[var(--line)]";
const rowClass = "flex flex-wrap items-center gap-2.5 px-4 py-3";
const quietClass = "text-[var(--muted)]";

function words(value: unknown) {
  return String(value ?? "").trim().toLowerCase().replace(/[_-]/g, " ");
}
function readable(value: unknown, fallback: string) {
  const normalized = words(value);
  return normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : fallback;
}
function isWaterDevice(device: FacilityDevice) {
  return waterTerms.test([device.name, device.type, device.category, device.device_family, device.device_type].map(words).join(" "));
}
function isWaterTicket(ticket: MaintenanceItem) {
  return waterTerms.test([ticket.title, ticket.category, ticket.description].map(words).join(" "));
}
function isClosed(ticket: MaintenanceItem) {
  return closedStatuses.has(words(ticket.status));
}
function dateLabel(value?: string | null) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
}
function deviceStatus(device: FacilityDevice) {
  const status = words(device.status);
  const health = words(device.health_status || device.provider_health);
  if (["offline", "unavailable", "down"].includes(status)) return { tone: "unavailable", label: readable(status, "Unavailable") };
  if (["degraded", "error", "fault", "failed", "warning", "offline", "unavailable", "down"].some(value => value === status || value === health)) {
    return { tone: "warning", label: readable(health && !["healthy", "ok"].includes(health) ? health : status, "Needs attention") };
  }
  if (["online", "active", "healthy", "live"].includes(status)) return { tone: "stable", label: readable(status, "Online") };
  return { tone: "unavailable", label: status === "unknown" ? "Status not reported" : readable(status, "Status not reported") };
}

function FeedNotice({ state, empty, unavailable }: { state: Feed<never>["state"]; empty: string; unavailable: string }) {
  return (
    <p role={state === "unavailable" ? "alert" : state === "loading" ? "status" : undefined}
      className={`border-t border-[var(--line)] px-4 py-5 text-sm ${quietClass}`}>
      {state === "loading" ? "Loading…" : state === "unavailable" ? unavailable : empty}
    </p>
  );
}

export default function WaterPage() {
  const [devices, setDevices] = useState<Feed<FacilityDevice>>({ state: "loading" });
  const [tickets, setTickets] = useState<Feed<MaintenanceItem>>({ state: "loading" });
  const [revision, setRevision] = useState(0);
  const loading = devices.state === "loading" || tickets.state === "loading";

  useEffect(() => {
    let active = true;
    setDevices({ state: "loading" });
    setTickets({ state: "loading" });
    void deviceService.list().then(
      rows => { if (active) setDevices(Array.isArray(rows) ? { state: "ready", rows } : { state: "unavailable" }); },
      () => { if (active) setDevices({ state: "unavailable" }); },
    );
    void maintenanceService.list().then(
      rows => { if (active) setTickets(Array.isArray(rows) ? { state: "ready", rows } : { state: "unavailable" }); },
      () => { if (active) setTickets({ state: "unavailable" }); },
    );
    return () => { active = false; };
  }, [revision]);

  const waterDevices = devices.state === "ready" ? devices.rows.filter(isWaterDevice) : [];
  const waterTickets = tickets.state === "ready" ? tickets.rows.filter(isWaterTicket) : [];
  const openCount = waterTickets.filter(ticket => !isClosed(ticket)).length;
  const orderedTickets = [...waterTickets].sort((a, b) =>
    Number(isClosed(a)) - Number(isClosed(b)) || (b.created_at || "").localeCompare(a.created_at || ""));
  const needsAttention = waterDevices.filter(device => deviceStatus(device).tone === "warning" || words(device.status) === "offline").length;

  return (
    <div className="space-y-4" data-water-workspace>
      <Topbar title="Water" subtitle="Water infrastructure and maintenance" />
      <section aria-labelledby="water-devices-heading" className={sectionClass}>
        <div className="flex flex-wrap items-start justify-between gap-2 px-4 py-4">
          <div>
            <h2 id="water-devices-heading" className="flex items-center gap-2 text-sm font-semibold">
              <Droplets className="size-4 text-[var(--fcp-accent)]" aria-hidden="true" /> Water devices
            </h2>
            <p className={`mt-1 text-sm ${quietClass}`}>
              {devices.state === "ready" && waterDevices.length ? `${waterDevices.length} registered · ${needsAttention} need attention` : "Pumps, tanks, valves and other water equipment."}
            </p>
          </div>
          <button type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] px-2.5 text-xs font-medium hover:bg-[var(--panel)] disabled:opacity-60">
            <RefreshCw className="size-3.5" aria-hidden="true" /> Refresh
          </button>
        </div>
        {waterDevices.length ? (
          <ul className={rowsClass}>
            {waterDevices.map(device => {
              const status = deviceStatus(device);
              return (
                <li key={device.id} className={rowClass}>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium">{device.name || "Unnamed water device"}</p>
                    <p className={`mt-0.5 break-words text-xs ${quietClass}`}>
                      {readable(device.type || device.category, "Type not reported")} · {device.room || "Location not reported"}
                    </p>
                  </div>
                  <OisStatusBadge status={status.tone} label={status.label} size="md" />
                </li>
              );
            })}
          </ul>
        ) : <FeedNotice state={devices.state} empty="No water devices are registered." unavailable="Water device data is unavailable. Try Refresh." />}
      </section>

      <section aria-labelledby="water-maintenance-heading" className={sectionClass}>
        <div className="flex flex-wrap items-start justify-between gap-2 px-4 py-4">
          <div>
            <h2 id="water-maintenance-heading" className="flex items-center gap-2 text-sm font-semibold">
              <Wrench className="size-4 text-[var(--fcp-accent)]" aria-hidden="true" /> Water maintenance
            </h2>
            <p className={`mt-1 text-sm ${quietClass}`}>
              {tickets.state === "ready" && waterTickets.length ? `${openCount} open · Showing the latest water requests` : "Water-related requests from Maintenance."}
            </p>
          </div>
          <Link href="/maintenance" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-1.5 text-xs font-medium text-[var(--fcp-accent)] hover:bg-[var(--panel)]">
            Open Maintenance <ChevronRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
        {orderedTickets.length ? (
          <ul className={rowsClass}>
            {orderedTickets.slice(0, 8).map(ticket => (
              <li key={ticket.id} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{ticket.title || "Water maintenance request"}</p>
                  {dateLabel(ticket.created_at) ? <p className={`mt-0.5 text-xs ${quietClass}`}>{dateLabel(ticket.created_at)}</p> : null}
                </div>
                <OisStatusBadge status={words(ticket.status) === "cancelled" ? "unavailable" : isClosed(ticket) ? "completed" : "pending"}
                  label={readable(ticket.status, "Status not reported")} size="md" />
              </li>
            ))}
          </ul>
        ) : <FeedNotice state={tickets.state} empty="No water maintenance requests found." unavailable="Water maintenance data is unavailable. Try Refresh." />}
      </section>
      <p className={`px-1 text-xs ${quietClass}`}>Live pressure, tank levels and meter readings are not available here.</p>
    </div>
  );
}
