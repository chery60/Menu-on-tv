// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { sampleMenu } from '@/features/menu/sample';
import { LookPicker } from './look-picker';

vi.mock('@/features/screen/components/screen-stage', () => ({ ScreenStage: () => null }));

afterEach(cleanup);

it('keeps the look an owner picked when the form is reset after a save, so saving twice never undoes it', () => {
  const menu = sampleMenu(new Date('2027-01-01T06:00:00Z'), () => crypto.randomUUID());
  const playing = { menu, clock: { today: '2027-01-01', weekday: 5, minute: 690 }, profile: { name: 'Café', tagline: '' } };
  const { container } = render(createElement('form', null, createElement(LookPicker, { playing, layout: 'board', theme: 'night' })));
  const form = container.querySelector('form')!;
  const kept = () => Object.fromEntries(new FormData(form));

  fireEvent.click(form.querySelector('input[value=split]')!);
  fireEvent.click(form.querySelector('input[value=paper]')!);
  form.reset();

  expect(kept()).toEqual({ layout: 'split', theme: 'paper' });
});
