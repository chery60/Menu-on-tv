'use client';

import { Plus } from 'lucide-react';
import { unstable_rethrow } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { IDLE, type ActionState } from '@/app/studio/action-state';
import { startDemoAction } from '@/app/studio/demos/actions';
import { Busy, choice, Feedback, field, hint, label, primary } from '@/components/owner/ui';
import { ImportSheet } from '@/features/menu/components/import-sheet';
import { Sheet, sheetFooter } from '@/features/menu/components/sheet';
import { emptyMenu } from '@/features/menu/edit';
import type { MenuImport } from '@/features/menu/schema';

type Start = 'photo' | 'paste' | 'sample';
const STARTS: Readonly<Record<Start, { readonly name: string; readonly line: string; readonly go: string }>> = {
  photo: { name: 'Photograph their menu', line: 'We read the dishes and prices. You check them.', go: 'Start with a photo' },
  paste: { name: 'Paste their menu', line: 'From WhatsApp, their billing software or a spreadsheet.', go: 'Next, paste the menu' },
  sample: { name: 'Start from the sample café', line: 'Chai, snacks and bakes, under their name. The quickest.', go: 'Start demo' },
};

/** True when the action worked: it then sends the browser to the demo's menu, which reaches its caller as an error. */
function isOnItsWay(error: unknown): boolean {
  try {
    unstable_rethrow(error);
    return false;
  } catch {
    return true;
  }
}

async function begin(name: string, menu: 'sample' | MenuImport | null): Promise<ActionState> {
  try {
    return await startDemoAction({ name, menu });
  } catch (error) {
    return isOnItsWay(error) ? { status: 'ok' } : { status: 'error', message: 'We got no answer. Check the internet, then try again.' };
  }
}

/** The shop's name, then where its menu comes from (MT-35). The one thing typed in front of a waiting owner is the name. */
export function NewDemo({ canReadPhotos }: { readonly canReadPhotos: boolean }) {
  const [step, setStep] = useState<'closed' | 'name' | 'paste'>('closed');
  const [name, setName] = useState('');
  const [start, setStart] = useState<Start>(canReadPhotos ? 'photo' : 'sample');
  const [state, setState] = useState<ActionState>(IDLE);
  const [pending, startTransition] = useTransition();
  const shown = (Object.keys(STARTS) as Start[]).filter((id) => id !== 'photo' || canReadPhotos);

  const open = (): void => {
    setState(IDLE);
    setName('');
    setStep('name');
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (start === 'paste') return setStep('paste');
    startTransition(async () => {
      const result = await begin(name, start === 'sample' ? 'sample' : null);
      setState(result);
      // The page stays behind, hidden: a sheet left open would be there when the rep comes back.
      if (result.status === 'ok') setStep('closed');
    });
  };

  return (
    <>
      <button type="button" className={`${primary} w-full sm:w-auto`} onClick={open}>
        <Plus className="size-4" aria-hidden="true" />
        New demo
      </button>
      {step === 'name' ? (
        <Sheet title="New demo" held={pending} onClose={() => setStep((current) => (current === 'name' ? 'closed' : current))}>
          <form onSubmit={submit}>
            <label htmlFor="demo-shop" className={label}>
              The shop’s name
            </label>
            <input id="demo-shop" required maxLength={60} value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="For example, Sharma Sweets" autoComplete="off" autoCapitalize="words" enterKeyHint="go" data-autofocus className={field} />
            <p className={hint}>It goes at the top of the TV.</p>
            <fieldset className="mt-5">
              <legend className={label}>Their menu</legend>
              <div className="mt-2 grid gap-2">
                {shown.map((id) => (
                  <label key={id} className={choice}>
                    <input type="radio" name="start" value={id} checked={start === id} onChange={() => setStart(id)} className="mt-1 size-4 shrink-0 accent-night" />
                    <span>
                      <span className="block font-semibold">{STARTS[id].name}</span>
                      <span className="block text-sm text-night-dim">{STARTS[id].line}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className={sheetFooter}>
              <button type="submit" className={`${primary} w-full sm:w-auto`} disabled={pending}>
                <Busy pending={pending}>{STARTS[start].go}</Busy>
              </button>
              <Feedback state={state} />
            </div>
          </form>
        </Sheet>
      ) : null}
      {step === 'paste' ? (
        <ImportSheet
          menu={emptyMenu(new Date())}
          canReadPhotos={false}
          onImport={async (menu) => {
            const result = await begin(name, menu);
            return { ok: result.status === 'ok', menu: null, message: result.message };
          }}
          onClose={() => setStep('closed')}
        />
      ) : null}
    </>
  );
}
