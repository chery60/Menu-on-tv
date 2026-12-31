import { businessDay } from '../day';

const LATE_MS = 2 * 60 * 60_000;

/** "31 Dec, 9:10 am", by the restaurant's clock. */
function momentText(at: string, timeZone: string): string {
  const part = (options: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat('en-IN', { timeZone, ...options }).format(new Date(at));
  // Kept whole on a narrow phone: "pm" alone on a line reads as nothing.
  return `${part({ day: 'numeric', month: 'short' })}, ${part({ hour: 'numeric', minute: '2-digit', hour12: true })}`.replace(/(\d)\s/g, '$1\u00a0');
}

/** Only when it came much later: on another ordering day, or more than two hours after it was sold. */
function isLate(soldAt: string, receivedAt: string, timeZone: string): boolean {
  const [sold, received] = [new Date(soldAt), new Date(receivedAt)];
  return received.getTime() - sold.getTime() > LATE_MS || businessDay(sold, timeZone) !== businessDay(received, timeZone);
}

interface SoldOffline {
  readonly soldAt: string;
  readonly receivedAt?: string;
  readonly pricesDiffer?: boolean;
  /** Only for an order that was cancelled on the device. */
  readonly told?: boolean;
}

/** What an owner should notice about a sale made without internet, in words (MT-115). For staff's pages, never for the guest's paper. */
export function soldOfflineText({ soldAt, receivedAt, pricesDiffer, told }: SoldOffline, timeZone: string, saysSold = false): string {
  const late = receivedAt && isLate(soldAt, receivedAt, timeZone) ? `${saysSold ? `Sold ${momentText(soldAt, timeZone)}. ` : ''}Arrived ${momentText(receivedAt, timeZone)}.` : '';
  const kitchen = told === undefined ? '' : told ? 'The kitchen had been told.' : 'The kitchen hadn’t been told.';
  return [pricesDiffer ? 'A price or a name differs from your menu now.' : '', late, kitchen].filter(Boolean).join(' ');
}
