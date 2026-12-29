import { describe, expect, it } from 'vitest';
import { addDevice, addTypedTables, newOrdering, orderingSchema, readTableNames, removeStation, renameTable, replaceLink, saveStation, setMode, stationFor, turnOn, updateDevice } from './settings';
import { display, kitchenOf, mintIds, NOW } from './test-fixtures';

const names = (typed: string) => readTableNames(typed);

describe('tables', () => {
  it('reads one name or a range', () => {
    expect(names('  Terrace 2 ')).toEqual(['Terrace 2']);
    expect(names('Tables 13 to 15')).toEqual(['Table 13', 'Table 14', 'Table 15']);
    expect(names('Terrace 1-2')).toEqual(['Terrace 1', 'Terrace 2']);
    expect(names('4 to 5')).toEqual(['Table 4', 'Table 5']);
    expect(() => names('Tables 9 to 2')).toThrow(/smaller number first/);
    expect(() => names('Tables 1 to 5000')).toThrow(/up to 100/);
    expect(() => names(' ')).toThrow(/a name/);
    expect(() => names('x'.repeat(41))).toThrow(/40 characters/);
  });

  it('makes the tables once, however often the button is pressed', () => {
    const mint = mintIds();
    const first = turnOn(newOrdering(mint), 3, mint);
    expect(first).toMatchObject({ mode: 'on', stations: [{ name: 'Kitchen' }] });
    expect(orderingSchema.parse(first)).toEqual(first);
    expect(turnOn(first, 3, mint)).toEqual(first);
    expect(turnOn(first, 4, mint).tables.map((table) => table.name)).toEqual(['Table 1', 'Table 2', 'Table 3', 'Table 4']);
  });

  it('refuses a name that is taken and a 101st table', () => {
    const mint = mintIds();
    const full = turnOn(newOrdering(mint), 100, mint);
    expect(() => addTypedTables(full, 'table 4', mint)).toThrow(/already have/);
    expect(() => addTypedTables(full, 'Terrace', mint)).toThrow(/up to 100/);
    expect(() => renameTable(full, full.tables[0].id, 'Reception')).toThrow(/already have/);
    expect(renameTable(full, full.tables[0].id, 'table 1').tables[0].name).toBe('table 1');
  });

  it('gives one place a new link and leaves the rest', () => {
    const mint = mintIds();
    const before = turnOn(newOrdering(mint), 2, mint);
    const after = replaceLink(before, before.tables[0].id, mint);
    expect(after.tables[0].link).not.toBe(before.tables[0].link);
    expect(after.tables[1]).toBe(before.tables[1]);
    expect(replaceLink(before, before.reception.id, mint).reception.link).not.toBe(before.reception.link);
  });
});

describe('stations and displays', () => {
  it('moves a category to the station that claims it, and back to the first when that goes', () => {
    const mint = mintIds();
    const moved = saveStation(kitchenOf(), { id: 'grill', name: 'Grill', categoryIds: ['tandoor', 'drinks'] }, mint);
    expect(stationFor(moved, 'drinks').name).toBe('Grill');
    expect(moved.stations[2].categoryIds).toEqual([]);
    expect(stationFor(removeStation(moved, 'grill'), 'drinks').name).toBe('Kitchen');
    expect(saveStation(moved, { id: 'kitchen', name: 'Main', categoryIds: ['drinks'] }, mint).stations[0]).toEqual({ id: 'kitchen', name: 'Main', categoryIds: [] });
  });

  it('keeps the first station, and a display never ends up with nothing to show', () => {
    const settings = kitchenOf({ devices: [display('pass', ['grill']), display('both', ['grill', 'drinks'])] });
    expect(() => removeStation(settings, 'kitchen')).toThrow(/rename/);
    expect(removeStation(settings, 'grill').devices.map((device) => device.stationIds)).toEqual([null, ['drinks']]);
    expect(() => updateDevice(settings, 'pass', { name: 'Pass', stationIds: ['made-up'] })).toThrow(/at least one station/);
  });

  it('refuses a 13th device, and a kiosk shows no stations', () => {
    const full = kitchenOf({ devices: Array.from({ length: 12 }, (_, index) => display(`d${index}`)) });
    const made = { id: 'new', tokenHash: 'b'.repeat(64), createdAt: NOW.toISOString() };
    expect(() => addDevice(full, { kind: 'kiosk', name: 'Kiosk', stationIds: null }, made)).toThrow(/up to 12/);
    expect(addDevice(kitchenOf(), { kind: 'kiosk', name: 'Kiosk', stationIds: ['grill'] }, made).devices[0].stationIds).toBeNull();
  });
});

describe('switching ordering', () => {
  it('lets staff pause and resume, never switch it on from off or off', () => {
    expect(setMode(kitchenOf({ mode: 'on' }), 'paused', false)?.mode).toBe('paused');
    expect(setMode(kitchenOf({ mode: 'paused' }), 'on', false)?.mode).toBe('on');
    expect(setMode(kitchenOf({ mode: 'off' }), 'on', false)).toBeNull();
    expect(setMode(kitchenOf({ mode: 'on' }), 'off', false)).toBeNull();
    expect(setMode(kitchenOf({ mode: 'on' }), 'off', true)?.mode).toBe('off');
  });
});
