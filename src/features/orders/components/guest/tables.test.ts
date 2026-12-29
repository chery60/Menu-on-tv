import { expect, test } from 'vitest';
import { groupTables } from './tables';

test('numbered tables share a heading and show as numbers; a named table keeps its name', () => {
  const tables = ['Table 1', 'Table 12', 'Terrace 1', 'Window seat', 'टेबल 3', '7'].map((name) => ({ id: name, name }));
  expect(groupTables(tables).map(({ label, tables: members }) => [label, members.map((table) => table.short)])).toEqual([
    ['Table', ['1', '12']],
    ['Terrace', ['1']],
    ['', ['Window seat', '7']],
    ['टेबल', ['3']],
  ]);
});
