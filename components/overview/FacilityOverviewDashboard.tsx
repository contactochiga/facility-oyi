"use client";
import { useState, type ReactNode } from "react";
import styles from "./FacilityOverviewDashboard.module.css";
import Link from "next/link";
import { Activity,AlertTriangle,Building2,Camera,Cpu,DoorOpen,Droplets,Gauge,Home,Layers3,ShieldAlert,ShieldCheck,Users,Wrench,Zap } from "lucide-react";
import { Cell,Pie,PieChart,ResponsiveContainer } from "recharts";
import OisStatusBadge from "@/components/ois/OisStatusBadge";
import type { BoundCamera,CameraEvent } from "@/services/cameraService";
import type { FacilityAttentionItem } from "@/services/facilityAttentionService";
import { LunaEmbeddedTwinLazy } from "@/components/twin/luna/LunaEmbeddedTwinLazy";
import { resolveFacilityTwin } from "@/components/twin/luna/facilityTwinRegistry";

export type OverviewFeed = "homes" | "buildings" | "infrastructure" | "utilities" | "maintenance" | "visitors" | "notifications" | "attention" | "twin" | "awareness" | "cameras" | "cameraEvents";
const isUnavailable = (d: OverviewData, ...feeds: OverviewFeed[]) => feeds.some(feed => d.unavailable?.includes(feed));
const count = (d: OverviewData, value: number, ...feeds: OverviewFeed[]) => isUnavailable(d, ...feeds) ? "Unavailable" : value;
export type OverviewData={loading:boolean;facilityName:string;homes:any[];buildings:any[];devices:any[];maintenance:any[];visitors:any[];cameras:BoundCamera[];cameraEvents:Array<CameraEvent&{camera_name?:string;camera_location?:string}>;notifications:any[];attention:FacilityAttentionItem[];infrastructure:any|null;utilities:any[];twin:any|null;awareness?:string|null;visualMode?:string;unavailable?:OverviewFeed[]};
const low=(v:unknown)=>String(v??"").toLowerCase();
const online=(x:any)=>/^(online|active|healthy|live|ready)$/.test(low(x?.runtimeState||x?.status||x?.health?.status));
const offline=(x:any)=>/offline|failed|error|unavailable|disconnected/.test(low(x?.runtimeState||x?.status||x?.health?.status));
const closed=(x:any)=>/closed|completed|resolved|cancelled|verified/.test(low(x?.status));
function when(v?:string|null){if(!v||!Number.isFinite(Date.parse(v)))return"Time unavailable";const m=Math.floor((Date.now()-Date.parse(v))/60000);return m<1?"Just now":m<60?`${m} min ago`:m<1440?`${Math.floor(m/60)} hr ago`:new Date(v).toLocaleDateString()}

function Panel({ title, meta, children, className = "" }: { title: string; meta?: ReactNode; children: ReactNode; className?: string }) {
  return <section data-overview-panel className={`${styles.panel} ${className}`}>
    <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="text-sm font-semibold">{title}</h2>{meta}
    </header>
    {children}
  </section>;
}

function Metric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: ReactNode; detail: string }) {
  return <div className={styles.metric} data-overview-panel>
    <span aria-hidden="true" className={styles.icon}>{icon}</span>
    <div className="min-w-0">
      <p className={styles.muted}>{label}</p>
      <p className="text-base font-semibold leading-snug">{value}</p>
      <p className={styles.muted}>{detail}</p>
    </div>
  </div>;
}

function Empty({ icon, title, detail, href }: { icon: ReactNode; title: string; detail: string; href?: string }) {
  return <div className={styles.empty}>
    <span aria-hidden="true" className={styles.icon}>{icon}</span>
    <div className="min-w-0">
      <p className="text-sm font-medium">{title}</p>
      <p className={`mt-0.5 ${styles.muted}`}>{detail}</p>
      {href ? <Link href={href} className={`mt-1.5 inline-block ${styles.link}`}>Open workspace →</Link> : null}
    </div>
  </div>;
}

function Operations({ d }: { d: OverviewData }) {
  const places = [...d.buildings, ...d.homes].slice(0, 6);
  const facts = [
    ["Devices", count(d,d.devices.length,"infrastructure")],
    ["Cameras", count(d,d.cameras.length,"cameras")],
    ["Open work", count(d,d.maintenance.filter(x=>!closed(x)).length,"maintenance")],
    ["Visitors", count(d,d.visitors.length,"visitors")],
    ["Alerts", count(d,d.attention.length,"attention")],
  ];
  return <div className="space-y-3">
    {places.length ? <div className={styles.tiles}>{places.map((p,i) =>
      <article key={String(p.id || i)} className={styles.tile}>
        <Building2 aria-hidden="true" className={`h-4 w-4 ${styles.link}`}/>
        <p className="mt-1.5 text-sm font-medium">{p.name || `Area ${i+1}`}</p>
        <p className={styles.muted}>{isUnavailable(d,"infrastructure") ? "System mapping unavailable" :
          d.devices.filter(x=>String(x.building_id||x.home_id||"")===String(p.id)).length+" mapped systems"}</p>
      </article>
    )}</div> : <Empty icon={<Layers3/>} title={isUnavailable(d,"buildings","homes")?"Building or unit data unavailable":"Facility structure is ready to be mapped"} detail="See registered buildings and units in the Buildings workspace." href="/estate-structure"/>}
    <dl className={styles.facts}>{facts.map(([label,value])=><div key={label}><dt className={styles.muted}>{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
  </div>;
}

const MODES = ["Operations","Twin","Cameras","Occupancy","Infrastructure"] as const;
type Mode = (typeof MODES)[number];

function LiveView({ d }: { d: OverviewData }) {
  const [mode,setMode] = useState<Mode>((MODES.find(item=>item===d.visualMode)) || "Operations");
  const infra = [...(d.infrastructure?.registry||[]), ...(d.infrastructure?.edge_nodes||[])];
  const twinAvailability = resolveFacilityTwin(d.facilityName);
  return <Panel title="Live Facility View">
    <div role="group" aria-label="Facility views" className={styles.tabs}>
      {MODES.map(item=><button type="button" key={item} onClick={()=>setMode(item)} aria-pressed={mode===item}>{item}</button>)}
    </div>
    <div className="mt-3">
      {mode==="Operations" ? <Operations d={d}/> :
      mode==="Twin" ? (twinAvailability.available ?
        <LunaEmbeddedTwinLazy label={twinAvailability.label||d.facilityName||"Building"}/> :
        <Empty icon={<Layers3/>} title={isUnavailable(d,"twin")?"Digital Twin status unavailable":"Digital Twin not configured"} detail="A spatial model is optional for this facility." href="/digital-twin"/>) :
      mode==="Cameras" ? (d.cameras.length ?
        <div className={styles.tiles}>{d.cameras.slice(0,6).map(c=>
          <Link href="/cameras" key={c.id} className={`${styles.tile} ${styles.tileLink}`}>
            <Camera aria-hidden="true" className={`h-4 w-4 ${styles.link}`}/>
            <p className="mt-1.5 text-sm font-medium">{c.name}</p>
            <p className={styles.muted}>{c.location||"Location not assigned"}</p>
            <OisStatusBadge status={c.runtimeState==="online"?"stable":c.runtimeState==="degraded"?"warning":"unavailable"} label={c.runtimeState||"Unknown"}/>
          </Link>)}</div> :
        <Empty icon={<Camera/>} title={isUnavailable(d,"cameras")?"Camera inventory unavailable":"No cameras connected"} detail="Open Camera Center to check camera status. Overview does not start streams." href="/cameras"/>) :
      mode==="Occupancy" ? <div>
        <div className={styles.metrics}>
          <Metric icon={<Users/>} label="Visitors" value={count(d,d.visitors.length,"visitors")} detail="Today"/>
          <Metric icon={<DoorOpen/>} label="Active access" value={count(d,d.visitors.filter(x=>/active|approved|entered/.test(low(x.status))).length,"visitors")} detail="Sessions"/>
          <Metric icon={<Home/>} label="Homes / units" value={count(d,d.homes.length,"homes")} detail="Registered"/>
        </div>
        <p className={`mt-3 ${styles.muted}`}>These counts describe access activity and registered units, not physical occupancy.</p>
      </div> : infra.length ?
        <div className={styles.tiles}>{infra.slice(0,9).map((x:any,i:number)=><article key={String(x.id||x.node_id||i)} className={styles.tile}>
          <Cpu aria-hidden="true" className={`h-4 w-4 ${styles.link}`}/>
          <p className="mt-1.5 text-sm font-medium">{x.name||x.label||x.node_id||"Infrastructure"}</p>
          <p className={styles.muted}>{x.status||x.health?.status||(typeof x.health==="string"?x.health:"Unknown")}</p>
        </article>)}</div> :
        <Empty icon={<Cpu/>} title={isUnavailable(d,"infrastructure")?"Infrastructure data unavailable":"No infrastructure connected"} detail="Check devices and Edge nodes in Assets." href="/hardware-devices"/>}
    </div>
  </Panel>;
}

const QUICK_LINKS = [
  ["/estate-structure","Manage buildings",Building2],
  ["/cameras","Camera Center",Camera],
  ["/maintenance","Maintenance",Wrench],
  ["/traffic","Manage access",DoorOpen],
  ["/services","Utilities",Zap],
  ["/digital-twin","Digital Twin",Layers3],
] as const;

export default function FacilityOverviewDashboard({data:d}: {data:OverviewData}) {
  const healthUnavailable = isUnavailable(d,"infrastructure","cameras");
  const attentionUnavailable = isUnavailable(d,"attention","maintenance","visitors");
  const activityUnavailable = isUnavailable(d,"attention","notifications","cameraEvents");
  const systems = [...d.devices,...d.cameras];
  const off = systems.filter(offline).length;
  const on = systems.filter(x=>!offline(x)&&online(x)).length;
  const total = systems.length;
  const degraded = systems.filter(x=>!offline(x)&&!online(x)&&/degraded|unstable|warning/.test(low(x?.runtimeState||x?.status||x?.health?.status))).length;
  const state = d.attention.some(x=>x.severity==="critical") ? "Attention" : d.attention.length || on < total ? "Monitor" : total ? "Healthy" : "Not configured";
  const activities = [
    ...d.attention.map(x=>({id:x.id,title:x.title,where:x.domain,time:x.time,severity:x.severity})),
    ...d.notifications.map(x=>({id:`n${x.id}`,title:x.title||x.message||"Notification",where:x.type||"Facility",time:x.created_at,severity:x.severity||x.type||"info"})),
    ...d.cameraEvents.map(x=>({id:`c${x.id}`,title:String(x.type||"Camera event").replaceAll("_"," "),where:`${x.camera_name||"Camera"} · ${x.camera_location||"Location unavailable"}`,time:x.sourceTimestamp||x.createdAt,severity:x.severity||"info"})),
  ].sort((a,b)=>(Date.parse(b.time||"")||0)-(Date.parse(a.time||"")||0)).slice(0,7);
  const open = d.maintenance.filter(x=>!closed(x));
  const health = [{n:"Healthy",v:on,c:"#22c55e"},{n:"Degraded",v:degraded,c:"#f59e0b"},{n:"Other / unknown",v:total-on-off-degraded,c:"#64748b"},{n:"Offline",v:off,c:"#ef4444"}];
  const summaries: Array<[string,string,string[]]> = [
    ["Utilities Overview","/services",isUnavailable(d,"utilities")?["Utility data unavailable"]:d.utilities.filter(x=>x.devices||x.alerts).map(x=>`${x.title}: ${x.online}/${x.devices} online`)],
    ["Security Overview","/cameras",[isUnavailable(d,"cameras")?"Camera inventory unavailable":`${d.cameras.length} cameras`,isUnavailable(d,"cameraEvents")?"Camera events incomplete":`${d.cameraEvents.length} recent events`]],
    ["Maintenance Overview","/maintenance",isUnavailable(d,"maintenance")?["Work orders unavailable"]:open.length?open.map(x=>x.title||x.category||"Maintenance item"):["No open work orders"]],
    ["People & Access","/traffic",[isUnavailable(d,"visitors")?"Visitor data unavailable":`${d.visitors.length} visitors today`,isUnavailable(d,"homes")?"Unit data unavailable":`${d.homes.length} homes / units`]],
  ];

  return <div className={`${styles.dashboard} space-y-4`}>
    <section aria-label="Facility snapshot" className={styles.metrics}>
      <Metric icon={<ShieldCheck/>} label="Operational health" value={healthUnavailable||attentionUnavailable?"Unavailable":state} detail={healthUnavailable?"Could not verify systems":total?`${on} of ${total} systems online`:"Awaiting systems"}/>
      <Metric icon={<AlertTriangle/>} label="Active attention" value={attentionUnavailable?"Unavailable":d.attention.length} detail={attentionUnavailable?"Coverage incomplete":"Ranked operational issues"}/>
      <Metric icon={<ShieldAlert/>} label="Security" value={count(d,d.cameraEvents.length,"cameraEvents")} detail="Recent camera events"/>
      <Metric icon={<Cpu/>} label="Infrastructure" value={healthUnavailable?"Unavailable":`${on}/${total}`} detail={healthUnavailable?"Could not verify systems":off?`${off} offline`:total?"Connected systems":"Not configured"}/>
      <Metric icon={<Droplets/>} label="Utilities" value={count(d,d.utilities.filter(x=>x.state==="live").length,"utilities")} detail={isUnavailable(d,"utilities")?"Utilities feed unavailable":d.utilities.length?`${d.utilities.length} domains`:"No telemetry"}/>
      <Metric icon={<Users/>} label="People & access" value={count(d,d.visitors.length,"visitors")} detail="Visitor activity today"/>
    </section>

    <div className={styles.twoColumns}>
      <Panel title="Attention" meta={<Link href="/alerts" className={styles.link}>View all</Link>}>
        <ul className={styles.rows}>{d.attention.slice(0,4).map(x=><li key={x.id}>
          <Link href={x.href} className={styles.activity}>
            <AlertTriangle aria-hidden="true" className={`h-4 w-4 shrink-0 ${x.severity==="critical"?styles.critical:styles.warning}`}/>
            <span><b className="block font-medium">{x.title}</b><small className={styles.muted}>{x.domain}</small></span>
          </Link>
        </li>)}</ul>
        {attentionUnavailable?<p className={`mt-2 ${styles.warning}`}>Attention data incomplete. Some sources could not be checked.</p>:!d.attention.length?<p className={styles.muted}>No issues in the sources checked.</p>:null}
      </Panel>
      <Panel title="Recent Activity">
        <ul className={styles.rows}>{activities.map(x=><li key={x.id} className={styles.activity}>
          <Activity aria-hidden="true" className={`h-4 w-4 shrink-0 ${styles.link}`}/>
          <span className="min-w-0 flex-1"><b className="block font-medium">{x.title}</b><small className={styles.muted}>{x.where} · {when(x.time)}</small></span>
          <OisStatusBadge status={/critical|high/.test(low(x.severity))?"critical":/warning|medium/.test(low(x.severity))?"warning":"attention"} label={x.severity}/>
        </li>)}</ul>
        {activityUnavailable?<p className={`mt-2 ${styles.warning}`}>Activity data incomplete. Some feeds could not be checked.</p>:!activities.length?<p className={styles.muted}>No recent activity.</p>:null}
      </Panel>
    </div>

    <LiveView d={d}/>

    <div className={styles.twoColumns}>
      <Panel title="System Health">
        {healthUnavailable?<p className={styles.muted}>System health unavailable.</p>:!total?<p className={styles.muted}>No systems reported by the sources checked.</p>:
          <div className="flex flex-wrap items-center gap-4">
            <div className="relative h-28 w-28 shrink-0" aria-hidden="true">
              <ResponsiveContainer><PieChart><Pie data={health} dataKey="v" innerRadius={31} outerRadius={43} stroke="none">{health.map(item=><Cell key={item.n} fill={item.c}/>)}</Pie></PieChart></ResponsiveContainer>
              <span className="pointer-events-none absolute inset-0 grid place-content-center text-center"><b className="text-lg">{total}</b><small className={styles.muted}>Systems</small></span>
            </div>
            <dl className="space-y-2 text-sm">{health.map(item=><div key={item.n} className="flex gap-3"><dt className={styles.muted}>{item.n}</dt><dd className="font-semibold">{item.v}</dd></div>)}</dl>
          </div>}
      </Panel>
      <Panel title="Operational Trend">
        <Empty icon={<Gauge/>} title="No history to display" detail="Operational history will appear as telemetry accumulates."/>
      </Panel>
    </div>

    <div className={styles.summaries}>{summaries.map(([title,href,rows])=>
      <Panel key={title} title={title} meta={<Link href={href} className={styles.link} aria-label={`Open ${title}`}>Open</Link>}>
        {rows.length ? <ul className={styles.rows}>{rows.slice(0,4).map((row,i)=><li key={`${row}${i}`} className="py-2">{row}</li>)}</ul> : <p className={styles.muted}>No configured data yet.</p>}
      </Panel>)}</div>

    <Panel title="Quick Actions">
      <div className={styles.tiles}>{QUICK_LINKS.map(([href,label,Icon])=>
        <Link key={href} href={href} className={`${styles.tile} ${styles.tileLink} flex min-h-11 items-center gap-2`}>
          <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${styles.link}`}/>{label}
        </Link>)}</div>
    </Panel>
  </div>;
}
