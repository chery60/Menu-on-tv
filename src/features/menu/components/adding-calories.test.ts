import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { sampleMenu } from '../sample';
import { MenuEditor } from './menu-editor';

vi.mock('@/app/studio/menu/actions', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

let next = 0;
const menu = sampleMenu(new Date('2026-11-15T04:00:00.000Z'), () => `id-${(next += 1)}`);
const editor = (fssai: boolean, addingCalories: boolean): string =>
  renderToStaticMarkup(
    createElement(MenuEditor, {
      initialMenu: menu,
      clock: { today: '2026-11-15', weekday: 0, minute: 600 },
      profile: { name: 'Chai Point', tagline: '', fssai },
      previewScreen: { name: 'Counter', layout: 'split', theme: 'paper', language: 'en' },
      canReadPhotos: false,
      addingCalories,
    }),
  );

it('"Add calories first" shows which dishes need them, and the way back to the switch', () => {
  expect(editor(false, false)).not.toContain('No calories');
  expect(editor(false, true)).toContain('No calories');
  expect(editor(false, true)).toContain('Turn calories on in Restaurant');
  expect(editor(true, true)).not.toContain('Turn calories on in Restaurant');
});
