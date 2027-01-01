const HOME = '/studio';

/** Where to go after signing in: only a path inside the owner app, so a crafted link can't send people to another site. */
export function safeNextPath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 200) return HOME;
  if (!/^\/studio(?:[/?#]|$)/.test(value) || /[\\\u0000-\u001f]/.test(value) || value.includes('//')) return HOME;
  return value;
}

/**
 * The same for a rep (MT-35). One who scanned a TV's QR goes back to choosing what that screen is, with its code: it may be
 * their own demo TV, which mustn't become the shop's. Only the code's letters and digits go along. Null: to their Demos.
 */
export function repNextPath(value: unknown): string | null {
  const code = new URL(safeNextPath(value), 'http://here').searchParams.get('code')?.replace(/[^A-Za-z0-9]/g, '').slice(0, 8);
  return code ? `/pair/connect?code=${code}` : null;
}
