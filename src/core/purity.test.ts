// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// core/ must stay pure: no React, Firebase or browser APIs, and nothing from other layers.
const dir = __dirname;
const sources = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

describe('core stays pure', () => {
  it('has source files to check', () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  it.each(sources)('%s imports only from core', (file) => {
    const text = readFileSync(join(dir, file), 'utf8');
    const imports = [...text.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((m) => m[1]!);
    for (const spec of imports) expect(spec, `${file} imports ${spec}`).toMatch(/^\.\/[\w-]+$/);
  });

  it.each(sources)('%s does not touch browser globals', (file) => {
    const text = readFileSync(join(dir, file), 'utf8').replace(/\/\/.*$/gm, '');
    expect(text).not.toMatch(/\b(window|document|localStorage|sessionStorage|navigator|indexedDB|fetch)\b/);
    expect(text).not.toMatch(/\b(Date\.now|Math\.random|new Date)\b/); // time and randomness come in through Context
  });
});
