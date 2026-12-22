"use client";

import { io, type Socket } from "socket.io-client";
import { facilityVoiceAudioDelta, facilityVoiceAudioSample } from "@/lib/facilityVoiceAudioEvidence";
import { STANDARD_VOICE_PREFIX, standardVoicePacketMatches } from "@/lib/facilityStandardVoice";

export type FacilityStandardVoicePhase = "ready" | "incoming" | "connecting" | "ringing" | "negotiating" | "connected" | "reconnecting" | "ended" | "failed";
type CallState = { callId: string; threadId?: string; homeId: string; state: "accepted" | "ended"; reason?: string; ice?: RTCConfiguration };
type Incoming = { callId: string; callerId?: string; threadId?: string; homeId: string; expiresAt: string };
type Signal = { callId: string; threadId: string; homeId: string; kind: "offer" | "answer" | "ice"; data: RTCSessionDescriptionInit | RTCIceCandidateInit };
type Ack = { ok: boolean; callId?: string; threadId?: string; error?: string; expiresAt?: string | number };
const PREFIX = STANDARD_VOICE_PREFIX;
const MAX_CANDIDATES = 48;
const RING_MS = 35_000;
const CONNECT_MS = 35_000;
const MIC_CHOICE_MS = 18_000;

function publicError(error: unknown) {
  const value = String(error instanceof Error ? error.message : error || "").toLowerCase();
  if (value === "microphone_selection_expired") return "Microphone selection timed out. Answer again and choose your microphone promptly.";
  if (value === "microphone_unavailable") return "Selected microphone unavailable. Choose another input or Browser default in Microphone settings.";
  if (value === "microphone_hidden") return "Return to this conversation before answering and choosing a microphone.";
  if (value === "peer_not_ready") return "The other person isn’t ready to receive this call. Ask them to open this conversation." ;
  if (value === "not_available") return "Calling is no longer available in this conversation.";
  if (value === "rtc_unavailable") return "The resident accepted, but audio setup is unavailable. Try again.";
  if (value === "temporarily_unavailable") return "The call service could not check this request. Try again in a moment.";
  if (value === "already_registered") return "Calls are enabled in another tab or device. Close that session first.";
  if (value === "retry_later") return "Wait a few seconds before dialing again.";
  if (/notallowed|permission denied|microphone/.test(value)) return "Microphone access is required to connect the call.";
  if (/offline|unavailable|not_registered|not_online|not_ready/.test(value)) return "The connection to the call service dropped. Check the connection and try again.";
  if (/busy|registered|in_progress/.test(value)) return "This call or another conversation is already active.";
  if (/forbidden|not_allowed|unauthorized|permission/.test(value)) return "Calling isn’t allowed for this conversation.";
  if (/timeout|expired/.test(value)) return "The call timed out.";
  return "The call could not connect.";
}

export class FacilityStandardVoiceTransport {
  private socket: Socket | null = null;
  private callId: string | null = null;
  private peer: RTCPeerConnection | null = null;
  private local: MediaStream | null = null;
  private remoteCandidates: RTCIceCandidateInit[] = [];
  private localCandidates: RTCIceCandidateInit[] = [];
  private offerDelivered = false;
  private pendingState: CallState[] = [];
  private answering = false;
  private registered = false;
  private starting = false;
  private incoming = false;
  private selectedMic: string | undefined;
  private acceptIntent: string | null = null;
  private micChoice: {callId:string; until:number; timer:ReturnType<typeof setTimeout>} | null = null;
  private mediaReady = false;
  private wasConnected = false;
  private offerWaiting: RTCSessionDescriptionInit | null = null;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly input: { token: string; homeId: string; estateId: string; threadId: string; actorId: string; peerId: string },
    private readonly update: (phase: FacilityStandardVoicePhase, message?: string) => void,
    private readonly remoteAudio: (stream: MediaStream) => void,
    private readonly historyReady?: () => void,
  ) {}

  private request(event: string, payload: object): Promise<Ack> {
    const socket = this.socket;
    if (!socket?.connected) return Promise.reject(new Error("offline"));
    return new Promise((resolve, reject) => {
      socket.timeout(6_000).emit(PREFIX + event, {...payload,threadId:this.input.threadId}, (error: Error | null, result?: Ack) => {
        if (error || !result?.ok) reject(new Error(result?.error || "timeout"));
        else resolve(result);
      });
    });
  }

  private capability: {canStart:boolean;canReceive:boolean;expiresAt:number} | null = null;

  updateCapability(capability:{canStart:boolean;canReceive:boolean;expiresAt:number}) {
    this.capability=capability;
    if((this.starting || this.callId) && !this.allows(this.incoming?"canReceive":"canStart"))this.close();
  }

  private allows(direction:"canStart"|"canReceive") {
    return Boolean(this.capability?.[direction] && Date.now()<this.capability.expiresAt);
  }

  get isClosed() { return this.closed; }

  get isReady() { return !this.closed && this.registered && Boolean(this.socket?.connected); }

  async start(deviceId?:string) {
    if (!this.closed && this.registered && this.allows("canStart") && !document.hidden) await this.startOutgoing(deviceId);
  }

  armReceiver() {
    if (this.socket || this.closed || (!this.allows("canStart") && !this.allows("canReceive"))) return;
    this.connect();
  }

  private connect() {
    this.update("connecting");
    const base = (process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "").replace(/\/$/, "");
    if (!base || !this.input.token || !navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection !== "function") {
      this.fail(new Error("Calling is unavailable in this browser"));
      return;
    }
    const socket = io(base, {
      autoConnect: false,
      forceNew: true,
      reconnection: false,
      timeout: 6_000,
      transports: ["websocket", "polling"],
      auth: { token: this.input.token },
      extraHeaders: { "X-Ochiga-Surface": "facility" },
    });
    this.socket = socket;
    socket.once("connect_error", () => this.fail(new Error("offline")));
    socket.once("disconnect", () => { this.close(); this.update("failed", publicError("offline")); });
    socket.on(PREFIX + "incoming", (incoming: Incoming) => {
      const expires = Date.parse(incoming?.expiresAt);
      if (this.closed || this.callId || !this.allows("canReceive") || !standardVoicePacketMatches(incoming, this.input) ||
        incoming.homeId !== this.input.homeId || incoming.threadId !== this.input.threadId ||
        incoming.callerId !== this.input.peerId || !Number.isFinite(expires) || expires <= Date.now()) return;
      this.pendingState.length = 0;
      this.callId = incoming.callId;
      this.incoming = true;
      this.deadline(Math.min(RING_MS, expires - Date.now() + 2_000));
      this.update("incoming");
    });
    socket.on(PREFIX + "history", (item: { threadId?: string; homeId?: string; callId?: string }) => {
      if (!this.closed && standardVoicePacketMatches(item, this.input)) this.historyReady?.();
    });
    socket.on(PREFIX + "state", (state: CallState) => {
      if (this.starting && !this.callId && state?.homeId === this.input.homeId && this.pendingState.length < 4) this.pendingState.push(state);
      else void this.receiveState(state);
    });
    socket.on(PREFIX + "signal", (signal: Signal) => { void this.receiveSignal(signal); });
    socket.once("connect", async () => {
      try {
        await this.request("register", { estateId: this.input.estateId, homeId: this.input.homeId, peerId: this.input.peerId });
        if (this.closed) return;
        this.registered = true;
        if (!this.callId) this.update("ready");
      } catch (error) { this.close(); this.update("failed", publicError(error)); }
    });
    socket.connect();
  }

  private async startOutgoing(deviceId?:string) {
    if (this.closed || !this.registered || this.starting || this.callId) return;
    this.starting = true;
    this.selectedMic=deviceId;
    this.update("connecting");
    try {
      const session = await this.request("start", {});
      if (this.closed || this.callId) return;
      if (!session.callId || session.threadId !== this.input.threadId) throw new Error("Invalid call response");
      this.callId = session.callId;
      const expiry = Date.parse(String(session.expiresAt ?? ""));
      if (!Number.isFinite(expiry) || expiry <= Date.now()) { this.fail(new Error("timeout")); return; }
      this.deadline(Math.min(RING_MS,expiry-Date.now()+2_000));
      this.update("ringing");
      this.pendingState.splice(0).forEach(state => { void this.receiveState(state); });
    } catch (error) { if (!this.callId) this.fail(error); }
    finally { this.starting = false; }
  }

  answer(deviceId?:string) {
    const callId = this.callId;
    if (!this.incoming || !callId || !this.allows("canReceive") || document.hidden || this.acceptIntent === callId) return;
    this.acceptIntent = callId;
    this.selectedMic=deviceId;
    void this.request("accept", { callId }).catch(error => { if (this.matching(callId)) this.fail(error); });
  }

  get choosingIncomingMicrophone() {
    const choice=this.micChoice;
    return Boolean(choice && this.matching(choice.callId) && this.acceptIntent===choice.callId && Date.now()<choice.until);
  }

  private clearMicChoice() {
    if(this.micChoice)clearTimeout(this.micChoice.timer);
    this.micChoice=null;
  }

  decline() {
    const callId = this.callId;
    if (this.incoming && callId) void this.request("decline", { callId }).catch(error => { if (this.matching(callId)) this.fail(error); });
  }

  private deadline(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail(new Error("timeout")), ms);
  }

  private matching(callId: string | undefined) {
    return !this.closed && this.callId !== null && this.callId === callId;
  }

  private async receiveState(state: CallState) {
    if (!this.matching(state?.callId) || !standardVoicePacketMatches(state, this.input, this.callId)) return;
    if (state.state === "ended") {
      const message = this.incoming ? (state.reason === "unanswered" ? "Missed call." : "Call ended.") : state.reason === "declined" ? "The resident declined the call."
        : ["timeout", "missed", "unanswered"].includes(state.reason || "") ? "The resident didn’t answer."
        : state.reason === "disconnected" ? "The call connection dropped. Open Oyi on the iPhone and make sure it is ready before trying again."
        : state.reason === "rtc_unavailable" ? "The resident accepted, but audio setup was unavailable."
        : ["pilot_expired", "pilot_timeout"].includes(state.reason || "") ? "The call ended after reaching its time limit."
        : state.reason === "no_longer_authorized" ? "This test pair is no longer authorized."
        : "Call ended.";
      this.resetCall();
      this.update("ended", message);
      return;
    }
    if (state.state !== "accepted" || this.peer || !this.allows(this.incoming?"canReceive":"canStart")) return;
    if (this.incoming && (this.acceptIntent!==state.callId || document.hidden)) {
      this.fail(new Error("microphone_hidden")); return;
    }
    this.update("negotiating");
    this.deadline(CONNECT_MS);
    try {
      const peer = new RTCPeerConnection(state.ice);
      this.peer = peer;
      peer.ontrack = event => {
        if (this.matching(state.callId)) this.remoteAudio(event.streams[0] ?? new MediaStream([event.track]));
      };
      peer.onconnectionstatechange = () => {
        if (this.peer !== peer || !this.matching(state.callId)) return;
        if (peer.connectionState === "connected") {
          this.wasConnected = true;
          clearTimeout(this.timer);
          this.update("connected");
          void this.request("media", { callId: state.callId, state: "connected" }).catch(() => {});
        } else if (peer.connectionState === "failed" || peer.connectionState === "closed") this.fail(new Error("Call setup failed"));
        else if (peer.connectionState === "disconnected") {
          if (this.wasConnected) {
            this.update("reconnecting");
            void this.request("media", { callId: state.callId, state: "reconnecting" }).catch(() => {});
          }
          this.deadline(CONNECT_MS);
        }
      };
      peer.onicecandidate = event => {
        if (!event.candidate || !this.matching(state.callId)) return;
        const candidate = event.candidate.toJSON();
        if (this.offerDelivered) this.sendCandidate(state.callId, candidate);
        else if (this.localCandidates.length < MAX_CANDIDATES) this.localCandidates.push(candidate);
      };
      // Do not request or transmit microphone audio until the resident accepts.
      const choice = this.incoming ? {
        callId:state.callId, until:Date.now()+MIC_CHOICE_MS,
        timer:setTimeout(()=>{if(this.matching(state.callId))this.fail(new Error("microphone_selection_expired"));},MIC_CHOICE_MS),
      } : null;
      this.micChoice=choice;
      let stream:MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio:this.selectedMic ? {deviceId:{exact:this.selectedMic}} : true,video:false,
        });
      } catch(error) {
        if(this.matching(state.callId) && (!choice || this.micChoice===choice)) {
          const denied=error instanceof Error && ["NotAllowedError","SecurityError"].includes(error.name);
          const missing=error instanceof Error && ["OverconstrainedError","NotFoundError","NotReadableError"].includes(error.name);
          this.fail(denied ? new Error("microphone permission denied") : missing ? new Error("microphone_unavailable") : error);
        }
        return;
      }
      const matchesChoice=!choice || (choice===this.micChoice && this.acceptIntent===state.callId && Date.now()<choice.until);
      const choiceWasCurrent=choice!==null && choice===this.micChoice;
      if(choiceWasCurrent)this.clearMicChoice();
      if (!this.matching(state.callId) || !matchesChoice || document.hidden) {
        stream.getTracks().forEach(track=>track.stop());
        if(this.matching(state.callId) && (choiceWasCurrent || matchesChoice))this.fail(new Error(matchesChoice?"microphone_hidden":"microphone_selection_expired"));
        return;
      }
      this.local = stream;
      stream.getTracks().forEach(track => peer.addTrack(track, stream));
      this.mediaReady = true;
      if (this.incoming) {
        if (this.offerWaiting) await this.acceptOffer(state.callId, this.offerWaiting);
        return;
      }
      const offer = await peer.createOffer();
      if (!this.matching(state.callId)) return;
      await peer.setLocalDescription(offer);
      if (!this.matching(state.callId)) return;
      await this.request("signal", { callId: state.callId, kind: "offer", data: offer });
      if (!this.matching(state.callId)) return;
      this.offerDelivered = true;
      this.localCandidates.splice(0).forEach(candidate => this.sendCandidate(state.callId, candidate));
    } catch (error) { if (this.matching(state.callId)) this.fail(error); }
  }

  private sendCandidate(callId: string, candidate: RTCIceCandidateInit) {
    void this.request("signal", { callId, kind: "ice", data: candidate }).catch(error => { if (this.matching(callId)) this.fail(error); });
  }

  private async receiveSignal(signal: Signal) {
    if (!this.matching(signal?.callId) || !standardVoicePacketMatches(signal, this.input, this.callId)) return;
    const peer = this.peer;
    try {
      if (signal.kind === "offer" && this.incoming && !this.answering) {
        this.offerWaiting = signal.data as RTCSessionDescriptionInit;
        if (this.mediaReady) await this.acceptOffer(signal.callId, this.offerWaiting);
      } else if (signal.kind === "answer" && peer && !this.incoming && !this.answering && !peer.remoteDescription) {
        this.answering = true;
        await peer.setRemoteDescription(signal.data as RTCSessionDescriptionInit);
        while (this.matching(signal.callId) && this.remoteCandidates.length) await peer.addIceCandidate(this.remoteCandidates.shift());
      } else if (signal.kind === "ice") {
        const candidate = signal.data as RTCIceCandidateInit;
        if (peer?.remoteDescription) await peer.addIceCandidate(candidate);
        else if (this.remoteCandidates.length < MAX_CANDIDATES) this.remoteCandidates.push(candidate);
      }
    } catch (error) { if (this.matching(signal.callId)) this.fail(error); }
  }

  private async acceptOffer(callId: string, offer: RTCSessionDescriptionInit) {
    const peer = this.peer;
    if (!peer || this.answering || !this.matching(callId)) return;
    this.answering = true;
    await peer.setRemoteDescription(offer);
    while (this.matching(callId) && this.remoteCandidates.length) await peer.addIceCandidate(this.remoteCandidates.shift());
    if (!this.matching(callId)) return;
    const answer = await peer.createAnswer();
    if (!this.matching(callId)) return;
    await peer.setLocalDescription(answer);
    if (!this.matching(callId)) return;
    await this.request("signal", { callId, kind: "answer", data: answer });
    if (!this.matching(callId)) return;
    this.offerDelivered = true;
    this.localCandidates.splice(0).forEach(candidate => this.sendCandidate(callId, candidate));
  }

  async checkAudio() {
    const peer=this.peer, callId=this.callId;
    if(!peer || !callId || peer.connectionState!=="connected")return null;
    const sample=async()=>{
      const stats=await peer.getStats();
      const rows: Record<string,unknown>[]=[];
      stats.forEach(row=>rows.push(row));
      return facilityVoiceAudioSample(rows);
    };
    try {
      const first=await sample();
      await new Promise(resolve=>setTimeout(resolve,1600));
      if(this.peer!==peer || !this.matching(callId) || peer.connectionState!=="connected")return null;
      const second=await sample();
      if(this.peer!==peer || !this.matching(callId))return null;
      const live=this.local?.getAudioTracks().filter(track=>track.readyState==="live") || [];
      return {...facilityVoiceAudioDelta(first,second),micState:!live.length ? "Unavailable" : live.every(track=>!track.enabled) ? "Off" : live.every(track=>track.muted) ? "Not supplying audio" : "Enabled"};
    } catch { return null; }
  }

  get capturedMicrophoneLabel() { return this.local?.getAudioTracks()[0]?.label.trim().slice(0,140) || null; }

  setMuted(muted: boolean) {
    const tracks = this.local?.getAudioTracks() || [];
    tracks.forEach(track => { track.enabled = !muted; });
    return tracks.length > 0;
  }

  hangup() {
    if (this.closed) return;
    this.acceptIntent=null;
    this.clearMicChoice();
    if (this.callId) {
      const callId = this.callId;
      void this.request("hangup", { callId }).catch(error => { if (this.matching(callId)) this.fail(error); });
      return;
    }
    this.close();
    this.update("ended", "Call ended.");
  }

  private fail(error: unknown) {
    if (this.closed) return;
    if (this.registered && this.socket?.connected) {
      if (this.callId) this.socket.emit(PREFIX + "hangup", { callId: this.callId, threadId: this.input.threadId }, () => {});
      this.resetCall();
    } else this.close();
    this.update("failed", publicError(error));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    const socket = this.socket;
    if (socket?.connected) {
      if (this.callId) socket.emit(PREFIX + "hangup", { callId: this.callId, threadId: this.input.threadId }, () => {});
      socket.emit(PREFIX + "unregister", {threadId:this.input.threadId}, () => {});
    }
    socket?.removeAllListeners();
    socket?.disconnect();
    this.socket = null;
    this.registered = false;
    this.resetCall();
  }

  private resetCall() {
    clearTimeout(this.timer);
    this.clearMicChoice();
    this.acceptIntent=null;
    this.selectedMic=undefined;
    this.callId = null;
    this.incoming = false;
    this.mediaReady = false;
    this.wasConnected = false;
    this.offerWaiting = null;
    this.offerDelivered = false;
    this.answering = false;
    if (this.peer) {
      this.peer.onconnectionstatechange = null;
      this.peer.onicecandidate = null;
      this.peer.ontrack = null;
      this.peer.close();
    }
    this.peer = null;
    this.local?.getTracks().forEach(track => track.stop());
    this.local = null;
    this.localCandidates.length = 0;
    this.remoteCandidates.length = 0;
    this.pendingState.length = 0;
  }
}
