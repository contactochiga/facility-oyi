"use client";
import {useEffect,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {OyiMaintenanceCard,type MaintenanceCardV1,type MaintenanceCardAction} from "oyi-interaction";
import {maintenanceService} from "@/services/maintenanceService";
import {facilityMaintenanceContactPermissions,maintenanceConversationLink} from "@/lib/facilityInboxScope";
import {armMaintenanceCallIntent,clearMaintenanceCallIntent} from "@/lib/maintenanceCallIntent";
import {useContextStore} from "@/store/useContextStore";
import {useSessionStore} from "@/store/useSessionStore";
function safeAvatar(raw:string|null|undefined){try{const u=new URL(raw||""),o=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL||"");return u.origin===o.origin&&u.pathname.startsWith("/storage/v1/object/public/profile-avatars/")?u.href:null}catch{return null}}
export default function ConversationMaintenanceCard({card,live}:{card:MaintenanceCardV1;live:boolean}){
 const router=useRouter();const actor=useSessionStore(s=>s.user?.id);const estateId=useContextStore(s=>s.context?.estate_id);const scopeVerified=useContextStore(s=>!s.switching&&!s.error&&s.context?.surface==="facility"&&s.context?.actor_id===actor);const [busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const flight=useRef<symbol|null>(null),current=useRef(live);current.current=live;useEffect(()=>()=>{flight.current=null},[actor,estateId,card.request_id]);
 const visible=!!actor&&scopeVerified&&estateId===card.estate_id;const canMessage=visible&&live&&card.communication.message&&!!card.contact;const canCall=canMessage&&card.communication.call&&process.env.NEXT_PUBLIC_OYI_MAINTENANCE_VOICE==="true";
 async function action(kind:MaintenanceCardAction){
  if(!visible||!actor||flight.current)return;
  if(kind==="view"){router.push("/maintenance?"+new URLSearchParams({requestId:card.request_id,estateId:card.estate_id,homeId:card.home_id}));return;}
  if(!canMessage||(kind==="call"&&!canCall))return;
  const token=useSessionStore.getState().token;if(!token)return;const stamp=Symbol(),started=Date.now();flight.current=stamp;setBusy(true);setNotice("");clearMaintenanceCallIntent();
  const valid=()=>flight.current===stamp&&current.current&&useSessionStore.getState().user?.id===actor&&useSessionStore.getState().token===token&&useContextStore.getState().context?.estate_id===card.estate_id&&!useContextStore.getState().switching&&!useContextStore.getState().error&&useContextStore.getState().context?.actor_id===actor&&useContextStore.getState().context?.surface==="facility";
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
 if(!visible)return null;
 return <div className="facility-conversation-maintenance-card" style={{"--oyi-text":"var(--ink)","--oyi-text-muted":"var(--muted)","--oyi-border":"var(--line)","--oyi-border-strong":"var(--line)","--oyi-surface":"var(--card)","--oyi-surface-hover":"var(--sel)","--oyi-bg":"var(--card)"} as React.CSSProperties}><OyiMaintenanceCard card={card} canView={visible} canMessage={canMessage} canCall={canCall} facility busy={busy} notice={notice} avatarSrc={safeAvatar(card.contact?.avatar_url)} onAction={kind=>void action(kind)}/></div>;
}
