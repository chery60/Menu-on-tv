import { describe, expect, it } from 'vitest';
import { may, PERMISSIONS, refusalOf, type Permission } from './permissions';
import { EVERY_ROLE, LETTERS, PRD_TABLE } from './prd-table';

describe('who may do what (MT-118)', () => {
  it('is the PRD’s table, for each of the five', () => {
    const inCode = Object.fromEntries(Object.keys(PERMISSIONS).map((name) => [name, EVERY_ROLE.filter((role) => may(role, name as Permission)).map((role) => LETTERS[role]).join(' ')]));
    expect(inCode).toEqual(PRD_TABLE);
  });

  it('refuses what has no line, also to an owner', () => {
    for (const name of ['sales.delete', '', 'constructor']) expect(may('owner', name as Permission)).toBe(false);
  });

  it('says who to ask', () => {
    expect(refusalOf('restaurant.change')).toBe('Only an owner can do that. Ask the restaurant’s owner.');
    expect(refusalOf('bills.give-back')).toBe('You can’t do that with your job. Ask an owner or a manager.');
  });
});
