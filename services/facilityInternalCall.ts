"use client";

import { io, type Socket } from "socket.io-client";

export type FacilityCallPhase = "connecting" | "ringing" | "negotiating" | "connected" | "reconnecting" | "ended" | "failed";
type CallState = { callId: string; homeId: string; state: "accepted" | "ended"; reason?: string; ice?: RTCConfiguration };
type Signal = { callId: string; kind: "offer" | "answer" | "ice"; data: RTCSessionDescriptionInit | RTCIceCandidateInit };
type Ack = { ok: boolean; callId?: string; error?: string; expiresAt?: string | number };
const PREFIX = "internal-call:";
const MAX_CANDIDATES = 48;
const RING_MS = 35_000;
const CONNECT_MS = 35_000;

function publicError(error: unknown) {
  const value = String(error instanceof Error ? error.message : error || "").toLowerCase();
  if (value === "resident_not_ready") return "Open Oyi on the test iPhone, tap Receive test calls, then wait for Ready and try again.";
  if (value === "not_available") return "This operator, home or test window is not approved for calling.";
  if (value === "rtc_unavailable") return "The resident accepted, but audio setup is unavailable. Try again.";
  if (value === "temporarily_unavailable") return "The call service could not check this request. Try again in a moment.";
  if (value === "test_session_already_enabled") return "The call pilot is already active in another tab. End that attempt first.";
  if (value === "retry_later") return "Wait a few seconds before dialing again.";
  if (/notallowed|permission denied|microphone/.test(value)) return "Microphone access is required to connect the call.";
  if (/offline|unavailable|not_registered|not_online|not_ready/.test(value)) return "The connection to the call service dropped. Check the connection and try again.";
  if (/busy|registered|in_progress/.test(value)) return "A test call or pilot session is already active.";
  if (/forbidden|not_allowed|unauthorized|permission/.test(value)) return "This account or home is not approved for the pilot.";
  if (/timeout|expired/.test(value)) return "The test call timed out.";
  return "The test call could not connect.";
}

export class FacilityInternalCall {
  private socket: Socket | null = null;
  private callId: string | null = null;
  private peer: RTCPeerConnection | null = null;
  private local: MediaStream | null = null;
  private remoteCandidates: RTCIceCandidateInit[] = [];
  private localCandidates: RTCIceCandidateInit[] = [];
  private offerDelivered = false;
  private pendingState: CallState[] = [];
  private answering = false;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly input: { token: string; homeId: string; residentId: string },
    private readonly update: (phase: FacilityCallPhase, message?: string) => void,
    private readonly remoteAudio: (stream: MediaStream) => void,
  ) {}

  private request(event: string, payload: object): Promise<Ack> {
    const socket = this.socket;
    if (!socket?.connected) return Promise.reject(new Error("offline"));
    return new Promise((resolve, reject) => {
      socket.timeout(6_000).emit(PREFIX + event, payload, (error: Error | null, result?: Ack) => {
        if (error || !result?.ok) reject(new Error(result?.error || "timeout"));
        else resolve(result);
      });
    });
  }

  async start() {
    if (this.closed || this.socket) return;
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
    socket.once("disconnect", () => this.fail(new Error("offline")));
    socket.on(PREFIX + "state", (state: CallState) => {
      if (!this.callId && state?.homeId === this.input.homeId && this.pendingState.length < 4) this.pendingState.push(state);
      else void this.receiveState(state);
    });
    socket.on(PREFIX + "signal", (signal: Signal) => { void this.receiveSignal(signal); });
    socket.once("connect", async () => {
      try {
        await this.request("register", { surface: "facility" });
        if (this.closed) return;
        const session = await this.request("start", { homeId: this.input.homeId, residentId: this.input.residentId });
        if (this.closed) return;
        if (!session.callId) throw new Error("Invalid call response");
        this.callId = session.callId;
        this.deadline(RING_MS);
        this.update("ringing");
        this.pendingState.splice(0).forEach(state => { void this.receiveState(state); });
      } catch (error) { this.fail(error); }
    });
    socket.connect();
  }

  private deadline(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail(new Error("timeout")), ms);
  }

  private matching(callId: string | undefined) {
    return !this.closed && this.callId !== null && this.callId === callId;
  }

  private async receiveState(state: CallState) {
    if (!this.matching(state?.callId) || state.homeId !== this.input.homeId) return;
    if (state.state === "ended") {
      const message = state.reason === "declined" ? "The resident declined the call."
        : ["timeout", "missed", "unanswered"].includes(state.reason || "") ? "The resident didn’t answer."
        : state.reason === "disconnected" ? "The call connection dropped. Open Oyi on the iPhone and make sure it is ready before trying again."
        : state.reason === "rtc_unavailable" ? "The resident accepted, but audio setup was unavailable."
        : ["pilot_expired", "pilot_timeout"].includes(state.reason || "") ? "The call test window ended."
        : state.reason === "no_longer_authorized" ? "This test pair is no longer authorized."
        : "Call ended.";
      this.close();
      this.update("ended", message);
      return;
    }
    if (state.state !== "accepted" || this.peer) return;
    this.update("negotiating");
    this.deadline(CONNECT_MS);
    try {
      const peer = new RTCPeerConnection(state.ice);
      this.peer = peer;
      peer.ontrack = event => {
        if (!this.closed) this.remoteAudio(event.streams[0] ?? new MediaStream([event.track]));
      };
      peer.onconnectionstatechange = () => {
        if (this.closed) return;
        if (peer.connectionState === "connected") {
          clearTimeout(this.timer);
          this.update("connected");
        } else if (peer.connectionState === "failed" || peer.connectionState === "closed") this.fail(new Error("Call setup failed"));
        else if (peer.connectionState === "disconnected") { this.update("reconnecting"); this.deadline(CONNECT_MS); }
      };
      peer.onicecandidate = event => {
        if (!event.candidate || !this.matching(state.callId)) return;
        const candidate = event.candidate.toJSON();
        if (this.offerDelivered) this.sendCandidate(state.callId, candidate);
        else if (this.localCandidates.length < MAX_CANDIDATES) this.localCandidates.push(candidate);
      };
      // Do not request or transmit microphone audio until the resident accepts.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (!this.matching(state.callId)) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.local = stream;
      stream.getTracks().forEach(track => peer.addTrack(track, stream));
      const offer = await peer.createOffer();
      if (!this.matching(state.callId)) return;
      await peer.setLocalDescription(offer);
      if (!this.matching(state.callId)) return;
      await this.request("signal", { callId: state.callId, kind: "offer", data: offer });
      if (!this.matching(state.callId)) return;
      this.offerDelivered = true;
      this.localCandidates.splice(0).forEach(candidate => this.sendCandidate(state.callId, candidate));
    } catch (error) { this.fail(error); }
  }

  private sendCandidate(callId: string, candidate: RTCIceCandidateInit) {
    void this.request("signal", { callId, kind: "ice", data: candidate }).catch(error => this.fail(error));
  }

  private async receiveSignal(signal: Signal) {
    if (!this.matching(signal?.callId) || !this.peer) return;
    const peer = this.peer;
    try {
      if (signal.kind === "answer" && !this.answering && !peer.remoteDescription) {
        this.answering = true;
        await peer.setRemoteDescription(signal.data as RTCSessionDescriptionInit);
        while (this.matching(signal.callId) && this.remoteCandidates.length) await peer.addIceCandidate(this.remoteCandidates.shift());
      } else if (signal.kind === "ice") {
        const candidate = signal.data as RTCIceCandidateInit;
        if (peer.remoteDescription) await peer.addIceCandidate(candidate);
        else if (this.remoteCandidates.length < MAX_CANDIDATES) this.remoteCandidates.push(candidate);
      }
    } catch (error) { this.fail(error); }
  }

  setMuted(muted: boolean) {
    const tracks = this.local?.getAudioTracks() || [];
    tracks.forEach(track => { track.enabled = !muted; });
    return tracks.length > 0;
  }

  hangup() {
    if (this.closed) return;
    this.close();
    this.update("ended", "Call ended.");
  }

  private fail(error: unknown) {
    if (this.closed) return;
    this.close();
    this.update("failed", publicError(error));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    const socket = this.socket;
    if (socket?.connected) {
      if (this.callId) socket.emit(PREFIX + "hangup", { callId: this.callId }, () => {});
      socket.emit(PREFIX + "unregister", {}, () => {});
    }
    socket?.removeAllListeners();
    socket?.disconnect();
    this.socket = null;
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
