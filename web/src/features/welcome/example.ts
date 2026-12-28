import type { CodeMap } from 'shared/api';

const parts: [id: string, name: string, system: number, lines: number, uses: string[]][] = [
  ['catalog', 'Catalog', 0, 2140, ['cart']],
  ['cart', 'Cart', 0, 1180, ['orders', 'sessions']],
  ['checkout', 'Checkout', 0, 1960, ['cart', 'payments', 'sessions']],
  ['sessions', 'Sessions', 1, 1420, ['database']],
  ['orders', 'Orders', 1, 3260, ['sessions', 'payments', 'database']],
  ['payments', 'Payments', 1, 1890, ['database', 'invoices']],
  ['emails', 'Emails', 2, 760, ['database']],
  ['invoices', 'Invoices', 2, 1120, ['emails', 'database']],
  ['database', 'Database', 3, 980, []],
];

/** The picture beside the sign-in form. */
export const example: Pick<CodeMap, 'systems' | 'components' | 'links'> = {
  systems: ['Storefront', 'API', 'Worker', 'Shared data'].map((name, i) => ({
    id: `s${i}`,
    name,
    explanation: '',
  })),
  components: parts.map(([id, name, system, lines]) => ({
    id,
    name,
    systemId: `s${system}`,
    lines,
    state: 'done',
  })),
  links: parts.flatMap(([from, , , , uses]) => uses.map((to) => ({ from, to, weight: 1 }))),
};
