"use client";
import { takeMaintenanceCallIntent, clearMaintenanceCallIntent } from "@/lib/maintenanceCallIntent";
import { useEffect, useRef, useState } from "react";
import { Phone, UserRound } from "lucide-react";
import { messageAvatarUrls, type MessageAvatarSource } from "@/lib/messageAvatar";
import type { ThreadLite } from "@/services/messagesService";
import { loadStandardVoiceCapability } from "@/services/facilityStandardVoiceService";
import { FacilityStandardVoiceTransport, type FacilityStandardVoicePhase } from "@/services/facilityStandardVoiceTransport";
import { useSessionStore } from "@/store/useSessionStore";

const ENABLED=process.env.NEXT_PUBLIC_OYI_STANDARD_THREAD_VOICE === "true";
type Status = {phase:FacilityStandardVoicePhase;detail?:string};
const label: Record<FacilityStandardVoicePhase,string> = {
  ready:"Ready for voice calls",incoming:"Incoming voice call",connecting:"Checking availability",
  ringing:"Ringing",negotiating:"Connecting audio",connected:"Ongoing",reconnecting:"Ongoing · reconnecting audio",
  ended:"Call ended",failed:"Failed",
};
const activePhases=["incoming","connecting","ringing","negotiating","connected","reconnecting"];
type Visible = { key:string; status:Status; capUntil:number; canStart:boolean; canReceive:boolean };
function VerifiedVoicePeerAvatar({peer}:{peer?:MessageAvatarSource|null}) {
  const [failed,setFailed]=useState<string[]>([]);
  const src=messageAvatarUrls(peer).find(url=>!failed.includes(url));
  return <span aria-hidden="true" className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--fm-panel)] text-[var(--fm-muted)]">
    <UserRound className="size-4"/>
    {src?<img src={src} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover"
      onError={()=>setFailed(current=>current.includes(src)?current:[...current,src])}/>:null}
  </span>;
}
export function useFacilityStandardVoice(
  thread: ThreadLite | null,
  readAllowed:boolean,
  refreshThread: (threadId:string)=>Promise<void>,
) {
  const token=useSessionStore(s=>s.token), user=useSessionStore(s=>s.user);
  const threadId=thread?.id, homeId=thread?.home_id, estateId=thread?.estate_id;
  const actorId=user?.id, peerId=thread?.peer?.id;
  const job=thread?.kind==="maintenance" && process.env.NEXT_PUBLIC_OYI_MAINTENANCE_VOICE==="true" &&
    thread.context?.kind==="maintenance" && thread.context.contact_state==="active" ? thread.context.request_id : undefined;
  const scope=ENABLED && token && readAllowed && (thread?.kind==="direct" || Boolean(job)) && estateId===user?.estate_id &&
    threadId && homeId && estateId && actorId && peerId && actorId!==peerId
    ? {threadId,homeId,estateId,actorId,peerId} : null;
  const key=scope ? JSON.stringify([scope.estateId,scope.homeId,scope.threadId,scope.actorId,scope.peerId,job]) : null;
  const [state,setState]=useState<Visible|null>(null);
  const shown=state?.key===key ? state : null;
  const controller=useRef<FacilityStandardVoiceTransport|null>(null);
  const micStorageKey=actorId ? `oyi:facility:microphone:${actorId}` : null;
  const [micSettings,setMicSettings]=useState<{key:string;devices:MediaDeviceInfo[];notice:string}|null>(null);
  const [micChoice,setMicChoice]=useState<{key:string;id:string}|null>(null);
  const micListRequest=useRef<symbol|null>(null);
  const settings=micSettings?.key===key ? micSettings : null;
  const selectedDevice=()=>{
    if(micChoice && micChoice.key===micStorageKey)return micChoice.id || undefined;
    if(!micStorageKey)return undefined;
    try{return sessionStorage.getItem(micStorageKey)||undefined;}catch{return undefined;}
  };
  const closeMicSettings=()=>{micListRequest.current=null;setMicSettings(null);};
  async function showMicSettings(){
    if(!key||document.hidden)return;
    const stamp=Symbol();micListRequest.current=stamp;
    setMicSettings({key,devices:[],notice:"Reading available inputs…"});
    try{
      const devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==="audioinput" && d.deviceId && !["default","communications"].includes(d.deviceId));
      if(micListRequest.current===stamp)setMicSettings({key,devices,notice:devices.length?"":"No separate inputs are visible yet. Use Browser default or allow microphone access in browser settings."});
    }catch{
      if(micListRequest.current===stamp)setMicSettings({key,devices:[],notice:"Microphone options are unavailable. Check browser permissions or use Browser default."});
    }
  }
  function saveMic(value:string){
    if(!settings||!micStorageKey||document.hidden||(value&&!settings.devices.some(d=>d.deviceId===value)))return;
    setMicChoice({key:micStorageKey,id:value});
    try{if(value)sessionStorage.setItem(micStorageKey,value);else sessionStorage.removeItem(micStorageKey);}catch{}
  }
  useEffect(()=>()=>{micListRequest.current=null;setMicSettings(null);},[key]);
  const audio=useRef<HTMLAudioElement|null>(null);
  const [playback,setPlayback]=useState("");
  const [evidence,setEvidence]=useState("");
  const checked=useRef<symbol|null>(null);
  async function playAudio(instance=controller.current){
    const el=audio.current, source=el?.srcObject;
    if(!el || !source || !instance)return;
    try{await el.play();if(controller.current===instance&&el.srcObject===source)setPlayback("");}
    catch {if(controller.current===instance&&el.srcObject===source)setPlayback("Playback did not start. Tap Play audio or check this browser’s sound settings.");}
  }
  async function checkAudio(){
    const instance=controller.current;
    if(!instance||checked.current)return;
    const stamp=Symbol();checked.current=stamp;
    setEvidence("Checking audio. Speak for a moment.");
    const result=await instance.checkAudio();
    if(controller.current!==instance || checked.current!==stamp)return;
    checked.current=null;
    setEvidence(result ? `Microphone: ${result.micState}. Packets sent: ${result.sent?"yes":"not observed"}; received: ${result.received?"yes":"not observed"}. Audio signal: mic ${result.micEnergy?"observed":"not observed"}; remote ${result.remoteEnergy?"observed":"not observed"}.` : "Call audio stats are unavailable.");
  }
  const refresh=useRef(refreshThread);
  useEffect(()=>{refresh.current=refreshThread;},[refreshThread]);
  // Effects exchange credentials on the verified, currently visible DM only.
  // A harmless background read does not activate an unrelated chat.
  useEffect(()=>{
    setState(null);
    if(!key||!token||!threadId||!homeId||!estateId||!actorId||!peerId)return;
    const exact={threadId,homeId,estateId,actorId,peerId,maintenanceRequestId:job};
    let mounted=true, version=0, expire:ReturnType<typeof setTimeout>|null=null;
    let lastExpiry=0;
    let direction={canStart:false,canReceive:false};
    let assignmentId:string|undefined;
    let lastStatus:Status={phase:"connecting"};
    let observed:FacilityStandardVoiceTransport|null=null;
    const publish=()=>{ if(mounted) setState({key,status:lastStatus,capUntil:lastExpiry,...direction}); };
    function stop(){
      version++;
      if(expire)clearTimeout(expire);
      observed?.close();
      if(controller.current===observed)controller.current=null;
      observed=null;
      checked.current=null;
      if(mounted){setPlayback("");setEvidence("");}
      const el=audio.current;
      if(el){el.pause();el.srcObject=null;}
      if(mounted)setState(null);
    }
    async function query(){
      if(!mounted||document.visibilityState!=="visible")return;
      const stamp=++version;
      try{
        const cap=await loadStandardVoiceCapability(exact);
        if(!mounted||stamp!==version||document.visibilityState!=="visible")return;
        if(!cap||cap.peerId!==peerId){stop();return;}
        if(observed && assignmentId!==cap.maintenance?.assignmentId){observed.close();observed=null;lastStatus={phase:"connecting"};}
        assignmentId=cap.maintenance?.assignmentId;
        direction={canStart:cap.canStart,canReceive:cap.canReceive};
        lastExpiry=Date.parse(cap.expiresAt);
        const liveGrant={...direction,expiresAt:lastExpiry};
        observed?.updateCapability(liveGrant);
        if(expire)clearTimeout(expire);
        expire=setTimeout(stop,Math.max(0,lastExpiry-Date.now()));
        if(!observed || observed.isClosed){
          const instance=new FacilityStandardVoiceTransport({token:token!,...exact},(phase,detail)=>{
            if(mounted&&controller.current===instance){
              lastStatus={phase,detail};
              if(phase==="failed"||phase==="ended"){
                if(document.hidden){stop();return;}
                checked.current=null;setPlayback("");setEvidence("");
                const el=audio.current;
                if(el){el.pause();el.srcObject=null;}
              }
              publish();
            }
          },stream=>{
            const el=audio.current;
            if(mounted&&controller.current===instance&&el){el.srcObject=stream;void playAudio(instance);}
          },()=>{if(mounted&&controller.current===instance)void refresh.current(threadId!);});
          observed=instance;
          controller.current=instance;
          instance.updateCapability(liveGrant);
          instance.armReceiver();
        }
        publish();
      }catch{
        if(mounted&&stamp===version)stop();
      }
    }
    const visibility=()=>{
      if(document.visibilityState==="visible")void query();
      else if(!observed?.choosingIncomingMicrophone)stop();
    };
    const changed=()=>{void query();};
    const timer=setInterval(changed,14_000);
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("facility:realtime-connected",changed);
    visibility();
    return ()=>{
      mounted=false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("facility:realtime-connected",changed);
      stop();
    };
  },[key,token,threadId,homeId,estateId,actorId,peerId,job]);
  const canCall=Boolean(controller.current?.isReady && shown?.canStart && shown.capUntil>Date.now() && ["ready","ended","failed"].includes(shown.status.phase));
  useEffect(()=>{
    if(!canCall||!job||!threadId||!homeId||!estateId||!actorId||!peerId||!token||document.hidden)return;
    if(takeMaintenanceCallIntent({threadId,requestId:job,homeId,estateId,actorId,peerId,sessionToken:token}))void controller.current?.start(selectedDevice());
  },[canCall,job,threadId,homeId,estateId,actorId,peerId,token]);
  useEffect(()=>()=>{if(threadId)clearMaintenanceCallIntent();},[threadId]);
  const returnCall=()=>{if(canCall&&!document.hidden&&shown&&shown.capUntil>Date.now())void controller.current?.start(selectedDevice());};
  const button=key&&shown?<button type="button" title="Voice call" aria-label="Voice call"
    disabled={!canCall} className="grid h-8 w-8 place-items-center rounded-md text-[var(--fm-muted)] disabled:opacity-50"
    onClick={returnCall}><Phone className="h-4 w-4" /></button>:null;
  const notice=key?<><audio ref={audio} autoPlay className="hidden" aria-label="Voice call audio"/>
    {shown?<div className="mx-auto flex w-fit items-center gap-2 rounded-xl border border-[var(--fm-line)] bg-[var(--fm-panel)] px-3 py-2 text-xs" role="status">
      <VerifiedVoicePeerAvatar key={peerId} peer={thread?.peer}/><b>{shown.status.phase==="ready" && !shown.canReceive ? "Ready to place voice calls" :
        shown.status.phase==="ready" && !shown.canStart ? "Ready to receive voice calls" : label[shown.status.phase]}</b>
      {shown.status.detail?<span>{shown.status.detail}</span>:null}
      {canCall || shown.status.phase==="incoming" ? <button className="underline" type="button" aria-expanded={Boolean(settings)}
        onClick={()=>settings?closeMicSettings():void showMicSettings()}>Microphone settings</button> : null}
      {settings && (canCall || shown.status.phase==="incoming") ? <div>
        <label>Microphone input <select aria-label="Microphone input" value={selectedDevice() || ""} onChange={event=>saveMic(event.currentTarget.value)}>
          <option value="">Browser default</option>
          {settings.devices.map((device,index)=><option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index+1}`}</option>)}
          {selectedDevice() && !settings.devices.some(device=>device.deviceId===selectedDevice()) ? <option disabled value={selectedDevice()}>Selected input unavailable</option> : null}
        </select></label>
        {settings.notice?<p>{settings.notice}</p>:null}
      </div>:null}
      {shown.status.phase==="connected" && controller.current?.capturedMicrophoneLabel ? <span>Microphone: {controller.current.capturedMicrophoneLabel}</span> : null}
      {shown.status.phase==="incoming" && shown.canReceive?<>
        <button className="underline" type="button" onClick={()=>{closeMicSettings();controller.current?.answer(selectedDevice());}}>Accept</button>
        <button className="underline" type="button" onClick={()=>controller.current?.decline()}>Decline</button>
      </>:activePhases.includes(shown.status.phase)&&shown.status.phase!=="connecting"?
        <button className="underline" type="button" onClick={()=>controller.current?.hangup()}>{shown.status.phase==="ringing"?"Cancel call":"End call"}</button>:null}
      {shown.status.phase==="connected"?<button className="underline" type="button" onClick={()=>void playAudio()}>Play audio</button>:null}
      {shown.status.phase==="connected"?<button className="underline" type="button" onClick={()=>void checkAudio()}>Check audio</button>:null}
      {playback?<span>{playback}</span>:null}
      {shown.status.phase==="connected"&&evidence?<span>{evidence}</span>:null}
    </div>:null}
  </>:null;
  return {button,notice,canCall,returnCall};
}
