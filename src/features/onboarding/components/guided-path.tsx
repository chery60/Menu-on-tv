'use client';

import { Camera, Check, ClipboardPaste } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { IDLE, type ActionState } from '@/app/studio/action-state';
import { keepLookAction } from '@/app/studio/actions';
import { importMenuAction, startFromSampleAction } from '@/app/studio/menu/actions';
import type { MenuResult } from '@/app/studio/menu/menu-result';
import { Busy, card, Feedback, heading, primary, quiet, stickyActions, textLink, type Notice } from '@/components/owner/ui';
import { DEFAULT_LOOK, type Look } from '@/features/accounts/schema';
import { ImportSheet } from '@/features/menu/components/import-sheet';
import { ConnectSteps } from '@/features/screens/components/connect-steps';
import { ConnectTvForm } from '@/features/screens/components/studio-forms';
import type { FirstScreenPath, StepId } from '../path';
import { LookPicker, type PickerMenu } from './look-picker';

const TITLES: Readonly<Record<StepId, string>> = { menu: 'Add your menu', look: 'Pick the look', tv: 'Connect your TV' };
const change = `${textLink} inline-flex min-h-11 items-center text-sm`;

/** Paste, a photo when it can be read, the sample, or by hand: everything an empty Menu page offers. */
function MenuStep({ playing, canReadPhotos }: { readonly playing: PickerMenu; readonly canReadPhotos: boolean }) {
  const router = useRouter();
  const [importing, setImporting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<Notice>({ status: 'idle' });

  const save = async (action: () => Promise<MenuResult>): Promise<MenuResult> => {
    setNotice({ status: 'idle' });
    const result = await action().catch((): MenuResult => ({ ok: false, menu: null, message: 'You seem to be offline. Check the connection and try again.' }));
    if (result.ok) router.refresh();
    else setNotice({ status: 'error', message: result.message ?? 'Something went wrong. Try again.' });
    return result;
  };
  const Icon = canReadPhotos ? Camera : ClipboardPaste;
  return (
    <>
      <p className="max-w-[40rem] text-night-soft">{canReadPhotos ? 'Photograph the menu you already have, or paste it from WhatsApp, your billing software or a spreadsheet.' : 'Paste the menu you already have, from WhatsApp, your billing software or a spreadsheet.'}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className={`${primary} w-full sm:w-auto`} onClick={() => setImporting(true)} disabled={starting}>
          <Icon className="size-4" aria-hidden="true" />
          {canReadPhotos ? 'Add your menu from a photo' : 'Paste your menu'}
        </button>
        <button
          type="button"
          className={`${quiet} h-12 w-full sm:w-auto`}
          disabled={starting}
          onClick={async () => {
            setStarting(true);
            await save(startFromSampleAction);
            setStarting(false);
          }}
        >
          <Busy pending={starting}>Start from the sample</Busy>
        </button>
      </div>
      <p className="mt-3 text-sm text-night-soft">The sample is a café’s menu. Change its dishes any time.</p>
      <Link href="/studio/menu" className={change}>
        Type my dishes one by one
      </Link>
      <Feedback state={notice} />
      {importing ? <ImportSheet menu={playing.menu} canReadPhotos={canReadPhotos} onImport={(groups) => save(() => importMenuAction(groups))} onClose={() => setImporting(false)} /> : null}
    </>
  );
}

function LookStep({ playing, look, onKept }: { readonly playing: PickerMenu; readonly look: Look; readonly onKept: () => void }) {
  const [state, action, pending] = useActionState(async (previous: ActionState, form: FormData) => {
    const result = await keepLookAction(previous, form);
    if (result.status === 'ok') onKept();
    return result;
  }, IDLE);
  return (
    <form action={action}>
      <p className="mb-3 max-w-[40rem] text-night-soft">These are your dishes. Tap a look to see it. You can change it any time.</p>
      <LookPicker playing={playing} layout={look.layout} theme={look.theme} />
      <div className={stickyActions}>
        <button type="submit" className={`${primary} w-full sm:w-auto`} disabled={pending}>
          <Busy pending={pending}>Keep this look</Busy>
        </button>
        {state.status === 'error' ? <Feedback state={state} /> : null}
      </div>
    </form>
  );
}

export interface GuidedPathProps {
  readonly path: Pick<FirstScreenPath, 'steps' | 'current'>;
  readonly playing: PickerMenu;
  readonly look: Look | null;
  readonly screens: readonly { readonly id: string; readonly name: string; readonly tvs: number }[];
  readonly canReadPhotos: boolean;
  readonly pairAddress: string;
  readonly checkAddress: string;
}

/** The three steps to a first screen: one open, done ones folded to a line, and what is left named. */
export function PathSteps({ path, playing, look, screens, canReadPhotos, pairAddress, checkAddress }: GuidedPathProps) {
  // A look can be picked again until a screen has one of its own.
  const [again, setAgain] = useState(false);
  const open: StepId | null = again ? 'look' : path.current;

  // The button that was tapped goes with its step, so the keyboard and the page move on to the next one.
  const title = useRef<HTMLHeadingElement>(null);
  const before = useRef(open);
  useEffect(() => {
    if (before.current === open) return;
    before.current = open;
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: 'start' });
  }, [open]);

  const content: Readonly<Record<StepId, ReactNode>> = {
    menu: <MenuStep playing={playing} canReadPhotos={canReadPhotos} />,
    look: <LookStep playing={playing} look={look ?? DEFAULT_LOOK} onKept={() => setAgain(false)} />,
    tv: (
      <>
        <ConnectSteps pairAddress={pairAddress} checkAddress={checkAddress} />
        <div className="mt-3">
          <ConnectTvForm screens={screens} initialCode="" />
        </div>
      </>
    ),
  };
  const changeOf = (id: StepId): ReactNode => {
    if (id === 'menu') return <Link href="/studio/menu" className={change}>Change<span className="sr-only"> the menu</span></Link>;
    if (id === 'look' && screens.length === 0) return <button type="button" className={change} onClick={() => setAgain(true)}>Change<span className="sr-only"> the look</span></button>;
    return id === 'look' ? <Link href="/studio/tvs" className={change}>Change<span className="sr-only"> the look</span></Link> : null;
  };

  return (
    <ol className="mt-3">
      {path.steps.map(({ id, done, result }, index) => {
        const isOpen = id === open;
        const isDone = done && !isOpen;
        return (
          <li key={id} aria-current={isOpen ? 'step' : undefined} className={`border-t border-hairline first:border-t-0 ${isOpen ? 'py-5' : 'py-2'}`}>
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center font-brand-mono text-sm font-bold ${isDone ? 'bg-chutney-deep text-white' : isOpen ? 'bg-night text-page' : 'border border-night/30 text-night-dim'}`}>
                {isDone ? <Check className="size-4" /> : index + 1}
              </span>
              <h3 ref={isOpen ? title : undefined} tabIndex={isOpen ? -1 : undefined} className={`min-w-0 flex-1 scroll-mt-20 text-lg leading-tight font-semibold outline-none ${isOpen ? '' : 'text-night-dim'}`}>
                {TITLES[id]}
                {isDone ? <span className="sr-only"> (done)</span> : null}
                {isDone ? <span className="block text-sm font-normal text-night-soft">{result}</span> : null}
              </h3>
              {isDone ? changeOf(id) : null}
            </div>
            {isOpen ? <div className="mt-3 sm:pl-11">{content[id]}</div> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** The path as the first thing on Today, for an owner with no TV playing yet. */
export function GuidedPath({ takesOrders, ...steps }: GuidedPathProps & { readonly takesOrders: boolean }) {
  return (
    <section aria-labelledby="start-title" className={card}>
      <h2 id="start-title" className={heading}>
        Your first screen.
      </h2>
      <p className="mt-1 text-night-soft">Three steps, about 10 minutes. Stop any time and carry on from here.</p>
      <PathSteps {...steps} />
      {takesOrders ? null : (
        <p className="border-t border-hairline pt-3 text-sm text-night-soft">
          No TV yet?{' '}
          <Link href="/studio/orders" className={change}>
            Take orders first
          </Link>
        </p>
      )}
    </section>
  );
}
