import { ArrowLeftRight } from 'lucide-react';

/** Who is in on a shared counter, and the way to hand it over (MT-118). It takes Sign out's place in the top bar. */
export function SwitchCell({ name, onSwitch }: { readonly name: string; readonly onSwitch: () => void }) {
  return (
    <button type="button" onClick={onSwitch} className="ml-auto flex h-full min-w-0 max-w-44 items-center gap-2.5 border-l border-hairline px-3 text-left touch-manipulation hover:bg-telly-soft sm:max-w-60 sm:px-5" aria-label={`Switch person. ${name} is here.`}>
      <span className="min-w-0">
        <span className="block truncate font-bold leading-tight">{name}</span>
        <span className="block text-sm leading-tight underline decoration-1 underline-offset-2">Switch</span>
      </span>
      <ArrowLeftRight className="hidden size-5 shrink-0 sm:block" aria-hidden="true" />
    </button>
  );
}
