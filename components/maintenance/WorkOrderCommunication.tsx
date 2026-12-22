"use client";

import { useEffect, useRef, useState } from "react";
import { armMaintenanceCallIntent, clearMaintenanceCallIntent } from "@/lib/maintenanceCallIntent";
import { MessageCircle, Phone } from "lucide-react";
import { useRouter } from "next/navigation";
import { facilityMaintenanceContactPermissions, maintenanceConversationLink } from "@/lib/facilityInboxScope";
import { maintenanceService, type MaintenanceItem } from "@/services/maintenanceService";
import { useContextStore } from "@/store/useContextStore";
import { useSessionStore } from "@/store/useSessionStore";

export default function WorkOrderCommunication({request,estateId,onAccepted}: {
  request: MaintenanceItem; estateId: string; onAccepted: (id:string)=>void;
}) {
  const actorId=useSessionStore(s=>s.user?.id);
  const router=useRouter();
  const requestId=request.id;
  const homeId=request.home_id;
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const sameEstate=request.estate_id===estateId && Boolean(homeId && [requestId,estateId,homeId].every(id=>uuid.test(id)));
  const permissions=facilityMaintenanceContactPermissions(request.communication);
  const [busy,setBusy]=useState(false);
  const [accepted,setAccepted]=useState(false);
  const [notice,setNotice]=useState("");
  const operation=useRef<symbol|null>(null);
  useEffect(()=>()=>{operation.current=null;},[actorId,estateId,homeId,requestId]);

  async function handle(action:"accept"|"message"|"call") {
    if (!actorId || !estateId || !homeId || !sameEstate || operation.current ||
        (action==="accept" ? accepted || !permissions?.canAccept : !permissions?.canMessage || (action==="call" && (!permissions?.canCall || process.env.NEXT_PUBLIC_OYI_MAINTENANCE_VOICE!=="true")))) return;
    clearMaintenanceCallIntent();
    const tappedAt=Date.now(),sessionToken=useSessionStore.getState().token;
    const stamp=Symbol();
    operation.current=stamp;
    setBusy(true);
    setNotice("");
    const stillCurrent=()=>operation.current===stamp && useSessionStore.getState().user?.id===actorId &&
      useContextStore.getState().context?.estate_id===estateId;
    try {
      if(action==="accept") {
        await maintenanceService.acceptCommunicationAssignment(requestId);
        if(!stillCurrent())return;
        setAccepted(true);
        setNotice("Assignment accepted.");
        onAccepted(requestId);
      } else {
        const result=await maintenanceService.openCommunicationThread(requestId);
        if(!stillCurrent())return;
        const href=maintenanceConversationLink(result,{requestId,estateId,homeId});
        if (!href) {setNotice("The work-order conversation could not be verified.");return;}
        if(action==="call"&&sessionToken&&useSessionStore.getState().token===sessionToken&&request.resident_id&&!document.hidden){
          const threadId=new URLSearchParams(href.split("?")[1]).get("thread");
          if(threadId)armMaintenanceCallIntent({threadId,requestId,estateId,homeId,actorId,peerId:request.resident_id,sessionToken},tappedAt);
        }
        router.push(href);
      }
    } catch {
      if(stillCurrent())setNotice(action==="accept" ? "This assignment could not be accepted. Refresh the work order and try again." : "Messaging is not available for this work order right now.");
    } finally {
      if(stillCurrent()){operation.current=null;setBusy(false);}
    }
  }

  if (!actorId || !estateId || !homeId || !sameEstate || (!permissions?.canAccept && !permissions?.canMessage && !notice)) return null;
  return <section aria-label="Work order communication" className="rounded-lg border border-[var(--line)] px-3 py-2">
    <div className="flex flex-wrap items-center gap-2">
      {permissions?.canAccept && !accepted ? <button type="button" className="min-h-11 px-2 underline" disabled={busy} onClick={()=>void handle("accept")}>Accept assignment</button> : null}
      {permissions?.canMessage ? <button type="button" aria-label="Message about this work order" title="Message" className="grid h-10 w-10 place-items-center rounded-full border border-[var(--line)]" disabled={busy} onClick={()=>void handle("message")}><MessageCircle size={18}/></button> : null}
      {permissions?.canMessage ? <button type="button" aria-label="Call assigned resident" title="Voice call" className="grid h-10 w-10 place-items-center rounded-full border border-[var(--line)] disabled:opacity-40" disabled={busy||!permissions.canCall||process.env.NEXT_PUBLIC_OYI_MAINTENANCE_VOICE!=="true"} onClick={()=>void handle("call")}><Phone size={18}/></button> : null}
    </div>
    {notice ? <p role="status" className="text-xs">{notice}</p> : null}
  </section>;
}
