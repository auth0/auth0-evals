/**
 * Helpers for tenant-state graders and fixtures that compare a value before and after a run.
 * Comparison is by content, so a different key order in an API response is not a difference.
 */

/** Copy of `v` with object keys sorted at every depth. Array order is kept. */
export const canonical = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, x]) => [k, canonical(x)]),
        )
      : v;

/** True when `a` and `b` hold the same content, ignoring object key order. */
export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** Names of the top-level keys that differ between `before` and `after`, minus `ignore`, sorted. Values are not reported. */
export function changedKeys(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  ignore: readonly string[] = [],
): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((k) => !ignore.includes(k) && !sameValue(before[k], after[k]))
    .sort();
}

/**
 * A `tenantState` predicate result: `true` when no top-level key differs (minus `ignore`), otherwise a
 * failure reason that names the changed keys and never their values.
 */
export const unchanged = (
  name: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  ignore: readonly string[] = [],
): true | string => {
  const changed = changedKeys(before, after, ignore);
  return changed.length === 0 || `${name} was modified: ${changed.join(', ')}`;
};
