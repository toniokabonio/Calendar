// One fixed colour per client, used across every view.
// Known clients get a set colour; anything new gets the next free one.
const KNOWN: Record<string, string> = {
  'stillfleet studio': '#0f9b8e',
  'the mad network': '#e8743b',
  'eerie games': '#7b5cc4',
  'twice rolled tales': '#d9a21b',
  '3d mini magazine': '#2f80d1',
  life: '#d6455d',
  inbox: '#8a8f98',
};

const SPARE = ['#3aa655', '#c2549d', '#5b7083', '#b86b2e', '#2aa1b3', '#8f9b2c'];

export function clientColor(name: string, index: number): string {
  return KNOWN[name.trim().toLowerCase()] ?? SPARE[index % SPARE.length];
}
