import { withTime, type Done } from './who-words';

/**
 * Who did what, for owners and managers (MT-118). On a bill it sits beside the receipt and never in it: a receipt printer
 * and the guest get the receipt's rows, and no name of anyone who works here may be among them.
 */
export function WhoDidIt({ done, says, className = '' }: { readonly done: readonly Done[]; readonly says?: string; readonly className?: string }) {
  if (done.length === 0) return null;
  return (
    <section aria-labelledby="who-did-title" className={`bill-hide border-t border-hairline pt-4 ${className}`}>
      <h2 id="who-did-title" className="font-semibold">
        Who did it
      </h2>
      <ul className="mt-2 space-y-2.5 text-[0.95rem]">
        {done.map(({ what, by, at }, index) => (
          <li key={index}>
            <span className="block break-words">{what}</span>
            <span className="block break-words text-night-soft">{at ? withTime(by, at) : by}</span>
          </li>
        ))}
      </ul>
      {says ? <p className="mt-3 text-sm text-night-dim">{says}</p> : null}
    </section>
  );
}
