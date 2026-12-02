import { describe, expect, it } from 'vitest';
import { ambiguousVariants, canonicalVariantKey, matchDeclaredVariant } from './variants';
import { partialConfigSchema } from './org-config.schema';

describe('variant names', () => {
  it('ignores case, spaces, dots, dashes and underscores', () => {
    expect(canonicalVariantKey(' Brand_A ')).toBe('brand-a');
    expect(canonicalVariantKey('brand-a')).toBe(canonicalVariantKey('BRAND A'));
    expect(canonicalVariantKey('brand.a')).toBe('brand-a');
    expect(canonicalVariantKey('branda')).not.toBe('brand-a');
  });

  it('answers with the spelling the project declares', () => {
    expect(matchDeclaredVariant(['brand-a', 'brand-b'], 'Brand_B')).toBe('brand-b');
    expect(matchDeclaredVariant(['brand-a'], 'brand-c')).toBeNull();
  });

  it('refuses a config whose variants the key cannot tell apart', () => {
    expect(ambiguousVariants(['brand-a', 'Brand_A', 'b'])).toEqual([['brand-a', 'Brand_A']]);
    const parse = (variants: string[]) => partialConfigSchema.safeParse({ projects: { app: { variants } } }).success;
    expect(parse(['brand-a', 'brand-b'])).toBe(true);
    expect(parse(['brand-a', 'Brand_A'])).toBe(false);
  });
});
