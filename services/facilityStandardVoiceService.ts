import API from "./api";
import { standardVoiceCapability } from "@/lib/facilityStandardVoice";

type Scope = {threadId:string;homeId:string;estateId:string;actorId:string};
// Draft only. No caller, socket binding, UI entry point or fallback to the
// Flat 120 pilot is installed. Ordinary Messages reads are unchanged.
export async function loadStandardVoiceCapability(scope:Scope) {
  const { data }=await API.get("/messages/inbox",{
    params:{estate_id:scope.estateId,voice_thread_id:scope.threadId},
    timeout:5_000,
  });
  if(!Array.isArray(data?.threads))return null;
  const matches=data.threads.filter((row:any)=>row?.id===scope.threadId && row?.home_id===scope.homeId && row?.estate_id===scope.estateId);
  if(matches.length!==1)return null;
  return standardVoiceCapability(matches[0],{id:scope.actorId,estateId:scope.estateId});
}
