// Small view preferences kept in localStorage (never project data).

export function loadPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem('rs:ui:' + key);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}

export function savePref(key: string, value: unknown): void {
  try {
    localStorage.setItem('rs:ui:' + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the preference just does not stick */
  }
}
