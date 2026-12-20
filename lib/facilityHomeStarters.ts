type Starter = { key: string; permission: string; prompt: string; modules: readonly string[] };

// Navigation history can rank prompts, never supply prompt text or authorize a
// capability. These are invitations to ask, not claims about live conditions.
const STARTERS: readonly Starter[] = [
  { key: "maintenance", permission: "support.read", prompt: "Show current maintenance requests", modules: ["maintenance"] },
  { key: "access", permission: "visitors.manage", prompt: "Show visitor passes", modules: ["security-access", "security", "traffic", "visitors"] },
  { key: "utilities", permission: "services.read", prompt: "Show active utility accounts", modules: ["services", "utilities", "water"] },
  { key: "community", permission: "community.read", prompt: "Show the latest community posts", modules: ["community"] },
  { key: "security", permission: "cameras.view", prompt: "Show current security incidents", modules: ["cameras", "alerts", "digital-twin"] },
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
