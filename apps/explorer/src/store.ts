// What this browser keeps for its reader: recent searches, saved views, private notes. It stays here: never in a
// link, never sent anywhere. Storage may be switched off (a private window, a strict setting) or full; then every
// call quietly does nothing and the atlas works as before, forgetting at the end of the visit.

/** Every key the atlas keeps, so that all of it can be shown, exported and cleared together. */
export const KEYS = ['mt-searches', 'mt-places', 'mt-views', 'mt-notes', 'mt-born', 'mt-view'] as const;
export type Key = (typeof KEYS)[number];

/** Kept for this visit only when the browser will not keep anything. */
const fallback = new Map<string, string>();

function raw(): Storage | null {
  try {
    const s = window.localStorage, probe = 'mt-probe';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}
let storage: Storage | null | undefined;
const box = () => (storage === undefined ? (storage = raw()) : storage);

/** Whether what is saved will still be here next time. */
export const lasting = () => box() !== null;

/** A kept value, if it is still the shape it should be; anything else (an old record, a damaged one) is passed over. */
export function load<T>(key: Key, valid: (v: unknown) => v is T, otherwise: T): T {
  let text: string | null = null;
  try { text = box()?.getItem(key) ?? fallback.get(key) ?? null; } catch { text = fallback.get(key) ?? null; }
  if (text === null) return otherwise;
  try {
    const v: unknown = JSON.parse(text);
    return valid(v) ? v : otherwise;
  } catch {
    return otherwise;
  }
}

/** Keep a value; false if the browser would not (it is then kept for this visit only). */
export function save(key: Key, value: unknown): boolean {
  const text = JSON.stringify(value);
  fallback.set(key, text);
  try {
    const s = box();
    if (!s) return false;
    s.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

/** A value kept as plain text (the last view and the year of birth are kept so). */
export function text(key: Key): string | null {
  try { return box()?.getItem(key) ?? fallback.get(key) ?? null; } catch { return fallback.get(key) ?? null; }
}

export function forget(key: Key) {
  fallback.delete(key);
  try { box()?.removeItem(key); } catch { /* nothing kept */ }
}

/** Everything kept, as one file the reader can take away. */
export function everything(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of KEYS) {
    let text: string | null = null;
    try { text = box()?.getItem(k) ?? fallback.get(k) ?? null; } catch { text = fallback.get(k) ?? null; }
    if (text === null) continue;
    try { out[k] = JSON.parse(text); } catch { out[k] = text; }
  }
  return out;
}

export const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');
