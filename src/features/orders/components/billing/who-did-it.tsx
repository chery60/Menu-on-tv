export interface Done {
  readonly id: string;
  /** "Took ₹305 in cash" */
  readonly what: string;
  /** A person's name on that day, "Kitchen display, Main kitchen", "The guest", "Closed by the clock" or "Not recorded". */
  readonly by: string;
  readonly at: string;
}

/**
 * Who did what on a bill, for owners and managers (MT-118). It sits beside the receipt and never in it: a receipt
 * printer and the guest get the receipt's rows, and no name of anyone who works here may be among them.
 */
export function WhoDidIt({ done }: { readonly done: readonly Done[] }) {
  return (
    <section aria-labelledby="who-did-title" className="bill-hide max-w-sm border-t border-hairline pt-4">
      <h2 id="who-did-title" className="font-semibold">
        Who did it
      </h2>
      <ul className="mt-2 space-y-2.5 text-[0.95rem]">
        {done.map(({ id, what, by, at }) => (
          <li key={id}>
            <span className="block">{what}</span>
            <span className="block break-words text-night-soft">
              {by}, {at}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-night-dim">Only owners and managers see this. It isn’t on the printed bill.</p>
    </section>
  );
}
