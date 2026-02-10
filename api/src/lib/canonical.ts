/**
 * Canonical JSON: stable key order and no extra whitespace for verification.
 */
export function canonicalString(obj: unknown): string {
  return JSON.stringify(canonicalize(obj));
}

function canonicalize(obj: unknown): unknown {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(canonicalize);
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj as Record<string, unknown>).sort()) {
    sorted[key] = canonicalize((obj as Record<string, unknown>)[key]);
  }
  return sorted;
}
