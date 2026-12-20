type Starter = { key: "maintenance" | "access" | "community"; domain: "maintenance" | "security-access" | "community"; permission: string; prompt: string; modules: readonly string[] };

// Navigation history can rank prompts, never supply prompt text or authorize a
// capability. These are invitations to ask, not claims about live conditions.
const STARTERS: readonly Starter[] = [
  { key: "maintenance", domain: "maintenance", permission: "support.read", prompt: "Show current maintenance requests", modules: ["maintenance"] },
  { key: "access", domain: "security-access", permission: "visitors.manage", prompt: "Show visitor passes", modules: ["security-access", "security", "traffic", "visitors"] },
  { key: "community", domain: "community", permission: "community.read", prompt: "Show the latest community posts", modules: ["community"] },
];

export function facilityHomeStarters(
  permissions: readonly string[],
  scopedThreads: readonly { module?: string | null }[],
) {
  const weight = (starter: Starter) => scopedThreads.slice(0, 24).reduce(
    (total, thread) => total + (thread.module && starter.modules.includes(thread.module) ? 1 : 0), 0,
  );
  return STARTERS.filter(item => permissions.includes(item.permission))
    .map(item => ({ item, weight: weight(item) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map(({ item }) => item);
}
