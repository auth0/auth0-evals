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

/**
 * Paths that differ between `before` and `after`, sorted. A path is a top-level key, or
 * `key.subKey` when both sides hold a plain object under that key, so a change inside a settings
 * group such as `flags` is named without flagging every other entry in the group. Values are not
 * reported.
 */
export function changedPaths(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const paths: string[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    // A missing side counts as an empty object when the other side is one, so a group that only
    // one side has is named entry by entry, like a group both sides have.
    const a = before[key] === undefined && isObject(after[key]) ? {} : before[key];
    const b = after[key] === undefined && isObject(before[key]) ? {} : after[key];
    if (sameValue(a, b)) continue;
    if (isObject(a) && isObject(b)) {
      for (const sub of changedKeys(a, b)) paths.push(`${key}.${sub}`);
    } else {
      paths.push(key);
    }
  }
  return paths.sort();
}

/**
 * The PATCH body that puts `saved` back where `current` differs from it. A changed entry inside an
 * object is sent on its own (`{ flags: { x } }`), never the whole object, because the API refuses
 * writes of entries it reports but does not accept. Paths in `skip` are left alone. A key or entry
 * that `saved` does not have is left out too, since a PATCH cannot remove it.
 */
export function restorePatch(
  saved: Record<string, unknown>,
  current: Record<string, unknown>,
  skip: readonly string[] = [],
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const path of changedPaths(saved, current)) {
    if (skip.includes(path)) continue;
    const dot = path.indexOf('.');
    const key = dot === -1 ? path : path.slice(0, dot);
    if (saved[key] === undefined) continue;
    if (dot === -1) {
      patch[key] = saved[key];
      continue;
    }
    const sub = path.slice(dot + 1);
    const group = saved[key] as Record<string, unknown>;
    if (group[sub] !== undefined)
      patch[key] = { ...(patch[key] as Record<string, unknown> | undefined), [sub]: group[sub] };
  }
  return patch;
}

/** The value at a `changedPaths` path (`key` or `key.subKey`), or undefined when it is not there. */
function valueAt(obj: Record<string, unknown>, path: string): unknown {
  const dot = path.indexOf('.');
  if (dot === -1) return obj[path];
  const group = obj[path.slice(0, dot)];
  return group && typeof group === 'object' ? (group as Record<string, unknown>)[path.slice(dot + 1)] : undefined;
}

/**
 * Paths that `after` has and `before` does not (see `changedPaths`). Use it for what a write added,
 * as opposed to what it changed: an added entry cannot be taken back by a PATCH, while a changed
 * one can be put back.
 */
export function addedPaths(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  return changedPaths(before, after).filter((p) => valueAt(before, p) === undefined && valueAt(after, p) !== undefined);
}
