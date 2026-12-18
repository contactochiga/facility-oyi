"use client";

import { useEffect, useRef, useState } from "react";
import { Phone } from "lucide-react";
import { FacilityInternalCall, type FacilityCallPhase } from "@/services/facilityInternalCall";
import { type ThreadLite } from "@/services/messagesService";
import { useSessionStore } from "@/store/useSessionStore";
import { allowedMessageCallTarget, messageCallScope, scopedMessageCallView } from "@/lib/facilityMessageCall";

const PILOT = process.env.NEXT_PUBLIC_OYI_INTERNAL_CALL_PILOT === "true";
const CALLOUT: Record<FacilityCallPhase, string> = {
  connecting: "Checking test-call access…",
  ringing: "Ringing the resident’s test app…",
  negotiating: "Accepted. Connecting audio…",
  connected: "Audio connected",
  ended: "Call ended",
  failed: "Call unavailable",
};
const iconButton = "grid h-8 w-8 place-items-center rounded-md text-[var(--fm-muted)] hover:bg-[var(--fm-panel)] hover:text-[var(--fm-ink)] disabled:cursor-not-allowed disabled:opacity-50";
type CallView = { scope: string; phase: FacilityCallPhase; message?: string };

export function useFacilityThreadPilotCall(thread: ThreadLite | null, actorId: string | undefined, canRead: boolean, refreshThread: (threadId: string) => Promise<void>) {
  const token = useSessionStore(state => state.token);
  const target = allowedMessageCallTarget({ enabled: PILOT && canRead && Boolean(token), actorId, thread });
  const scope = messageCallScope(actorId, target);
  const call = useRef<FacilityInternalCall | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const refreshTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [view, setView] = useState<CallView | null>(null);
  const shown = scopedMessageCallView(scope, view);
  const active = shown && shown.phase !== "ended" && shown.phase !== "failed";

  // Never carry the local outcome, media or socket to a different conversation,
  // account, session or recipient, even if their display names are identical.
  useEffect(() => {
    setView(null);
    const el = audio.current;
    return () => {
      refreshTimers.current.forEach(clearTimeout);
      refreshTimers.current = [];
      call.current?.close();
      call.current = null;
      if (el) { el.pause(); el.srcObject = null; }
    };
  }, [scope, token]);

  function start() {
    if (!target || !scope || !token || call.current) return;
    const controller = new FacilityInternalCall({ token, ...target }, (phase, message) => {
      if (call.current !== controller) return;
      setView({ scope, phase, message });
      if (phase === "ended" || phase === "failed") {
        if (audio.current) { audio.current.pause(); audio.current.srcObject = null; }
        call.current = null;
        if (phase === "ended") {
          refreshTimers.current.forEach(clearTimeout);
          refreshTimers.current = [900, 2800].map(delay => setTimeout(() => { void refreshThread(target.threadId); }, delay));
        }
      }
    }, stream => {
      if (call.current !== controller || !audio.current) return;
      audio.current.srcObject = stream;
      void audio.current.play().catch(() => {});
    });
    call.current = controller;
    void controller.start();
  }

  const available = Boolean(target);
  const title = available ? "Start foreground test call" : "Calling isn’t available for this conversation";
  const button = <button type="button" disabled={!available || Boolean(active)} onClick={start} title={title} aria-label={title} className={iconButton}><Phone className="h-4 w-4" /></button>;
  const notice = available ? <>
    <audio ref={audio} autoPlay aria-label="Resident test-call audio" className="hidden"/>
    {shown ? <div className="mx-auto flex max-w-sm flex-wrap items-center justify-center gap-2 rounded-xl border border-[var(--fm-line)] bg-[var(--fm-panel)] px-3 py-2 text-xs text-[var(--fm-ink)]">
      <Phone className="h-3.5 w-3.5 text-[var(--fm-muted)]" aria-hidden="true"/>
      <span role="status">{shown.message || CALLOUT[shown.phase]}</span>
      {active ? <>
        {shown.phase === "connected" ? <button type="button" className="underline" onClick={() => void audio.current?.play().catch(() => {})}>Play audio</button> : null}
        <button type="button" className="underline" onClick={() => call.current?.hangup()}>{shown.phase === "ringing" ? "Cancel call" : "End call"}</button>
      </> : <button type="button" className="underline" onClick={() => setView(null)}>Dismiss</button>}
    </div> : null}
  </> : null;
  return { button, notice };
}
