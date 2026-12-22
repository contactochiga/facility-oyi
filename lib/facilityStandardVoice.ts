export const STANDARD_VOICE_PREFIX = "thread-voice:v1:";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type Context = {threadId:string;estateId:string;homeId:string;actorId:string;peerId:string};
type Capability = Context & {version:1;mode:"standard";canStart:boolean;canReceive:boolean;expiresAt:string;maintenance?:{requestId:string;assignmentId:string}};
type DirectThread = { id:string;estate_id?:string|null;home_id?:string|null;kind:string;context?:unknown;peer?: {id:string}|null;call_capability?:unknown };
const read=(value:unknown)=>value && typeof value==="object" && !Array.isArray(value) ? value as Record<string,unknown> : {};
const ids = ["threadId","estateId","homeId","actorId","peerId"] as const;

export function standardVoiceCapability(thread: DirectThread|null, actor: {id:string;estateId:string}|null, now=Date.now(),allowMaintenance=false): Capability|null {
  if (!actor || !thread || !thread.estate_id || !thread.home_id ||
    actor.estateId!==thread.estate_id || !thread.peer?.id || actor.id===thread.peer.id) return null;
  const exact: Context = {threadId:thread.id,estateId:actor.estateId,homeId:thread.home_id,actorId:actor.id,peerId:thread.peer.id};
  const candidate=read(thread.call_capability);
  const job=read(thread.context), marker=read(candidate.maintenance);
  if(thread.kind==="maintenance"){
    if(!allowMaintenance||job.kind!=="maintenance"||job.contact_state!=="active"||typeof job.request_id!=="string"||!UUID.test(job.request_id)||
      marker.requestId!==job.request_id||typeof marker.assignmentId!=="string"||!UUID.test(marker.assignmentId))return null;
  }else if(thread.kind!=="direct"||job.kind==="maintenance"||candidate.maintenance!==undefined)return null;
  if (candidate.version!==1 || candidate.mode!=="standard" || typeof candidate.canStart!=="boolean" || typeof candidate.canReceive!=="boolean" ||
    (!candidate.canStart && !candidate.canReceive) ||
    ids.some(key=>!UUID.test(exact[key]) || candidate[key]!==exact[key])) return null;
  const expiresAt=candidate.expiresAt;
  if(typeof expiresAt!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(expiresAt))return null;
  const expires=Date.parse(expiresAt);
  if(!Number.isFinite(expires)||expires<=now||expires>now+45_000)return null;
  return {...exact,version:1,mode:"standard",canStart:candidate.canStart,canReceive:candidate.canReceive,expiresAt,...(thread.kind==="maintenance"?{maintenance:{requestId:String(marker.requestId),assignmentId:String(marker.assignmentId)}}:{})};
}

export function standardVoicePacketMatches(raw:unknown, scope:Context, callId?:string|null): boolean {
  const value=read(raw);
  return value.homeId===scope.homeId && value.threadId===scope.threadId &&
    typeof value.callId==="string" && UUID.test(value.callId) && (callId==null||value.callId===callId);
}

export function standardMissedVoiceRoute(input:{
  estateId:string;targetId?:string|null;notificationKey?:string|null;incomingHome?:string|null;payload?:unknown;
}): {thread:string;estate:string;home:string;request?:string}|null {
  const data=read(input.payload);
  const thread=typeof data.thread_id==="string" ? data.thread_id : "";
  const home=typeof data.home_id==="string" ? data.home_id : "";
  if(data.kind!=="chat.dm" || !input.notificationKey?.startsWith(STANDARD_VOICE_PREFIX) || !UUID.test(thread) || !UUID.test(home) ||
    data.estate_id!==input.estateId || thread!==input.targetId || (input.incomingHome && input.incomingHome!==home))return null;
  const job=data.maintenance_request_id;
  if(job!==undefined){
    if(typeof job!=="string"||!UUID.test(job)||typeof data.message_id!=="string"||!UUID.test(data.message_id)||
      input.notificationKey!==STANDARD_VOICE_PREFIX+data.message_id)return null;
    return {thread,estate:input.estateId,home,request:job};
  }
  return {thread,estate:input.estateId,home};
}
