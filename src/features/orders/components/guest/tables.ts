import type { GuestTable } from '../../contract';

export interface TableGroup {
  /** What the names share, like "Table"; empty for tables with a name of their own. */
  readonly label: string;
  readonly tables: readonly { readonly id: string; readonly name: string; readonly short: string }[];
}

/** "Table 1" to "Table 12" read faster as a grid of numbers under one heading; "Window seat" keeps its whole name. */
export function groupTables(tables: readonly GuestTable[]): readonly TableGroup[] {
  const groups = new Map<string, TableGroup['tables'][number][]>();
  for (const table of tables) {
    const [, label = '', short = table.name] = /^(\D*?)\s*(\d{1,4})$/.exec(table.name) ?? [];
    groups.set(label, [...(groups.get(label) ?? []), { ...table, short }]);
  }
  return [...groups].map(([label, members]) => ({ label, tables: members }));
}
