/** What to do on the TV before typing its code (ADR-001): the same words on the TVs page and on the first-screen path. */
export function ConnectSteps({ pairAddress, checkAddress }: { readonly pairAddress: string; readonly checkAddress: string }) {
  return (
    <>
      <ol className="mt-3 max-w-[44rem] list-decimal space-y-1.5 pl-5 text-night-soft marker:font-brand-mono marker:text-night">
        <li>On the TV, open its internet app. It’s often called Internet, Browser or Web.</li>
        <li>
          Go to <strong className="font-brand-mono break-words text-night">{pairAddress}</strong>. The TV shows a code.
        </li>
        <li>Type that code below, or scan the TV’s QR code with this phone’s camera.</li>
      </ol>
      <details className="mt-1">
        <summary className="flex min-h-11 w-fit cursor-pointer items-center text-sm font-semibold underline underline-offset-4">Will my TV work?</summary>
        <p className="max-w-[44rem] text-sm text-night-soft">
          Open <strong className="font-brand-mono break-words text-night">{checkAddress}</strong> on the TV and it tells you. No internet app on the TV? A streaming stick in its HDMI port has one.
        </p>
      </details>
    </>
  );
}
