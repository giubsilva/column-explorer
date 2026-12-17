// Saved settings in localStorage. The keys are listed in docs/architecture.md.

/** A saved value, or `fallback` when it is missing or damaged. The value is trusted to be a `T`. */
export function stored<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
