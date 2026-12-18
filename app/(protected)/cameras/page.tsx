"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, CheckCircle2, Link2, Plus, Search, Server, Shield, TestTube2, X } from "lucide-react";
import OisDrawer from "@/components/ois/OisDrawer";
import OisStatusBadge from "@/components/ois/OisStatusBadge";
import FacilitySectionSlot from "@/components/shell/FacilitySectionSlot";
import { hasPermission } from "@/lib/oyiFoundation";
import { useSessionStore } from "@/store/useSessionStore";
import { useContextStore } from "@/store/useContextStore";
import Button from "@/components/ui/Button";
import CameraCenterDashboard, { CameraSurface, type CameraSection } from "@/components/cameras/CameraCenterDashboard";
import CameraPlayer from "@/components/cameras/CameraPlayer";
import cameraService, { type BoundCamera, type CameraDvr, type CameraEvent, type CameraPrivacyScope, type DiscoveredCamera, type DvrBrand, type DvrChannelDraft } from "@/services/cameraService";
import { getCameraEventOccurrenceTime } from "@/lib/oyi-camera-core/core";
import { facilityService } from "@/services/facilityService";
import type { CameraMediaReference } from "@/lib/oyi-camera-core/media";

const brands: Array<{ value: DvrBrand; label: string }> = [
  { value: "generic_rtsp", label: "Generic RTSP" },
  { value: "hikvision", label: "Hikvision" },
  { value: "dahua", label: "Dahua" },
  { value: "hilook", label: "HiLook" },
  { value: "uniview", label: "Uniview" },
];

function text(value: any, fallback = "Unavailable") {
  const s = String(value ?? "").trim();
  return s || fallback;
}

function state(camera: BoundCamera) {
  return camera.runtimeState;
}

function when(value?: string | null) {
  if (!value) return "No live timestamp";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "No live timestamp" : date.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function tone(value: string) {
  if (["online", "active", "healthy", "ok"].includes(value)) return "stable";
  if (["offline", "error", "failed", "degraded"].includes(value)) return "critical";
  return "warning";
}

function privacyLabel(scope?: string | null) {
  if (scope === "home") return "Home";
  if (scope === "office") return "Office";
  return "Estate";
}

function playbackErrorMessage(requestError: any) {
  const data = requestError?.response?.data || {};
  const raw = String(data.message || data.error || data.reason || requestError?.message || "").toLowerCase();
  const edgeStatus = String(data.edge_status || data.playback?.edge_status || "").toLowerCase();
  const streamStatus = String(data.stream_status || data.playback?.stream_status || "").toLowerCase();
  if (
    /stream runtime unavailable|hls missing|missing hls|waiting_for_edge_runtime|private network|edge/.test(raw) ||
    /missing_hls|offline|unavailable/.test(edgeStatus) ||
    /pending_stream_details|waiting_for_edge_runtime/.test(streamStatus)
  ) {
    return "This camera source is on a private network. Deploy an Oyi Edge node on the same LAN.";
  }
  return data.error || data.message || requestError?.message || "Playback unavailable for this camera.";
}

export default function CamerasPage() {
  const { user, token } = useSessionStore();
  const { context, switching, error: scopeError } = useContextStore();
  const estateId = token && user?.id && !switching && !scopeError && context?.surface === "facility" && context.actor_id === user.id && context.estate_id === user.estate_id ? context.estate_id : null;
  const canView = hasPermission(user, "cameras.view");
  const canManage = hasPermission(user, "cameras.manage");
  const [section, setSection] = useState<CameraSection>("overview");
  const revision = useRef(0);
  const [coverage, setCoverage] = useState({ inventory: false, recorders: false, events: false, media: false, edge: false });
  const [items, setItems] = useState<BoundCamera[]>([]);
  const [dvrs, setDvrs] = useState<CameraDvr[]>([]);
  const [events, setEvents] = useState<Array<CameraEvent & { camera_name?: string; camera_location?: string; thumbnail_url?: string | null }>>([]);
  const [edgeNodes, setEdgeNodes] = useState<Array<Record<string, any>>>([]);
  const [mediaSummary, setMediaSummary] = useState({ count: 0, bytes: 0, evidence: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [source, setSource] = useState<"dvr" | "camera">("dvr");
  const [step, setStep] = useState(1);
  const [scanResults, setScanResults] = useState<DiscoveredCamera[]>([]);
  const [scanning, setScanning] = useState(false);
  const [cidr, setCidr] = useState("192.168.1.0/24");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [location, setLocation] = useState("");
  const [credentialRef, setCredentialRef] = useState("local:generic-rtsp-main");
  const [edgeNodeId, setEdgeNodeId] = useState("");
  const [binding, setBinding] = useState<DiscoveredCamera | null>(null);
  const [bindName, setBindName] = useState("");
  const [playing, setPlaying] = useState<BoundCamera | null>(null);
  const [profileCamera, setProfileCamera] = useState<BoundCamera | null>(null);
  const [profileState, setProfileState] = useState<Record<string, any> | null>(null);
  const [query, setQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"all" | CameraPrivacyScope>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "online" | "offline">("all");
  const [validation, setValidation] = useState<Record<string, string>>({});

  const [dvrName, setDvrName] = useState("Main DVR");
  const [brand, setBrand] = useState<DvrBrand>("generic_rtsp");
  const [dvrIp, setDvrIp] = useState("");
  const [dvrPort, setDvrPort] = useState("554");
  const [channelCount, setChannelCount] = useState("4");
  const [channels, setChannels] = useState<DvrChannelDraft[]>([]);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    if (!estateId || !canView) return;
    const key = ++revision.current;
    setLoading(true);
    const [inventory, infrastructure] = await Promise.allSettled([
      cameraService.inventoryByEstate(estateId).then(value => {
        if (!value.ok || !Array.isArray(value.cameras)) throw new Error("Camera inventory unavailable");
        return { cameras: value.cameras, dvrs: Array.isArray(value.dvrs) ? value.dvrs : null };
      }).catch(async () => {
        const fallback = await cameraService.listByEstate(estateId);
        if (!fallback.ok || !Array.isArray(fallback.items)) throw new Error("Camera inventory unavailable");
        return { cameras: fallback.items, dvrs: null };
      }),
      facilityService.infrastructureOperations(),
    ]);
    if (key !== revision.current) return;
    const cameraRows = inventory.status === "fulfilled" ? inventory.value.cameras : null;
    const edge = infrastructure.status === "fulfilled" && infrastructure.value.estate?.id === estateId &&
      infrastructure.value.sources?.edge_nodes?.available === true && Array.isArray(infrastructure.value.edge_nodes)
      ? infrastructure.value.edge_nodes : null;
    const cameraResults = await Promise.all((cameraRows || []).slice(0, 12).map(async camera => {
      const [eventResult, mediaResult] = await Promise.allSettled([
        cameraService.listEvents(camera.id, { limit: 8, sinceMinutes: 24 * 60 }),
        cameraService.listMedia(camera.id, { limit: 20 }),
      ]);
      return {
        events: eventResult.status === "fulfilled" && Array.isArray(eventResult.value.events)
          ? eventResult.value.events.map(event => ({ ...event, camera_name: camera.name || "Camera", camera_location: camera.location || undefined })) : null,
        media: mediaResult.status === "fulfilled" && Array.isArray(mediaResult.value.items) ? mediaResult.value.items : null,
      };
    }));
    if (key !== revision.current) return;
    const mediaRows = cameraResults.flatMap(result => result.media ?? []) as CameraMediaReference[];
    const eventRows = cameraResults.flatMap(result => result.events ?? []).sort((left, right) =>
      Date.parse(getCameraEventOccurrenceTime(right)) - Date.parse(getCameraEventOccurrenceTime(left))).slice(0, 40);
    const hydratedEvents = await Promise.all(eventRows.slice(0, 8).map(async event => {
      const media = event.media?.find((item: CameraMediaReference) => item.available && ["thumbnail", "snapshot", "event_snapshot"].includes(item.kind));
      if (!media) return event;
      const access = media.accessUrl ? media : await cameraService.createMediaAccess(media.id).catch(() => null);
      return { ...event, thumbnail_url: access?.accessUrl || null };
    }));
    if (key !== revision.current) return;
    setItems(cameraRows || []);
    setDvrs(inventory.status === "fulfilled" ? inventory.value.dvrs || [] : []);
    setEdgeNodes(edge || []);
    setEvents([...hydratedEvents, ...eventRows.slice(8)]);
    setMediaSummary({ count: mediaRows.length, bytes: mediaRows.reduce((sum, item) => sum + Number(item.sizeBytes || 0), 0), evidence: mediaRows.filter(item => item.retention === "evidence" || item.preservedAt).length });
    setCoverage({ inventory: cameraRows !== null, recorders: inventory.status === "fulfilled" && inventory.value.dvrs !== null,
      events: cameraRows !== null && cameraResults.every(result => result.events !== null),
      media: cameraRows !== null && cameraResults.every(result => result.media !== null), edge: edge !== null });
    setLoading(false);
  }, [estateId, canView]);

  useEffect(() => {
    void load();
    let timer: number | undefined;
    const onRealtime = (event: Event) => {
      const name = String((event as CustomEvent)?.detail?.event || "");
      if (!/camera|security|incident|notification/.test(name)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 300);
    };
    window.addEventListener("facility:realtime-event", onRealtime);
    return () => { ++revision.current; window.clearTimeout(timer); window.removeEventListener("facility:realtime-event", onRealtime); };
  }, [load]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((camera) => {
      const s = state(camera);
      const scope = camera.scope as CameraPrivacyScope;
      const matchesScope = scopeFilter === "all" || scope === scopeFilter;
      const matchesStatus = statusFilter === "all" || (statusFilter === "online" ? ["online", "active", "healthy", "ok"].includes(s) : ["offline", "error", "failed", "degraded"].includes(s));
      const haystack = [camera.name, camera.ip, camera.location, camera.nvrId, camera.channel, camera.edgeNodeId].map((x) => String(x || "").toLowerCase()).join(" ");
      return matchesScope && matchesStatus && (!needle || haystack.includes(needle));
    });
  }, [items, query, scopeFilter, statusFilter]);

  function resetImport() {
    setStep(1);
    setSource("dvr");
    setTestResult(null);
    setChannels([]);
    setUsername("");
    setPassword("");
  }

  async function runDvrTest() {
    if (!estateId || !canManage) return;
    setWorking(true);
    setError(null);
    try {
      const result = await cameraService.testDvr({ estateId, name: dvrName, brand, ip_address: dvrIp, port: Number(dvrPort || 554), username, password, channel_count: Number(channelCount || 0) });
      setTestResult(result.message);
      setChannels(result.channels?.length ? result.channels : Array.from({ length: Math.max(0, Number(channelCount || 0)) }, (_, index) => ({ channel_number: index + 1, camera_name: `Channel ${index + 1}`, location: "", privacy_scope: "facility" as const, enabled: true })));
      setStep(3);
    } catch (requestError: any) {
      const msg = requestError?.response?.data?.message || requestError?.response?.data?.error || requestError?.message || "DVR test failed.";
      setTestResult(msg);
      setError(msg);
    } finally {
      setWorking(false);
    }
  }

  async function saveDvr() {
    if (!estateId || !canManage) return;
    setWorking(true);
    setError(null);
    try {
      const result = await cameraService.importDvr({ estateId, name: dvrName, brand, ip_address: dvrIp, port: Number(dvrPort || 554), username, password, channel_count: Number(channelCount || channels.length), edge_node_id: edgeNodeId || undefined, channels });
      setPassword("");
      setUsername("");
      setImportOpen(false);
      resetImport();
      setNotice(`${result.cameras.length} camera channels imported. Edge registry is ready for runtime generation.`);
      await load();
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || requestError?.message || "Unable to import DVR.");
    } finally {
      setWorking(false);
    }
  }

  async function scan() {
    if (!estateId || !canManage) return;
    setScanning(true);
    setError(null);
    try {
      if (!estateId || !edgeNodeId) throw new Error("Select an estate and enter its Oyi Edge node ID.");
      const result = await cameraService.scan({ estateId, edgeNodeId, cidr, credentialRef: credentialRef || undefined });
      setScanResults(result.items || []);
      if (!result.items?.length) setNotice("No cameras were returned by the selected Oyi Edge node.");
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || requestError?.message || "Camera scan unavailable.");
    } finally {
      setScanning(false);
    }
  }

  async function bind() {
    if (!binding || !estateId || !canManage) return;
    try {
      await cameraService.provision(binding.discoveryId, { name: bindName || binding.name || "Camera", location: location || undefined, scope: "facility", credentialRef: credentialRef || undefined });
      setBinding(null);
      setScanOpen(false);
      setPassword("");
      setUsername("");
      setNotice("Camera provisioned into the canonical estate registry.");
      await load();
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || requestError?.message || "Unable to bind camera.");
    }
  }

  async function openPlayback(camera: BoundCamera) {
    if (!estateId || !canView || !items.some(item => item.id === camera.id)) return;
    setPlaying(camera);
    setError(null);
    try {
      await cameraService.getPlayback(camera.id);
    } catch (requestError: any) {
      setError(playbackErrorMessage(requestError));
    }
  }

  async function validate(camera: BoundCamera) {
    if (!estateId || !canManage || !items.some(item => item.id === camera.id)) return;
    setValidation((prev) => ({ ...prev, [camera.id]: "Checking" }));
    try {
      const result = await cameraService.validateStream(camera.id);
      setValidation((prev) => ({ ...prev, [camera.id]: `${result.status}: ${result.reason}` }));
    } catch (requestError: any) {
      setValidation((prev) => ({ ...prev, [camera.id]: requestError?.response?.data?.reason || requestError?.response?.data?.error || "Validation failed" }));
    }
  }

  async function openProfile(camera: BoundCamera) {
    if (!estateId || !canView || !items.some(item => item.id === camera.id)) return;
    setProfileState(null);
    setProfileCamera(camera);
    const result = await cameraService.getAiProfile(camera.id).catch(() => ({ ok: false }));
    setProfileState("profile" in result ? result.profile || null : null);
  }

  return (
    <div className="camera-workspace mx-auto max-w-6xl space-y-4 text-[var(--ink)]">
      <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-xl font-semibold sm:text-2xl">Cameras</h1><p className="mt-1 text-sm text-[var(--muted)]">View cameras, review events, and check Edge and media status.</p></div>
      {estateId && canView && canManage && <Button onClick={() => { resetImport(); setImportOpen(true); }} className="gap-2"><Plus className="h-4 w-4" /> Add camera source</Button>}</header>
      <FacilitySectionSlot><nav aria-label="Cameras sections" className="flex gap-2 overflow-x-auto border-b border-[var(--line)] py-1">{([["overview","Overview"],["inventory","Inventory"],["events","Events"],["edge","Health, Edge & media"]] as const).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)} className="shrink-0 rounded-lg px-3 py-2 text-sm hover:bg-[var(--sel)] aria-pressed:bg-[var(--sel)]">{label}</button>)}</nav></FacilitySectionSlot>
      {!estateId || !canView ? <p role="status" className="text-sm text-[var(--muted)]">{!estateId ? "Waiting for verified Facility context." : "Your role does not have permission to view cameras."}</p> : <>
      {error ? <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-[var(--ink)]">{error}</div> : null}
      {notice ? <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-[var(--ink)]">{notice}</div> : null}

      <CameraCenterDashboard section={section} coverage={coverage} canManage={canManage} cameras={items} dvrs={dvrs} events={events} edgeNodes={edgeNodes} media={mediaSummary} loading={loading} query={query} scopeFilter={scopeFilter} statusFilter={statusFilter} filtered={filtered} validation={validation} onQuery={setQuery} onScope={(value) => setScopeFilter(value as "all" | CameraPrivacyScope)} onStatus={(value) => setStatusFilter(value as "all" | "online" | "offline")} onOpenCamera={(camera) => void openPlayback(camera)} onValidate={(camera) => void validate(camera)} onProfile={(camera) => void openProfile(camera)} onImportCamera={() => setScanOpen(true)} />

      {importOpen && canManage ? <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"><section className="max-h-[90vh] w-full max-w-5xl overflow-auto rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5"><header className="flex justify-between gap-3"><div><h2 className="text-lg font-semibold text-[var(--ink)]">Import camera source</h2><p className="mt-1 text-sm text-[var(--muted)]">Import DVR/NVR channels or a standalone camera. Raw passwords are cleared after save.</p></div><button type="button" onClick={() => setImportOpen(false)}><X className="h-4 w-4 text-[var(--muted)]" /></button></header><div className="mt-5 flex flex-wrap gap-2">{[1, 2, 3, 4, 5].map((n) => <span key={n} className={`rounded-full border px-3 py-1 text-xs ${step === n ? "border-sky-400/30 bg-sky-500/10 text-[var(--fcp-link)]" : "border-[var(--line)] text-[var(--muted)]"}`}>Step {n}</span>)}</div>{step === 1 ? <div className="mt-6 grid gap-3 sm:grid-cols-2"><button type="button" onClick={() => { setSource("dvr"); setStep(2); }} className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6 text-left hover:border-sky-400/30"><Server className="h-6 w-6 text-[var(--fcp-link)]" /><p className="mt-4 text-base font-semibold text-[var(--ink)]">Import DVR/NVR</p><p className="mt-2 text-sm text-[var(--muted)]">Create DVR record, channel cameras, credential reference, and Edge registry entries.</p></button><button type="button" onClick={() => { setSource("camera"); setImportOpen(false); setScanOpen(true); }} className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6 text-left hover:border-sky-400/30"><Camera className="h-6 w-6 text-[var(--fcp-link)]" /><p className="mt-4 text-base font-semibold text-[var(--ink)]">Import Camera</p><p className="mt-2 text-sm text-[var(--muted)]">Scan ONVIF/RTSP cameras or bind a standalone source.</p></button></div> : null}{step === 2 && source === "dvr" ? <div className="mt-6 grid gap-3 sm:grid-cols-2"><input value={dvrName} onChange={(e) => setDvrName(e.target.value)} placeholder="DVR Name" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none" /><select value={brand} onChange={(e) => setBrand(e.target.value as DvrBrand)} className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none">{brands.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select><input value={dvrIp} onChange={(e) => setDvrIp(e.target.value)} placeholder="IP Address" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none" /><input value={dvrPort} onChange={(e) => setDvrPort(e.target.value)} placeholder="Port" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none" /><input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none" /><input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" type="password" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none" /><input value={channelCount} onChange={(e) => setChannelCount(e.target.value)} placeholder="Channel count" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none" /><input value={edgeNodeId} onChange={(e) => setEdgeNodeId(e.target.value)} placeholder="Edge node ID" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none" /><div className="sm:col-span-2 flex justify-end gap-2"><Button variant="ghost" className="camera-quiet-action" onClick={() => setStep(1)}>Back</Button><Button onClick={() => void runDvrTest()} disabled={working || !dvrIp || !channelCount} className="gap-2"><TestTube2 className="h-4 w-4" /> {working ? "Testing" : "Test Connection"}</Button></div>{testResult ? <p className="sm:col-span-2 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-sm text-[var(--ink)]">{testResult}</p> : null}</div> : null}{step === 3 ? <div className="mt-6 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5"><div className="flex items-center gap-3"><CheckCircle2 className="h-5 w-5 text-emerald-300" /><div><p className="text-sm font-semibold text-[var(--ink)]">DVR discovery result</p><p className="text-xs text-[var(--muted)]">Channels found: {channels.length} · ONVIF: provided by source · RTSP: prepared</p></div></div><div className="mt-5 flex justify-end gap-2"><Button variant="ghost" className="camera-quiet-action" onClick={() => setStep(2)}>Back</Button><Button onClick={() => setStep(4)}>Import channels</Button></div></div> : null}{step === 4 ? <div className="mt-6 space-y-3"><p className="text-sm text-[var(--muted)]">Name channels and assign privacy scope before saving.</p>{channels.map((channel, index) => <div key={channel.channel_number} className="grid gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3 sm:grid-cols-5"><span className="py-3 text-sm text-[var(--ink)]">Channel {channel.channel_number}</span><input value={channel.camera_name} onChange={(e) => setChannels((prev) => prev.map((item, i) => i === index ? { ...item, camera_name: e.target.value } : item))} className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] outline-none sm:col-span-2" /><input value={channel.location || ""} onChange={(e) => setChannels((prev) => prev.map((item, i) => i === index ? { ...item, location: e.target.value } : item))} placeholder="Location" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] outline-none" /><select value={channel.privacy_scope} onChange={(e) => setChannels((prev) => prev.map((item, i) => i === index ? { ...item, privacy_scope: e.target.value as CameraPrivacyScope } : item))} className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] outline-none"><option value="facility">Estate</option><option value="home">Home</option><option value="office">Office</option></select></div>)}<div className="flex justify-end gap-2"><Button variant="ghost" className="camera-quiet-action" onClick={() => setStep(3)}>Back</Button><Button onClick={() => setStep(5)}>Review</Button></div></div> : null}{step === 5 ? <div className="mt-6 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5"><Shield className="h-5 w-5 text-[var(--fcp-link)]" /><p className="mt-3 text-sm text-[var(--ink)]">Ready to save {channels.length} channels for {dvrName}.</p><p className="mt-2 text-xs text-[var(--muted)]">The backend will store a credential reference only. Password fields will be cleared from this screen after save.</p><div className="mt-5 flex justify-end gap-2"><Button variant="ghost" className="camera-quiet-action" onClick={() => setStep(4)}>Back</Button><Button onClick={() => void saveDvr()} disabled={working}>{working ? "Saving" : "Save DVR and Channels"}</Button></div></div> : null}</section></div> : null}

      {scanOpen && canManage ? <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"><section className="w-full max-w-3xl rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5"><header className="flex justify-between gap-3"><div><h2 className="text-lg font-semibold text-[var(--ink)]">Discover standalone camera</h2><p className="mt-1 text-sm text-[var(--muted)]">An authorized Oyi Edge node performs private-network discovery.</p></div><button type="button" onClick={() => setScanOpen(false)}><X className="h-4 w-4 text-[var(--muted)]" /></button></header><div className="mt-5 grid gap-3 sm:grid-cols-3"><input value={cidr} onChange={(e) => setCidr(e.target.value)} placeholder="Private subnet" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)]" /><input value={edgeNodeId} onChange={(e) => setEdgeNodeId(e.target.value)} placeholder="Oyi Edge node ID" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)]" /><input value={credentialRef} onChange={(e) => setCredentialRef(e.target.value)} placeholder="Edge credential reference" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)]" /></div><Button onClick={() => void scan()} disabled={scanning || !estateId || !edgeNodeId} className="mt-4 gap-2"><Search className="h-4 w-4" /> {scanning ? "Waiting for Edge…" : "Run Edge discovery"}</Button><div className="mt-4 grid gap-2">{scanResults.map((camera) => <button key={camera.discoveryId} type="button" onClick={() => { setBinding(camera); setBindName(camera.name || ""); }} className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-3 text-left hover:border-sky-400/30"><p className="text-sm text-[var(--ink)]">{camera.name}</p><p className="text-xs text-[var(--muted)]">{camera.provider} · {camera.onvifAvailable ? "ONVIF available" : "ONVIF unavailable"} · {camera.rtspAvailable ? "Stream available at Edge" : "Stream unavailable"}</p></button>)}</div></section></div> : null}
      {binding && canManage ? <div className="fixed inset-0 z-[60] grid place-items-center bg-black/75 p-4 backdrop-blur-sm"><section className="w-full max-w-xl rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5"><h2 className="text-lg font-semibold text-[var(--ink)]">Provision camera</h2><div className="mt-5 grid gap-3 sm:grid-cols-2"><input value={bindName} onChange={(e) => setBindName(e.target.value)} placeholder="Camera name" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none" /><input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location e.g. Main Gate" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none" /><input value={credentialRef} onChange={(e) => setCredentialRef(e.target.value)} placeholder="Edge credential reference" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[var(--ink)] outline-none sm:col-span-2" /></div><p className="mt-3 text-xs text-[var(--muted)]">{binding.provider} · Private connectivity and credentials remain on Oyi Edge.</p><footer className="mt-5 flex justify-end gap-2"><Button variant="ghost" className="camera-quiet-action" onClick={() => setBinding(null)}>Cancel</Button><Button onClick={() => void bind()} disabled={binding.requiresAuthentication && !credentialRef}><Link2 className="mr-2 h-4 w-4" /> Provision Camera</Button></footer></section></div> : null}
      <OisDrawer appearance="workspace" open={Boolean(playing)} onClose={() => setPlaying(null)} title={playing?.name || playing?.ip || "Camera playback"} subtitle={playing ? `${text(playing.location || playing.ip, "Camera source")} · ${privacyLabel(playing.scope)}` : undefined} width="lg">
        {playing ? <div className="space-y-4"><CameraSurface className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm text-[var(--ink)]">{text(playing.location || playing.name, "Camera source")}</p><p className="mt-2 text-xs text-[var(--muted)]">Playback tokens are requested by the player and are not displayed.</p></div><OisStatusBadge status={tone(state(playing))} label={state(playing)} className="uppercase" /></div></CameraSurface><CameraPlayer cameraId={playing.id} variant="hero" /></div> : null}
      </OisDrawer>
      <OisDrawer appearance="workspace" open={Boolean(profileCamera)} onClose={() => setProfileCamera(null)} title="AI profile" subtitle={profileCamera ? (profileCamera.name || profileCamera.ip || undefined) : undefined} width="md">
        {profileCamera ? <div className="space-y-4"><CameraSurface className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm text-[var(--ink)]">{profileCamera.location || profileCamera.ip || "Camera source"}</p><p className="mt-2 text-xs text-[var(--muted)]">AI metadata only. No stream control changes are performed here.</p></div><OisStatusBadge status={tone(state(profileCamera))} label={state(profileCamera)} className="uppercase" /></div></CameraSurface>{profileState ? <pre className="max-h-80 overflow-auto rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3 text-xs text-[var(--ink)]">{JSON.stringify(profileState, null, 2)}</pre> : <p className="rounded-xl border border-dashed border-[var(--line)] p-4 text-sm text-[var(--muted)]">AI profile backend is not configured for this camera yet.</p>}</div> : null}
      </OisDrawer>
      </>}
    </div>
  );
}
