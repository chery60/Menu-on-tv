// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { Slip } from './receipt';

afterEach(cleanup);

it('gives a long table name a place to wrap, so the heading beside it stays whole, and never breaks a total', () => {
  const style = document.head.appendChild(document.createElement('style'));
  style.textContent = readFileSync('src/features/orders/components/billing/bill.css', 'utf8');
  const table = 'The long table by the window near the garden';
  render(createElement(Slip, { name: 'Amount to pay', rows: [{ kind: 'pair', left: 'Amount to pay', right: table, bold: true }, { kind: 'pair', left: 'Total', right: '₹1,23,456', size: 'large', bold: true }] }));
  expect(getComputedStyle(screen.getByText(table))).toMatchObject({ maxWidth: '60%', overflowWrap: 'anywhere' });
  expect(getComputedStyle(screen.getByText('₹1,23,456')).maxWidth).toBe('none');
  style.remove();
});
