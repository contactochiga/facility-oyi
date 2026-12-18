"use client";

import { useEffect, useRef, useState } from "react";
import { Phone } from "lucide-react";
import { FacilityInternalCall, type FacilityCallPhase } from "@/services/facilityInternalCall";
import { useSessionStore } from "@/store/useSessionStore";
import styles from "./FacilityStructureWorkspace.module.css";

const PILOT = process.env.NEXT_PUBLIC_OYI_INTERNAL_CALL_PILOT === "true";
const PHASE: Record<FacilityCallPhase, string> = {
  connecting: "Checking test-call access…",
  ringing: "Ringing the resident’s test app…",
  negotiating: "Accepted. Connecting audio…",
  connected: "Audio connected",
  reconnecting: "Reconnecting audio…",
  ended: "Call ended",
  failed: "Call unavailable",
};

export default function PilotResidentCall({ homeId, residentId }: { homeId: string; residentId: string }) {
  const token = useSessionStore(state => state.token);
  const call = useRef<FacilityInternalCall | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [view, setView] = useState<{ scope: string; phase: FacilityCallPhase; message?: string } | null>(null);
  const [muted, setMuted] = useState(false);
  const scope = `${homeId}/${residentId}`;
  const shown = view?.scope === scope ? view : null;
  useEffect(() => {
    setView(null);
    setMuted(false);
    const el = audio.current;
    return () => {
      call.current?.close();
      call.current = null;
      if (el) { el.pause(); el.srcObject = null; }
    };
  }, [homeId, residentId, token]);
  function start() {
    if (!PILOT || !token || call.current) return;
    setMuted(false);
    const controller = new FacilityInternalCall({ token, homeId, residentId }, (phase, message) => {
      setView({ scope, phase, message });
      if (phase === "ended" || phase === "failed") {
        if (audio.current) { audio.current.pause(); audio.current.srcObject = null; }
        call.current = null;
      }
    }, stream => {
      if (!audio.current) return;
      audio.current.srcObject = stream;
      void audio.current.play().catch(() => {});
    });
    call.current = controller;
    void controller.start();
  }
  if (!PILOT || !token) return <button type="button" disabled title="Calling is not available yet" aria-label="Call resident (unavailable)" className={`${styles.iconButton} cursor-not-allowed opacity-50`}><Phone className="size-4"/></button>;
  const active = shown && !["ended", "failed"].includes(shown.phase);
  return <div className="relative">
    <button type="button" title="Start foreground test call" aria-label="Start foreground test call" onClick={start} disabled={Boolean(active)} className={styles.iconButton}><Phone className="size-4"/></button>
    <audio ref={audio} autoPlay aria-label="Resident call audio" className="hidden"/>
    {shown ? <div className="absolute right-0 top-9 z-20 w-56 rounded-lg border border-[var(--line)] bg-[var(--card)] p-3 text-xs text-[var(--ink)] shadow">
      <p role="status">{shown.message || PHASE[shown.phase]}</p>
      {active ? <div className="mt-2 flex flex-wrap gap-2">
        {shown.phase === "connected" || shown.phase === "reconnecting" ? <>
          <button type="button" aria-pressed={muted} onClick={() => { if (call.current?.setMuted(!muted)) setMuted(!muted); }} className={styles.quiet}>{muted ? "Unmute" : "Mute"}</button>
          <button type="button" onClick={() => void audio.current?.play().catch(() => {})} className={styles.quiet}>Play audio</button>
        </> : null}
        <button type="button" onClick={() => call.current?.hangup()} className={styles.quiet}>{["connecting", "ringing", "negotiating"].includes(shown.phase) ? "Cancel call" : "End call"}</button>
      </div> : <div className="mt-2 flex flex-wrap gap-2">
        {shown.phase === "failed" ? <button type="button" onClick={start} className={styles.quiet}>Try again</button> : null}
        <button type="button" onClick={() => setView(null)} className={styles.quiet}>Dismiss</button>
      </div>}
    </div> : null}
  </div>;
}
