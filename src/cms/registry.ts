/** block type -> component + definition. A new folder in src/blocks is picked up automatically. */
import type { Cms } from './attrs.ts';
import type { BlockDef } from './types.ts';
import { formatIssues, validateBlockDef } from './validate.ts';

export interface BlockProps {
  cms: Cms;
  variant: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Component = (props: BlockProps) => any;

const components = import.meta.glob<Component>('/src/blocks/*/Block.astro', { eager: true, import: 'default' });
const definitions = import.meta.glob<BlockDef>('/src/blocks/*/block.json', { eager: true, import: 'default' });

export const blocks: Record<string, { def: BlockDef; Component: Component }> = {};

for (const [file, def] of Object.entries(definitions)) {
  const folder = file.split('/').at(-2)!;
  const issues = validateBlockDef(file.slice(1), folder, def);
  if (issues.length) throw new Error(`Invalid block:\n${formatIssues(issues)}`);
  const Component = components[`/src/blocks/${folder}/Block.astro`];
  if (!Component) throw new Error(`src/blocks/${folder}: Block.astro is missing`);
  blocks[folder] = { def, Component };
}
