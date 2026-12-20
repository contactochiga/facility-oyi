"use client";

import { create } from "zustand";
import { isExpired } from "@/lib/auth";
import { useContextStore } from "@/store/useContextStore";
import { useSessionStore } from "@/store/useSessionStore";
import { oyiService, type OperationalObject, type OyiChatResponse, type OyiThread, type OyiThreadMessage } from "@/services/oyiService";
import type { OisContext } from "@/store/useContextStore";
import type { FacilityActiveIntelligenceContext } from "@/store/useFacilityAssistantStore";
import { bindFacilityDecision, type FacilityDecisionBinding } from "@/lib/facilityConversationConfirmation";

export type FacilityChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  pending?: boolean;
  cards?: Array<Record<string, any>>;
  sources?: Array<Record<string, any>>;
  suggested_actions?: Array<Record<string, any>>;
  intent?: string;
  understood?: string;
  execution?: Record<string, any>;
  display_mode?: "conversation" | "list" | "detail" | "audit" | "report" | "awareness";
  confirmations?: Array<Record<string, any>>;
  approvalRequired?: boolean;
  requiresConfirmation?: boolean;
  confirmationContext?: { route: string; threadId: string };
};

type FacilityThreadSummary = {
  id: string;
  title?: string | null;
  updated_at?: string;
  module?: string | null;
};

type SendArgs = {
  message: string;
  decisionBinding?: FacilityDecisionBinding | null;
  context?: OisContext | null;
  estateId?: string | null;
  homeId?: string | null;
  role?: string | null;
  module?: string | null;
  page?: string | null;
  route?: string | null;
  filters?: Record<string, string>;
  focusHint?: string | null;
  operationalObject?: Partial<OperationalObject> | null;
  activeIntelligenceContext?: FacilityActiveIntelligenceContext | null;
};

type ConversationState = {
  messages: FacilityChatMessage[];
  threads: FacilityThreadSummary[];
  threadId: string | null;
  busy: boolean;
  loading: boolean;
  hydratedFor: string | null;
  error: string | null;
  hydrate: (args: { context?: OisContext | null; estateId?: string | null; homeId?: string | null; userId?: string | null; force?: boolean }) => Promise<void>;
  restoreThread: (threadId: string) => Promise<void>;
  sendMessage: (args: SendArgs) => Promise<OyiChatResponse | null>;
  resetConversation: () => void;
  clearError: () => void;
};

function id() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function facilityProcessingLabel(module?: string | null) {
  const labels: Record<string, string> = {
    home: "Checking facility records…",
    "live-infrastructure": "Checking infrastructure…",
    "estate-structure": "Reviewing buildings…",
    "hardware-devices": "Reviewing assets…",
    "security-access": "Checking security…",
    utilities: "Checking utilities…",
    services: "Checking utilities…",
    "environment-sensors": "Checking environmental data…",
    environment: "Checking environmental data…",
    "traffic-mobility": "Reviewing access activity…",
    traffic: "Reviewing access activity…",
    maintenance: "Reviewing maintenance…",
    community: "Reviewing community activity…",
    wallets: "Checking finance…",
  };
  return labels[String(module || "")] || "Checking facility records…";
}

function messageFromThread(row: OyiThreadMessage): FacilityChatMessage {
  const metadata = row.metadata || {};
  return {
    id: row.id,
    role: row.role === "user" ? "user" : "assistant",
    content: row.content || "",
    cards: row.cards || [],
    sources: row.sources || [],
    suggested_actions: row.suggested_actions || [],
    intent: typeof metadata.intent === "string" ? metadata.intent : undefined,
    understood: typeof metadata.understood === "string" ? metadata.understood : undefined,
    execution: metadata.execution && typeof metadata.execution === "object" ? metadata.execution as Record<string, any> : undefined,
    display_mode: typeof metadata.display_mode === "string" ? metadata.display_mode as FacilityChatMessage["display_mode"] : "conversation",
  };
}

type ActiveScope = { token: string; key: string; estateId: string; homeId: string | null; context: OisContext };

function getActiveScope(): ActiveScope | null {
  const { token, user } = useSessionStore.getState();
  const { context, error, switching } = useContextStore.getState();
  if (!token || !user?.id || isExpired(user) || !context?.estate_id || switching || error ||
      context.surface !== "facility" || context.actor_id !== user.id ||
      context.estate_id !== user.estate_id) return null;
  const homeId = context.home_id ?? null;
  return { token, context, estateId: context.estate_id, homeId, key: JSON.stringify([user.id, context.estate_id, homeId]) };
}

export function getFacilityConversationScopeKey(): string | null {
  return getActiveScope()?.key ?? null;
}

function sameScope(a: ActiveScope | null, b: ActiveScope | null) {
  return a?.key === b?.key && a?.token === b?.token;
}

function matchesThread(thread: OyiThread | undefined, scope: ActiveScope, threadId?: string) {
  return Boolean(thread?.id && (!threadId || thread.id === threadId) &&
    thread.surface === "facility" && thread.estate_id === scope.estateId &&
    (thread.home_id ?? null) === scope.homeId);
}

const initialState = (): Pick<ConversationState, "threadId" | "threads" | "messages" | "busy" | "loading" | "error" | "hydratedFor"> => ({
  threadId: null, threads: [], messages: [], busy: false, loading: false, error: null, hydratedFor: null,
});

let adoptedScope: ActiveScope | null = null;
let epoch = 0;
function isCurrent(scope: ActiveScope, request: number) {
  return epoch === request && sameScope(scope, getActiveScope());
}
function syncScope() {
  const scope = getActiveScope();
  if (!sameScope(adoptedScope, scope)) {
    adoptedScope = scope;
    epoch++;
    useFacilityConversationStore.setState(initialState());
  }
  return scope;
}

function requestAgrees(args: { context?: OisContext | null; estateId?: string | null; homeId?: string | null; userId?: string | null }, scope: ActiveScope) {
  return (!args.userId || args.userId === scope.context.actor_id) &&
    (!args.estateId || args.estateId === scope.estateId) &&
    (args.homeId == null || args.homeId === scope.homeId) &&
    (!args.context || (args.context.actor_id === scope.context.actor_id &&
      args.context.estate_id === scope.estateId && (args.context.home_id ?? null) === scope.homeId));
}

export const useFacilityConversationStore = create<ConversationState>()((set, get) => ({
  ...initialState(),
  async hydrate(args) {
    const scope = syncScope();
    if (!scope || !requestAgrees(args, scope)) return;
    const state = get();
    if (state.busy || state.loading || (!args.force && state.hydratedFor === scope.key)) return;
    const request = ++epoch;
    set({ loading: true, error: null });
    try {
      const result = await oyiService.listThreads({ context: scope.context, estate_id: scope.estateId, home_id: scope.homeId, limit: 24 });
      if (!isCurrent(scope, request)) return;
      if (result.ok === false || !Array.isArray(result.threads)) throw new Error("Facility history unavailable");
      const threads = result.threads.filter(row => matchesThread(row, scope));
      const summaries = threads.map(row => ({ id: row.id, title: row.title, updated_at: row.updated_at, module: row.module }));
      // Load the sidebar on entry, not an unsolicited transcript. A refresh of
      // an already-selected thread may retain it within this verified scope.
      const threadId = threads.find(row => row.id === get().threadId)?.id;
      if (!threadId) {
        set({ threads: summaries, threadId: null, messages: [], hydratedFor: scope.key, loading: false });
        return;
      }
      const history = await oyiService.getThreadMessages(threadId);
      if (!isCurrent(scope, request)) return;
      if (history.ok === false || !matchesThread(history.thread, scope, threadId) || !Array.isArray(history.messages)) {
        throw new Error("Facility history unavailable");
      }
      set({ threads: summaries, threadId,
        messages: history.messages.filter(row => row.thread_id === threadId).map(messageFromThread),
        hydratedFor: scope.key, loading: false });
    } catch {
      if (!isCurrent(scope, request)) return;
      set({ threads: [], threadId: null, messages: [], hydratedFor: scope.key, loading: false, error: "Facility conversation history is unavailable." });
    }
  },
  async restoreThread(nextThreadId) {
    const scope = syncScope();
    if (!scope || get().busy || get().hydratedFor !== scope.key ||
      !get().threads.some(row => row.id === nextThreadId)) return;
    const request = ++epoch;
    set({ threadId: null, messages: [], loading: true, error: null });
    try {
      const result = await oyiService.getThreadMessages(nextThreadId);
      if (!isCurrent(scope, request)) return;
      if (result.ok === false || !matchesThread(result.thread, scope, nextThreadId) || !Array.isArray(result.messages)) {
        throw new Error("Conversation unavailable");
      }
      set({ threadId: nextThreadId, messages: result.messages.filter(row => row.thread_id === nextThreadId).map(messageFromThread), loading: false });
    } catch {
      if (isCurrent(scope, request)) set({ loading: false, error: "That conversation is no longer available." });
    }
  },
  async sendMessage(args) {
    const scope = syncScope();
    const message = String(args.message || "").trim();
    if (!scope || !requestAgrees(args, scope) || !message || get().busy || get().loading || get().hydratedFor !== scope.key) return null;
    if ([args.operationalObject?.estate_id, args.activeIntelligenceContext?.scope.estate_id].some(estate => estate && estate !== scope.estateId)) {
      set({ error: "This selection belongs to another estate. Open the record again before sending." });
      return null;
    }
    const requestedThread = get().threadId;
    const candidate = args.decisionBinding;
    const binding = candidate && args.route
      ? bindFacilityDecision(get().messages, requestedThread, args.route, candidate.decision)
      : null;
    if (candidate && (message !== candidate.decision || !binding || candidate.workflow_id !== binding.workflow_id || candidate.action_id !== binding.action_id)) {
      set({ error: "The pending action changed. Review the current proposal before sending." });
      return null;
    }
    const request = ++epoch;
    const pendingId = id();
    set((state) => ({ busy: true, error: null, messages: [
      ...state.messages, { id: id(), role: "user", content: message },
      { id: pendingId, role: "assistant", content: facilityProcessingLabel(args.module), pending: true },
    ] }));
    try {
      const response = await oyiService.chat({
        message,
        estate_id: scope.estateId,
        home_id: scope.homeId,
        module: args.module || null,
        role: scope.context.role || null,
        thread_id: requestedThread,
        decisionBinding: binding,
        context: scope.context,
        page: args.page,
        route: args.route,
        filters: args.filters,
        operational_object: args.operationalObject || null,
        runtime_context: {
          focus_hint: args.focusHint || null,
          page: args.page || null,
          module: args.module || null,
          estate_name: scope.context.estate?.name || null,
          home_id: scope.homeId,
          filters: args.filters || {},
          active_context: args.activeIntelligenceContext || null,
        },
      });
      if (!isCurrent(scope, request)) return null;
      if (response.ok === false) throw new Error("Oyi conversation was unsuccessful");
      if (requestedThread && response.thread_id && response.thread_id !== requestedThread) {
        throw new Error("Conversation changed while sending");
      }
      const threadId = response.thread_id || requestedThread;
      set((state) => ({
        busy: false,
        threadId,
        threads: threadId
          ? [{ id: threadId, title: message.slice(0, 96), updated_at: new Date().toISOString(), module: args.module }, ...state.threads.filter((thread) => thread.id !== threadId)].slice(0, 24)
          : state.threads,
        messages: state.messages.map((item) =>
          item.id === pendingId
            ? {
                ...item,
                pending: false,
                content: response.reply || response.message || "Operational review completed.",
                cards: Array.isArray(response.cards) ? response.cards : [],
                sources: Array.isArray(response.sources) ? response.sources : [],
                suggested_actions: Array.isArray(response.suggested_actions) ? response.suggested_actions : [],
                intent: response.intent,
                understood: response.understood,
                execution: response.execution,
                display_mode: response.display_mode || "conversation",
                confirmations: Array.isArray(response.confirmations) ? response.confirmations : [],
                approvalRequired: Boolean(response.approvalRequired),
                requiresConfirmation: Boolean(response.requiresConfirmation),
                confirmationContext: threadId && args.route ? { threadId, route: args.route } : undefined,
              }
            : item
        ),
      }));
      return response;
    } catch {
      if (!isCurrent(scope, request)) return null;
      const failure = "Oyi couldn’t verify the reply. Check the conversation before retrying.";
      set((state) => ({
        busy: false,
        error: failure,
        messages: state.messages.map((item) =>
          item.id === pendingId
            ? { ...item, pending: false, content: failure }
            : item
        ),
      }));
      return null;
    }
  },
  resetConversation() {
    const scope = syncScope();
    if (!scope || get().busy) return;
    epoch++;
    set({ threadId: null, messages: [], busy: false, loading: false, error: null });
  },
  clearError() { set({ error: null }); },
}));

// Server history is canonical. Never render a transcript restored from another
// session's browser storage; fence every in-flight read and reply at its scope.
useSessionStore.subscribe(syncScope);
useContextStore.subscribe(syncScope);
