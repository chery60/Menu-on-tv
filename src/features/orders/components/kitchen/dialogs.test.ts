// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, expect, it } from 'vitest';
import type { BoardLine, BoardTicket } from '../../contract';
import { ProblemDialog } from './dialogs';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
});

const line = (id: string, itemId: string, name: string): BoardLine => ({ id, itemId, name, nameHi: '', size: '', diet: 'veg', quantity: 1, note: '', state: 'waiting', startedAt: null });

it('asks once about a dish a combo split in two: running out takes all of it off', async () => {
  const ticket = { id: 'o:s', orderId: 'o', number: 13, service: 'dine-in', table: 'Table 4', lines: [line('a', 'chai', 'Masala chai'), line('b', 'chai', 'Masala chai'), line('c', 'samosa', 'Samosa')] } as unknown as BoardTicket;
  const box = document.body.appendChild(document.createElement('div'));
  await act(async () => createRoot(box).render(createElement(ProblemDialog, { ticket, onAct: () => true, onClose: () => undefined })));
  const asked = [...box.querySelectorAll('button')].map((button) => button.textContent).filter((text) => text?.startsWith('We’re out'));
  expect(asked).toEqual(['We’re out of Masala chai', 'We’re out of Samosa']);
});
