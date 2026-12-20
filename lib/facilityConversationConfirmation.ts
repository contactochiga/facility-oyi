import type { FacilityChatMessage } from "@/store/useFacilityConversationStore";

export type FacilityDecision = "confirm" | "cancel";

/** The backend owns workflow state. Never infer a usable decision from a badge or a restored transcript. */
export function activeFacilityConfirmation(
  messages: readonly FacilityChatMessage[],
  threadId: string | null,
  route: string,
): string | null {
  const message = messages[messages.length - 1];
  const execution = message?.execution;
  if (!threadId || !message || message.role !== "assistant" || message.pending ||
    message.confirmationContext?.threadId !== threadId || message.confirmationContext.route !== route ||
    execution?.status !== "pending_confirmation" || !message.requiresConfirmation ||
    typeof execution.workflow_id !== "string" || !execution.workflow_id ||
    typeof execution.action_id !== "string" || !execution.action_id) return null;

  const matches = (item: Record<string, unknown>) =>
    item.workflow_id === execution.workflow_id && item.action_id === execution.action_id;
  const confirmation = message.confirmations?.some(item => item && matches(item));
  const actions = message.suggested_actions || [];
  return confirmation && actions.some(item => item?.action_type === "approval" && matches(item)) &&
    actions.some(item => item?.action_type === "cancel" && matches(item)) ? message.id : null;
}

export function isFacilityDecisionAction(action: Record<string, unknown>) {
  return action.type === "confirm_reply" ||
    action.action_type === "approval" || action.action_type === "cancel" ||
    (typeof (action.prompt ?? action.label) === "string" &&
      /^(?:confirm|cancel|approve|reject)[.!]?$/i.test(String(action.prompt ?? action.label).trim()));
}
