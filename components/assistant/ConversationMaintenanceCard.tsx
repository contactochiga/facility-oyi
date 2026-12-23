"use client";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {useRouter} from "next/navigation";
import {OyiMaintenanceCard,OyiMaintenanceRequestLink,OyiDetailLinkText,type MaintenanceCardV1,type MaintenanceCardAction} from "oyi-interaction";
import {maintenanceService} from "@/services/maintenanceService";
import {facilityMaintenanceContactPermissions,maintenanceConversationLink} from "@/lib/facilityInboxScope";
import {armMaintenanceCallIntent,clearMaintenanceCallIntent} from "@/lib/maintenanceCallIntent";
import {useContextStore} from "@/store/useContextStore";
import {useSessionStore} from "@/store/useSessionStore";
function safeAvatar(raw:string|null|undefined){try{const u=new URL(raw||""),o=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL||"");return u.origin===o.origin&&u.pathname.startsWith("/storage/v1/object/public/profile-avatars/")?u.href:null}catch{return null}}
import {useLiveMaintenanceCard} from "./useLiveMaintenanceCard";
export default function ConversationMaintenanceCard({card:snapshot,live,renderCaption}:{card:MaintenanceCardV1;live:boolean;renderCaption?:(link:ReactNode)=>ReactNode}){
 const router=useRouter();const actor=useSessionStore(s=>s.user?.id);const estateId=useContextStore(s=>s.context?.estate_id);const scopeVerified=useContextStore(s=>!s.switching&&!s.error&&s.context?.surface==="facility"&&s.context?.actor_id===actor);const [busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const token=useSessionStore(s=>s.token);
 const visible=!!actor&&!!token&&scopeVerified&&estateId===snapshot.estate_id;const hydration=useLiveMaintenanceCard(snapshot,visible,actor,token,true);const card=hydration.card;
 const flight=useRef<symbol|null>(null),current=useRef({fresh:hydration.fresh,contactId:card.contact?.id});current.current={fresh:hydration.fresh,contactId:card.contact?.id};useEffect(()=>()=>{flight.current=null},[actor,estateId,card.request_id]);
 const canMessage=visible&&hydration.fresh&&card.communication.message&&!!card.contact;const canCall=canMessage&&card.communication.call&&process.env.NEXT_PUBLIC_OYI_MAINTENANCE_VOICE==="true";
 async function action(kind:MaintenanceCardAction){
  if(!visible||hydration.denied||!actor||flight.current)return;
  if(kind==="view"){router.push("/maintenance?"+new URLSearchParams({requestId:card.request_id,estateId:card.estate_id,homeId:card.home_id}));return;}
  if(!canMessage||(kind==="call"&&!canCall))return;
  const token=useSessionStore.getState().token;if(!token)return;const stamp=Symbol(),started=Date.now();flight.current=stamp;setBusy(true);setNotice("");clearMaintenanceCallIntent();
  const valid=()=>flight.current===stamp&&current.current.fresh&&current.current.contactId===card.contact?.id&&useSessionStore.getState().user?.id===actor&&useSessionStore.getState().token===token&&useContextStore.getState().context?.estate_id===card.estate_id&&!useContextStore.getState().switching&&!useContextStore.getState().error&&useContextStore.getState().context?.actor_id===actor&&useContextStore.getState().context?.surface==="facility";
  try{
   const rows=await maintenanceService.list();if(!valid())return;
   const job=rows.find(row=>row.id===card.request_id&&row.estate_id===card.estate_id&&row.home_id===card.home_id);
   const p=facilityMaintenanceContactPermissions(job?.communication);
   if(!job||job.assigned_to!==card.contact?.id||!p?.canMessage||(kind==="call"&&!p.canCall)){setNotice("The assignment or communication availability has changed. Ask Oyi again.");return;}
   const result=await maintenanceService.openCommunicationThread(job.id);if(!valid())return;
   const href=maintenanceConversationLink(result,{requestId:card.request_id,estateId:card.estate_id,homeId:card.home_id});if(!href){setNotice("The work-order conversation could not be verified.");return;}
   if(kind==="call"&&job.resident_id&&!document.hidden){const threadId=new URLSearchParams(href.split("?")[1]).get("thread");if(threadId)armMaintenanceCallIntent({threadId,requestId:card.request_id,estateId:card.estate_id,homeId:card.home_id,actorId:actor,peerId:job.resident_id,sessionToken:token},started);}
   router.push(href);
  }catch{if(valid())setNotice("Couldn’t open the work-order conversation.")}finally{if(flight.current===stamp){flight.current=null;setBusy(false);}}
 }
 if(!visible)return renderCaption?<>{renderCaption(null)}</>:null;
 const detailLink=hydration.denied?null:<button type="button" className="oyi-inline-detail-link" disabled={busy} onClick={()=>void action("view")}><OyiDetailLinkText>View request</OyiDetailLinkText></button>;
 return <>{renderCaption?.(detailLink)}<div ref={hydration.ref} className={renderCaption?"facility-conversation-maintenance-card mt-3":"facility-conversation-maintenance-card"} style={{"--oyi-text":"var(--ink)","--oyi-text-muted":"var(--muted)","--oyi-border":"var(--line)","--oyi-border-strong":"var(--line)","--oyi-surface":"var(--card)","--oyi-surface-hover":"var(--sel)","--oyi-bg":"var(--card)"} as React.CSSProperties}>{hydration.denied?<p role="status">Request unavailable in this facility.</p>:<>{!renderCaption?<OyiMaintenanceRequestLink available={visible} busy={busy} onAction={()=>void action("view")}/>:null}<OyiMaintenanceCard card={card} canView={visible} canMessage={canMessage} canCall={canCall} facility busy={busy} notice={notice||(hydration.stale?"Status may have changed. Reconnect to refresh.":hydration.loading?"Checking latest request status…":undefined)} avatarSrc={safeAvatar(card.contact?.avatar_url)} onAction={kind=>void action(kind)}/></>}</div></>;
}
