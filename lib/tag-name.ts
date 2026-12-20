/**
 * The hashtag in a `/tag/[name]` URL: decoded, lowercased, leading `#` dropped.
 * `null` when it is not a tag name the site serves (2 to 32 of a-z, 0-9, _).
 */
export function parseTagParam(name: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(name);
  } catch {
    return null;
  }
  const normalized = decoded.toLowerCase().replace(/^#/, "").trim();
  return normalized.length >= 2 && normalized.length <= 32 && /^[a-z0-9_]+$/.test(normalized) ? normalized : null;
}
