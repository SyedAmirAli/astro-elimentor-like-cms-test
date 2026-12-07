/** theme.json -> CSS variables. Characters that could end the declaration are removed. */
import type { Theme } from './types.ts';

const clean = (value: string) => value.replace(/[<>{};\\]/g, '');
const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function themeCss(theme: Theme): string {
  const vars = [
    ...Object.entries(theme.colors).map(([name, value]) => [`color-${kebab(name)}`, value]),
    ['font-heading', theme.fonts.heading],
    ['font-body', theme.fonts.body],
    ['radius', theme.radius],
    ['container', theme.containerWidth],
  ];
  return `:root{${vars.map(([name, value]) => `--theme-${name}:${clean(value!)}`).join(';')}}`;
}
