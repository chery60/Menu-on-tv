// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { createElement, type ComponentProps, type ReactNode } from 'react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { Sheet } from './sheet';

beforeAll(() => {
  // jsdom has no modals. A browser gives focus to the first button, which is Close.
  HTMLDialogElement.prototype.showModal = function open(this: HTMLDialogElement) {
    this.open = true;
    this.querySelector('button')?.focus();
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});
afterEach(cleanup);

const sheet = (content: ReactNode) => createElement(Sheet, { title: 'Pick a dish', onClose: () => {} } as ComponentProps<typeof Sheet>, content);

it('opens on its title, or on what is marked to take focus, never on Close', () => {
  render(sheet('Dishes'));
  expect(document.activeElement?.textContent).toBe('Pick a dish');
  cleanup();
  render(sheet(createElement('input', { 'data-autofocus': true })));
  expect(document.activeElement?.tagName).toBe('INPUT');
});
