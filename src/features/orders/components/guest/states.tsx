import { BrandMark } from '@/components/brand/brand-mark';

/** Before the menu arrives: the page's own rules and rows, empty. */
export function LoadingMenu() {
  return (
    <main className="od-loading" aria-busy="true">
      <p className="sr-only" role="status">
        Opening the menu
      </p>
      <span className="od-ghost od-ghost-title" />
      <span className="od-ghost od-ghost-where" />
      {Array.from({ length: 6 }, (_, index) => (
        <span key={index} className="od-ghost-row">
          <span className="od-ghost" />
          <span className="od-ghost" />
        </span>
      ))}
    </main>
  );
}

interface MessageProps {
  readonly title: string;
  readonly line: string;
  readonly action?: { readonly label: string; readonly run: () => void };
}

/** A page with one thing to say: a dead link, or no connection. */
export function Message({ title, line, action }: MessageProps) {
  return (
    <main className="od-message">
      <BrandMark className="od-message-mark" />
      <h1 className="od-h1">{title}</h1>
      <p>{line}</p>
      {action ? (
        <button type="button" className="od-primary" onClick={action.run}>
          {action.label}
        </button>
      ) : null}
    </main>
  );
}
