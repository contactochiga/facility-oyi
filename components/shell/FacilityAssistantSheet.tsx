"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronRight, Mic, Plus, Volume2, VolumeX } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { OyiComposer as SharedOyiComposer } from "oyi-interaction";
import OyiInteractionShell from "@/components/oyi-shell/OyiInteractionShell";
import type { OyiShellCapability, OyiShellMessage } from "@/components/oyi-shell/types";
import { activeFacilityConfirmation, bindFacilityDecision, facilityDecisionForMessage, isFacilityDecisionAction, type FacilityDecision } from "@/lib/facilityConversationConfirmation";
import FacilityConversationFeed from "@/components/assistant/FacilityConversationFeed";
import { useSpeechComposer } from "@/hooks/useSpeechComposer";
import { useViewportDockLayout } from "@/hooks/useViewportDockLayout";
import { deriveFacilityOperationalObject } from "@/services/operationalObjectContext";
import { facilityAssistantFilters, isFacilityAssistantPageLink } from "@/lib/facilityAssistantRoutes";
import { useContextStore } from "@/store/useContextStore";
import { useFacilityAssistantStore } from "@/store/useFacilityAssistantStore";
import { getFacilityConversationScopeKey, useFacilityConversationStore, type FacilityChatMessage } from "@/store/useFacilityConversationStore";
import { useSessionStore } from "@/store/useSessionStore";
import { facilityHomeStarters } from "@/lib/facilityHomeStarters";

import { facilityWorkspaceIcon } from "@/lib/facilityWorkspaceIcons";

function facilityGreetingName(fullName?: string, estateNames: readonly (string | null | undefined)[] = []) {
  const name = typeof fullName === "string" ? fullName.trim() : "";
  if (!name) return "";
  const matchKey = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
  // A shared facility identity should read as its full label, not a person's first name.
  return estateNames.some(estate => typeof estate === "string" && matchKey(estate) === matchKey(name))
    ? name
    : name.split(/\s+/u)[0];
}

function facilityGreeting() {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export default function FacilityAssistantSheet({ inline = false, dock = false }: { inline?: boolean; dock?: boolean } = {}) {
  const router = useRouter();
  const currentPath = usePathname() || "/home";
  const pathname = inline ? "/home" : currentPath;
  const searchParams = useSearchParams();
  const { user } = useSessionStore();
  const { context } = useContextStore();
  const greetingName = facilityGreetingName(user?.full_name, [context?.estate?.name, ...(context?.available_estates ?? []).map(estate => estate.name)]);
  const { open, focusHint, source, activeContext, openAssistant, closeAssistant } = useFacilityAssistantStore();
  const { messages, threads, threadId, busy, loading, hydratedFor, error, hydrate, restoreThread, sendMessage } = useFacilityConversationStore();
  const shown = inline || dock || open;
  const needsVerifiedScope = inline || dock;
  const scopeKey = getFacilityConversationScopeKey();
  const inlineReady = Boolean(scopeKey && hydratedFor === scopeKey && !loading);
  const visibleMessages = !needsVerifiedScope || inlineReady ? messages : [];
  const [input, setInput] = useState("");
  const [decisionDraft, setDecisionDraft] = useState<{ messageId: string; decision: FacilityDecision } | null>(null);
  const activeConfirmationId = !busy && inlineReady ? activeFacilityConfirmation(visibleMessages, threadId, pathname) : null;
  const draftDecision = (messageId: string, decision: FacilityDecision) => {
    const current = useFacilityConversationStore.getState();
    if (!inlineReady || current.busy || current.hydratedFor !== getFacilityConversationScopeKey() ||
      activeFacilityConfirmation(current.messages, current.threadId, pathname) !== messageId) return;
    setDecisionDraft({ messageId, decision });
    setInput(decision);
    composerRef.current?.querySelector("textarea")?.focus();
  };
  const starters = inline && inlineReady && !error && !busy
    ? facilityHomeStarters(context?.permissions || [], threads)
    : [];
  function chooseStarter(prompt: string) {
    setInput(prompt);
    composerRef.current?.querySelector("textarea")?.focus();
  }
  const [historyOpen, setHistoryOpen] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(!needsVerifiedScope);
  const composerRef = useRef<HTMLFormElement | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const spokenRef = useRef("");
  const voice = useSpeechComposer(setInput);
  const { viewportHeight, keyboardInset } = useViewportDockLayout({ active: shown && !needsVerifiedScope, dockRef: composerRef, lockDocument: !needsVerifiedScope });

  const pageFilters = useMemo(() => facilityAssistantFilters(searchParams), [searchParams]);
  const safeParams = useMemo(() => new URLSearchParams(pageFilters), [pageFilters]);
  const scopedActiveContext = activeContext?.route.split(/[?#]/, 1)[0] === pathname &&
    activeContext.scope.estate_id === context?.estate_id ? activeContext : null;
  const moduleContext = useMemo(() => pathname.replace(/^\//, "").split("/")[0] || "home", [pathname]);
  const operationalObject = useMemo(() => deriveFacilityOperationalObject({ module: moduleContext, pathname, estate_id: context?.estate_id || (user as any)?.estate_id || null, home_id: context?.home_id || null, searchParams: safeParams }), [context?.estate_id, context?.home_id, moduleContext, pathname, safeParams, user]);
  const activeOperationalObject = useMemo(() => {
    const activeContext = scopedActiveContext;
    const object = activeContext?.selected_subobject || activeContext?.primary_object;
    if (!activeContext || !object) return null;
    return {
      object_type: object.object_type, canonical_id: object.canonical_id, label: object.label,
      estate_id: activeContext.scope.estate_id, building_id: activeContext.scope.building_id,
      home_id: activeContext.scope.home_id, room_id: activeContext.scope.room_id,
      parent_id: "parent_id" in object ? object.parent_id || null : null,
      source_module: activeContext.primary_object?.source_module || activeContext.module,
      metadata: { active_context: { context_id: activeContext.context_id, context_version: activeContext.context_version, source: activeContext.source }, visible_state: activeContext.visible_state },
    };
  }, [scopedActiveContext]);
  const pending = messages.find((message) => message.pending);

  useEffect(() => {
    if (!inline && searchParams.get("oyi") === "open" && !open) openAssistant();
  }, [inline, open, openAssistant, searchParams]);
  useEffect(() => { if (open && ((!needsVerifiedScope && !inline) || (focusHint && scopedActiveContext))) setInput(focusHint || ""); }, [focusHint, open, inline, needsVerifiedScope, scopedActiveContext]);
  useEffect(() => {
    if (!shown || (needsVerifiedScope && !scopeKey)) return;
    void hydrate({ context, estateId: context?.estate_id || (user as any)?.estate_id || null, homeId: context?.home_id || null, userId: (user as any)?.id || null });
  }, [context, hydrate, shown, user, needsVerifiedScope, scopeKey]);
  useEffect(() => {
    if (!shown || (needsVerifiedScope && !inlineReady) || !voiceReplyEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const latest = [...messages].reverse().find((item) => item.role === "assistant" && !item.pending && item.content.trim());
    if (!latest || spokenRef.current === latest.id) return;
    spokenRef.current = latest.id;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(latest.content));
  }, [messages, shown, needsVerifiedScope, inlineReady, voiceReplyEnabled]);

  useEffect(() => {
    if (dock && open && feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
  }, [dock, open, visibleMessages]);

  async function send(value = input) {
    const message = value.trim();
    if (!message || busy || (needsVerifiedScope && !inlineReady)) return;
    const current = useFacilityConversationStore.getState();
    const decision = facilityDecisionForMessage(message);
    if (decisionDraft && decision &&
      activeFacilityConfirmation(current.messages, current.threadId, pathname) !== decisionDraft.messageId) {
      setInput("");
      setDecisionDraft(null);
      return;
    }
    const decisionBinding = decision ? bindFacilityDecision(
      current.messages, current.threadId, pathname, decision, decisionDraft?.messageId,
    ) : null;
    if (dock) openAssistant();
    setDecisionDraft(null);
    setInput("");
    await sendMessage({ message: decisionBinding?.decision || message, decisionBinding, context, estateId: context?.estate_id || (user as any)?.estate_id || null, homeId: context?.home_id || null, role: user?.role || null, module: moduleContext, page: pathname, route: pathname, filters: pageFilters, focusHint: !scopedActiveContext ? null : focusHint || null, operationalObject: activeOperationalObject || operationalObject, activeIntelligenceContext: scopedActiveContext });
  }
  function handleAction(action: Record<string, any>) {
    if (action.route) { if (isFacilityAssistantPageLink(action.route)) { closeAssistant(); router.push(action.route); } return; }
    if (isFacilityDecisionAction(action)) return;
    if (action.prompt || action.label) void send(String(action.prompt || action.label));
  }

  const capabilities = useMemo<OyiShellCapability[]>(() => voice.supported ? [{ id: "voice-input", label: "Voice input", description: "Speak a request for Oyi to transcribe", icon: Mic, onSelect: () => { voice.clearError(); voice.start(); } }] : [], [voice]);
  const starter = (user as any)?.estate_id ? `Summarize current operational attention for ${String((user as any)?.estate_name || "this estate")}.` : "Summarize current operational attention.";

  if (dock) return <section
    className="fcp-shared-oyi-dock"
    aria-label="Oyi contextual conversation"
    onKeyDown={event => { if (event.key === "Escape" && open) { event.stopPropagation(); closeAssistant(); } }}
  >
    {open ? <div id="facility-oyi-dock-replies" className="fcp-shared-oyi-replies" ref={feedRef} role="log" aria-label="Oyi conversation">
      {visibleMessages.length > 0 ? <FacilityConversationFeed messages={visibleMessages.filter(message => !message.pending)} emptyMessage="" onAction={handleAction} activeConfirmationId={activeConfirmationId} latestMessageId={visibleMessages.at(-1)?.id||null} onDecision={draftDecision} interactive={false} compact />
        : <p>{inlineReady ? "Ask Oyi about this workspace." : "Verifying Facility context…"}</p>}
      {busy && <p role="status">Checking Facility records…</p>}
      {error && <p role="status">{error}</p>}
    </div> : null}
    <div className="fcp-shared-oyi-row">
      <SharedOyiComposer
        controlsLayout="expanded" inputLabel="Ask Oyi"
        value={input} onChange={setInput} onSubmit={value => void send(value)}
        disabled={!inlineReady} turnInFlight={busy}
        capabilitySlot={<button type="button" disabled className="oyi-icon-button" aria-label="Attachments unavailable" title="Attachments are not supported here"><Plus size={19} aria-hidden="true" /></button>}
        voiceAvailable={voice.supported} voiceActive={voice.recording} voiceElapsedSeconds={voice.elapsed}
        onStartVoice={voice.supported ? () => { voice.clearError(); voice.start(); } : undefined}
        onStopVoice={voice.stop} onCancelVoice={voice.cancel}
      />
      <button type="button" className="fcp-oyi-expand" aria-label={open ? "Minimize Oyi conversation" : "Expand Oyi conversation"} aria-expanded={open} disabled={!inlineReady} onClick={() => open ? closeAssistant() : openAssistant()}>
        {open ? <ChevronDown size={18} aria-hidden="true" /> : <ArrowUpRight size={18} aria-hidden="true" />}
      </button>
    </div>
    {voice.error && <p className="fcp-oyi-error" role="status">{voice.error}</p>}
  </section>;

  return <OyiInteractionShell
    open={shown} inline={inline} title="Oyi" subtitle="Facility Intelligence"
    contextLabel={source === "voice" ? "Voice" : undefined}
    messages={visibleMessages} processingLabel={inline && !inlineReady ? null : pending?.content || (busy ? "Checking facility records…" : null)}
    input={input} onInputChange={setInput} onSubmit={(value) => void send(value)}
    onClose={() => { voice.cancel(); setHistoryOpen(false); closeAssistant(); }} busy={busy || (inline && !inlineReady)} disabled={inline && !inlineReady}
    capabilities={inline && !inlineReady ? [] : capabilities} onStartVoice={voice.supported && (!inline || inlineReady) ? () => { voice.clearError(); voice.start(); } : undefined}
    voiceActive={voice.recording} voiceElapsed={voice.elapsed} voiceError={voice.error}
    onStopVoice={voice.stop} onCancelVoice={voice.cancel} composerRef={composerRef}
    panelStyle={inline ? undefined : { maxHeight: viewportHeight ? `${Math.max(viewportHeight - 24, 320)}px` : undefined, paddingBottom: `calc(env(safe-area-inset-bottom) + ${keyboardInset}px)` }}
    onToggleHistory={inline ? undefined : () => setHistoryOpen((current) => !current)} historyOpen={historyOpen}
    headerActions={<button type="button" className="oyi-shell-header-button" onClick={() => setVoiceReplyEnabled((current) => !current)} aria-label={voiceReplyEnabled ? "Disable voice replies" : "Enable voice replies"} aria-pressed={voiceReplyEnabled}>{voiceReplyEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}</button>}
    history={<div className="max-h-44 overflow-y-auto border-b border-white/[0.09] p-2.5"><p className="px-1.5 pb-1.5 text-[10px] uppercase tracking-[0.08em] text-zinc-400">Recent conversations</p>{threads.length ? <div className="space-y-1">{threads.map((thread) => <button key={thread.id} type="button" onClick={() => { void restoreThread(thread.id); setHistoryOpen(false); }} className="block w-full rounded-[4px] px-2 py-1.5 text-left text-[12px] text-zinc-300 hover:bg-white/[0.05]"><span className="block truncate">{thread.title || "Operational conversation"}</span></button>)}</div> : <p className="px-2 py-3 text-[12px] text-zinc-500">No saved conversations yet.</p>}</div>}
    emptyState={inline ? <section className="fcp-welcome" aria-label="Facility Home">
      <div className="fcp-home-greeting">
        <h1>{inlineReady ? `${facilityGreeting()}${greetingName ? `, ${greetingName}` : ""}` : "Oyi Facility Operations"}</h1>
        <p>{error || (inlineReady ? "What would you like to do?" : "Verifying facility context…")}</p>
      </div>
      {starters.length > 0 && <div className="fcp-home-starters" role="group" aria-label="Conversation starters">{starters.map(item => {
        const Icon = facilityWorkspaceIcon(item.domain);
        return <button type="button" key={item.key} onClick={() => chooseStarter(item.prompt)}>
          <span className="fcp-starter-icon" aria-hidden="true"><Icon size={17} /></span>
          <strong>{item.prompt}</strong><ChevronRight className="fcp-starter-arrow" size={15} aria-hidden="true" />
        </button>;
      })}</div>}
    </section> : <div className="rounded-[5px] border border-white/[0.09] bg-white/[0.03] p-3.5"><p className="text-[12.5px] text-white">Facility intelligence is ready.</p><p className="mt-1 text-[11.5px] leading-5 text-zinc-400">Ask about this domain, buildings, assets, utilities, security, maintenance, or finance.</p><button type="button" onClick={() => void send(starter)} className="mt-3 rounded-[4px] border border-sky-300/20 bg-sky-400/10 px-2.5 py-1.5 text-[11.5px] text-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300/70">Start intelligence brief</button></div>}
    renderMessage={(message: OyiShellMessage) => <FacilityConversationFeed key={message.id} messages={[message as FacilityChatMessage]} emptyMessage="" onAction={handleAction} activeConfirmationId={activeConfirmationId} latestMessageId={visibleMessages.at(-1)?.id||null} onDecision={draftDecision} interactive={false} compact />}
  />;
}
