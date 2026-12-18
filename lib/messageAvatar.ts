export type MessageAvatarSource = { avatar_url?: string | null; profile_image_url?: string | null };

function safeImageUrl(value?: string | null) {
  const url = typeof value === "string" ? value.trim() : "";
  if (!url || /[\\\u0000-\u001f\u007f]/.test(url)) return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  if (!/^https:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? url : null;
  } catch {
    return null;
  }
}

export function messageAvatarUrls(peer?: MessageAvatarSource | null): string[] {
  const urls = [safeImageUrl(peer?.avatar_url), safeImageUrl(peer?.profile_image_url)];
  return Array.from(new Set(urls.filter((url): url is string => Boolean(url))));
}
