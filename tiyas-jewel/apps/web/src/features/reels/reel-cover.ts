import { instagramReelUrlSchema } from "@tiyas/shared";

const headLimit = 256 * 1024;
const durationProperties = ["og:video:duration", "video:duration"];
type ReelMetadata = { poster?: string; duration?: number };

function metadataFromHead(head: string): ReelMetadata | null {
  const images = new Map<string, string>();
  let duration: number | undefined;
  for (const [tag] of head.matchAll(/<meta\s+(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const attributes = new Map<string, string>();
    for (const [, name, quoted, singleQuoted] of tag.matchAll(
      /([^\s=<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
    )) {
      const value = quoted ?? singleQuoted;
      if (name && value !== undefined)
        attributes.set(name.toLowerCase(), value);
    }
    const property = (
      attributes.get("property") ?? attributes.get("name")
    )?.toLowerCase();
    const value = attributes.get("content");
    if (!property || !value) continue;
    if (durationProperties.includes(property)) {
      const seconds = Number(value);
      if (Number.isInteger(seconds) && seconds > 0 && seconds < 3600)
        duration ??= seconds;
      continue;
    }
    if (!property.includes(":image") || images.has(property)) continue;
    const src = value.replace(/&(?:amp|#38|#x26);/gi, "&");
    if (!URL.canParse(src)) continue;
    const url = new URL(src);
    if (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      /(?:^|\.)cdninstagram\.com$|(?:^|\.)fbcdn\.net$/.test(url.hostname)
    ) {
      images.set(property, url.href);
    }
  }
  const poster =
    images.get("og:image") ??
    images.get("og:image:secure_url") ??
    images.get("twitter:image");
  return poster || duration ? { poster, duration } : null;
}

export async function fetchReelMetadata(
  reelUrl: string,
): Promise<ReelMetadata | null> {
  const link = instagramReelUrlSchema.safeParse(reelUrl);
  if (!link.success) return null;
  try {
    const response = await fetch(link.data, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3500),
      headers: { accept: "text/html" },
    });
    if (
      !response.ok ||
      !response.headers.get("content-type")?.includes("text/html")
    ) {
      await response.body?.cancel();
      return null;
    }
    if (!response.body) return null;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    let bytes = 0;
    try {
      while (bytes < headLimit) {
        const { value, done } = await reader.read();
        if (done) break;
        html += decoder.decode(value.subarray(0, headLimit - bytes), {
          stream: true,
        });
        bytes += value.byteLength;
        const end = html.search(/<\/head\s*>/i);
        if (end >= 0) return metadataFromHead(html.slice(0, end));
      }
      return metadataFromHead(html + decoder.decode());
    } finally {
      await reader.cancel();
    }
  } catch {
    return null;
  }
}
