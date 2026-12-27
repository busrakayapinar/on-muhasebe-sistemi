import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../app/globals.css', import.meta.url)), 'utf8');
const [light = '', dark = ''] = [...css.matchAll(/:root \{([^}]*)\}/g)].map(([, body]) => body);
const read = (body: string) =>
  Object.fromEntries(
    [...body.matchAll(/--([\w-]+): (#[\da-f]{6});/g)].map(([, name, value]) => [name, value]),
  ) as Record<string, string>;

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const TEXT: [front: string, back: string][] = [
  ['foreground', 'background'],
  ['card-foreground', 'card'],
  ['card-foreground', 'accent'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'card'],
  ['muted-foreground', 'muted'],
  ['primary-foreground', 'primary'],
  ['secondary-foreground', 'secondary'],
  ['accent-foreground', 'accent'],
  ['primary', 'card'],
  ['primary', 'background'],
  ['primary', 'muted'],
  ...['income', 'expense', 'warning'].flatMap((name): [string, string][] => [
    [name, 'card'],
    [name, 'background'],
    [name, `${name}-soft`],
  ]),
  ['destructive', 'card'],
  ['destructive', 'expense-soft'],
];
/** WCAG 1.4.11: form kenarı, odak halkası ve grafik işaretleri. */
const GRAPHICS = ['input', 'ring', 'chart-income', 'chart-expense'] as const;

describe.each([
  ['açık', read(light)],
  ['koyu', read(dark)],
])('%s tema WCAG AA', (_, colors) => {
  it.each(TEXT)('%s / %s metni en az 4,5', (front, back) => {
    expect(contrast(colors[front] ?? '', colors[back] ?? '')).toBeGreaterThanOrEqual(4.5);
  });
  it.each(GRAPHICS)('%s kart üzerinde en az 3', (name) => {
    expect(contrast(colors[name] ?? '', colors.card ?? '')).toBeGreaterThanOrEqual(3);
  });
});
