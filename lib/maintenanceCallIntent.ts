// Volatile, single-consumption continuation of an explicit handset tap.
// Never read an auto-call instruction from a URL, storage, or push payload.
export type MaintenanceCallIntent = { threadId:string; requestId:string; estateId:string; homeId:string; actorId:string; peerId:string; sessionToken:string };
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_WAIT_MS=8_000;
let pending: (MaintenanceCallIntent&{expires:number}) | null=null;
export function clearMaintenanceCallIntent(){pending=null;}
export function armMaintenanceCallIntent(scope:MaintenanceCallIntent,tappedAt:number,now=Date.now()){
  clearMaintenanceCallIntent();
  if(![scope.threadId,scope.requestId,scope.estateId,scope.homeId,scope.actorId,scope.peerId].every(x=>uuid.test(x))||
    !scope.sessionToken||scope.actorId===scope.peerId||!Number.isFinite(tappedAt)||tappedAt>now||tappedAt+MAX_WAIT_MS<=now)return false;
  pending={...scope,expires:tappedAt+MAX_WAIT_MS};
  return true;
}
export function takeMaintenanceCallIntent(scope:MaintenanceCallIntent,now=Date.now()){
  const intent=pending;
  clearMaintenanceCallIntent();
  return !!intent&&intent.expires>now&&(['threadId','requestId','estateId','homeId','actorId','peerId','sessionToken'] as const)
    .every(key=>scope[key]===intent[key]);
}
if(typeof window!=="undefined"){
  window.addEventListener("popstate",clearMaintenanceCallIntent);
  window.addEventListener("pagehide",clearMaintenanceCallIntent);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)clearMaintenanceCallIntent();});
}
