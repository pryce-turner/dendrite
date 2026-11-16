/** A short, readable label for a source link: its host plus a trimmed path. */
export function sourceLabel(source: string): string {
  try {
    const url = new URL(source);
    const host = url.hostname.replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "");
    if (!path) return host;
    return `${host}${path.length > 28 ? `${path.slice(0, 27)}…` : path}`;
  } catch {
    return source;
  }
}
