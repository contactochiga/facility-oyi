"use client";
import { useEffect, useState } from "react";
import Topbar from "@/components/shell/Topbar";
import FacilityOverviewDashboard, { type OverviewData } from "@/components/overview/FacilityOverviewDashboard";
import cameraService, { type BoundCamera, type CameraEvent } from "@/services/cameraService";
import { facilityService } from "@/services/facilityService";
import { loadFacilityAttentionSnapshot } from "@/services/facilityAttentionService";
import { maintenanceService } from "@/services/maintenanceService";
import { notificationService } from "@/services/notificationService";
import { oyiService } from "@/services/oyiService";
import { utilityService } from "@/services/utilityService";
import { visitorService } from "@/services/visitorService";
import { getCameraEventOccurrenceTime } from "@/lib/oyi-camera-core/core";
import { useContextStore } from "@/store/useContextStore";
import { getContextualGreeting } from "@/lib/contextualGreeting";

const refreshEvent = /device|edge|visitor|maintenance|notification|camera|incident|twin|utility|access/;
type Feed = NonNullable<OverviewData["unavailable"]>[number];

export default function OverviewPage() {
  const { context, error, switching, refresh } = useContextStore();
  const estateId = context?.estate_id;
  const facilityName = String(context?.estate?.name || "").trim() || "your facility";
  return <div className="space-y-3.5 overflow-x-hidden pb-6">
    <div className="hidden sm:block"><Topbar title="Overview" subtitle="Real-time facility operations at a glance"/></div>
    <section className="px-0.5">
      <h1 className="max-w-full break-words text-[17px] font-semibold tracking-[-.03em] text-white">{getContextualGreeting()}, {facilityName} 👋</h1>
      <p className="mt-0.5 text-[11px] text-zinc-500">Here’s what needs your attention across the facility today.</p>
    </section>
    {switching ? <p role="status">Switching estate…</p> : error || !estateId || !context?.actor_id ?
      <div role={error ? "alert" : "status"} className="rounded-lg border border-[var(--ois-border-subtle)] p-3 text-sm">
        {error ? "Estate data unavailable." : "Waiting for verified estate context…"}
        {error ? <button className="ml-3 underline" onClick={() => void refresh()}>Try again</button> : null}
      </div> :
      <EstateOverview key={JSON.stringify([context.actor_id, estateId])} estateId={estateId} facilityName={facilityName}/>}
  </div>;
}

function EstateOverview({ estateId, facilityName }: { estateId: string; facilityName: string }) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [scopeUnavailable, setScopeUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    let running = false;
    let queued = false;
    async function load() {
      if (running) { queued = true; return; }
      running = true;
      const unavailable = new Set<Feed>();
      const read = async <T,>(name: Feed, request: () => Promise<T>, fallback: T): Promise<T> => {
        try { return await request(); } catch { unavailable.add(name); return fallback; }
      };
      try {
        // Some legacy Facility endpoints are scoped by the session, not an
        // explicit estate parameter. Never combine them with a different estate.
        const overview = await facilityService.overview();
        if (!active) return;
        if (String(overview?.estate_id || "") !== estateId) throw new Error("Estate scope unavailable");
        const [homes, buildings, infrastructure, utility, maintenance, visitors, notifications, attention, twin, awareness, inventory] = await Promise.all([
          read("homes", () => facilityService.listHomes(estateId).then(x => x.homes || []), []),
          read("buildings", () => facilityService.listBuildings(estateId).then(x => x.buildings || []), []),
          read("infrastructure", () => facilityService.infrastructureOperations(), null),
          read("utilities", () => utilityService.summary(true).then(result => {
            if (result.estateId !== estateId) throw new Error("Utility estate unavailable");
            return result;
          }), null),
          read("maintenance", () => maintenanceService.list(), []),
          read("visitors", () => visitorService.listToday(true), []),
          read("notifications", () => notificationService.unread(true), []),
          read("attention", () => loadFacilityAttentionSnapshot(), { items: [], partial: true }),
          read("twin", () => facilityService.platformTwin(), null),
          read("awareness", () => oyiService.awareness({ estate_id: estateId }), null),
          read("cameras", () => cameraService.inventoryByEstate(estateId).catch(async () => ({
            cameras: (await cameraService.listByEstate(estateId)).items || [],
          })), { cameras: [] }),
        ]);
        if (!active) return;
        if (attention.partial) unavailable.add("attention");
        if (unavailable.has("cameras")) unavailable.add("cameraEvents");
        const cameras = (inventory.cameras || []) as BoundCamera[];
        const groups = await Promise.all(cameras.slice(0, 8).map(camera =>
          read("cameraEvents", () => cameraService.listEvents(camera.id, { limit: 4, sinceMinutes: 1440 })
            .then(result => (result.events || []).map((event: CameraEvent) => ({
              ...event, camera_name: camera.name, camera_location: camera.location || undefined,
            }))), [])));
        const cameraEvents = groups.flat().sort((a,b) =>
          Date.parse(getCameraEventOccurrenceTime(b)) - Date.parse(getCameraEventOccurrenceTime(a))).slice(0,12);
        if (!active) return;
        setScopeUnavailable(false);
        setData({ loading: false, facilityName, homes, buildings, maintenance, visitors, notifications, cameras,
          cameraEvents, infrastructure, devices: infrastructure?.registry || [],
          utilities: utility?.domains || [], attention: attention.items, twin,
          awareness: awareness?.headline || null, unavailable: [...unavailable] });
      } catch {
        if (active) { setData(null); setScopeUnavailable(true); }
      } finally {
        running = false;
        if (active && queued) { queued = false; void load(); }
      }
    }
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (detail?.estate_id && String(detail.estate_id) !== estateId) return;
      if (refreshEvent.test(String(detail?.event || ""))) void load();
    };
    void load();
    window.addEventListener("facility:realtime-event", onEvent);
    return () => { active = false; window.removeEventListener("facility:realtime-event", onEvent); };
  }, [estateId, facilityName, retry]);

  if (scopeUnavailable) return <div role="alert" className="rounded-lg border border-[var(--ois-border-subtle)] p-3 text-sm">
    Estate data unavailable. The active estate could not be verified.
    <button className="ml-3 underline" onClick={() => { setScopeUnavailable(false); setRetry(x => x + 1); }}>Try again</button>
  </div>;
  if (!data) return <p role="status">Loading estate data…</p>;
  return <>
    {!!data.unavailable?.length && <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
      Some Facility data is unavailable. Unavailable counts are not zero.
      <button className="ml-3 underline" onClick={() => setRetry(x => x + 1)}>Refresh data</button>
    </div>}
    <FacilityOverviewDashboard data={data}/>
  </>;
}
