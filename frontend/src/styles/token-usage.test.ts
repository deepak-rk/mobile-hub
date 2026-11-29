import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The token gate (docs/ui/guidelines.md: components consume tokens only).
 *
 * 1. No raw hex colour in a component stylesheet: colours come from tokens.css.
 * 2. Every `var(--name)` a stylesheet reads is defined somewhere real: in the
 *    token files, or in that same stylesheet (a local custom property). An
 *    undefined name is the quiet failure this catches — with a fallback it
 *    always paints the fallback hex; without one the declaration is dropped.
 *    Both happened (2026-11-29): `--color-success` and friends were invented
 *    names, and `--radius-md` / `--surface-raised` never existed.
 */
const src = resolve(__dirname, '..');

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

const defined = (css: string) => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
const tokenFiles = ['tokens.css', 'design-kit-tokens.css'].map((f) => readFileSync(resolve(__dirname, f), 'utf8'));
const globalTokens = new Set(tokenFiles.flatMap((css) => [...defined(css)]));
const modules = cssFiles(src).filter((f) => f.endsWith('.module.css'));
/** Set inline from a component's style prop, so no stylesheet defines them. */
const SET_INLINE = new Set(['--status-color']);

describe('component stylesheets use real tokens only', () => {
  it('finds the stylesheets', () => {
    expect(modules.length).toBeGreaterThan(20);
  });

  for (const file of modules) {
    const name = relative(src, file).replace(/\\/g, '/');
    it(name, () => {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], 'raw hex colour').toEqual([]);
      const local = defined(css);
      const unknown = [...css.matchAll(/var\(\s*(--[\w-]+)/g)]
        .map((m) => m[1])
        .filter((v) => !globalTokens.has(v) && !local.has(v) && !SET_INLINE.has(v) && !v.startsWith('--rdk-'));
      expect([...new Set(unknown)], 'undefined custom property').toEqual([]);
    });
  }
});
