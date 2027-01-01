import { ArrowRight } from 'lucide-react';
import { quiet, textLink } from '@/components/owner/ui';
import { JOB_NAMES, type Job } from './jobs';

export interface Person {
  readonly userId: string;
  /** Null for someone from before there were names: their number stands in for it. */
  readonly name: string | null;
  readonly job: Job;
  /** Their number or email, written for reading. Null for someone who is only at the counter. */
  readonly contact: string | null;
  readonly isYou: boolean;
  readonly pin: 'none' | 'first' | 'own';
  /** "5 wrong PINs at 4:10 pm. Locked until 4:15 pm." */
  readonly trouble?: string;
  /** Added by their number or email, and not signed in yet. The link opens the owner's own WhatsApp or mail, with the words in it. */
  readonly invite?: { readonly href: string; readonly label: string };
}

/** Everyone who works here, a row each. A row opens their sheet (MT-118). */
export function PeopleList({ people, onOpen }: { readonly people: readonly Person[]; readonly onOpen: (userId: string) => void }) {
  return (
    <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
      {people.map(({ userId, name, job, contact, isYou, trouble, invite }) => (
        <li key={userId}>
          <button type="button" onClick={() => onOpen(userId)} className="flex min-h-16 w-full items-center gap-4 py-2.5 text-left hover:bg-mist">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold break-words">
                {name ?? contact}
                {isYou ? <span className="font-normal text-night-dim"> (you)</span> : null}
              </span>
              <span className="block text-sm break-words text-night-soft">
                {JOB_NAMES[job]}, {name ? (contact ?? 'at the counter only') : <span className={textLink}>add a name</span>}
              </span>
              {invite ? <span className="block text-sm text-night-dim">Hasn’t signed in yet</span> : null}
              {trouble ? (
                <span className="mt-0.5 flex items-start gap-2 text-sm font-semibold">
                  <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 bg-masala" />
                  {trouble}
                </span>
              ) : null}
            </span>
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The owner sends it themselves, from their own WhatsApp or mail. Never with a PIN in it. */
export const ShareLink = ({ href, label }: NonNullable<Person['invite']>) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className={`${quiet} h-12`}>
    {label}
  </a>
);
