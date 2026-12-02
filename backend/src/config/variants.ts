/**
 * Variant names arrive from people and pipelines spelled many ways: "BrandA",
 * "branda", "brand_a", "Brand A" from a folder name. Matching them exactly
 * meant a build fetched from a folder named one way never matched the run
 * that named it another (the reference farm's Lesson 63: builds mapped to
 * variants by folder casing). Everything compares on this key and stores
 * the spelling the project declares.
 */
export function canonicalVariantKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s._-]+/g, '-');
}

/** The declared spelling that `raw` means, or null when it names none of them. */
export function matchDeclaredVariant(declared: readonly string[], raw: string): string | null {
  const key = canonicalVariantKey(raw);
  return declared.find((d) => canonicalVariantKey(d) === key) ?? null;
}

/** Declared variants that the canonical key cannot tell apart (a config error). */
export function ambiguousVariants(declared: readonly string[]): string[][] {
  const byKey = new Map<string, string[]>();
  for (const d of declared) byKey.set(canonicalVariantKey(d), [...(byKey.get(canonicalVariantKey(d)) ?? []), d]);
  return [...byKey.values()].filter((names) => new Set(names).size > 1);
}
