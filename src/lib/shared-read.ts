const MAX_KEPT = 1000;
const kept = new Map<string, { readonly at: number; readonly value: Promise<unknown> }>();

/**
 * One read for everyone who asks for the same thing within `ms` of each other, on this server. For pages that keep
 * checking whether something changed; never for the answer to something a person just did.
 */
export function sharedRead<T>(key: string, ms: number, read: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const recent = kept.get(key);
  if (recent && Math.abs(now - recent.at) < ms) return recent.value as Promise<T>;
  if (kept.size >= MAX_KEPT) kept.clear();
  const value = read();
  kept.set(key, { at: now, value });
  // A failure isn't kept: the next one to ask tries again.
  value.catch(() => kept.delete(key));
  return value;
}
