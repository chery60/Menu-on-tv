/**
 * Our server's word on a TV's link. Anything can answer in our place for a while: a router's sign-in page, a host's
 * error page, a server with other data. So a TV takes an answer only when it is what it asked for, and nothing stops it
 * but our own word that someone removed it. public/sw.js reads these too.
 */
export const TV_ANSWER = 'X-MenuOnTV-Screen';

/**
 * Why a link doesn't play. `removed`: someone removed that TV or gave it a new link, and it stops for good. `unknown`:
 * this server has no such link. It may be one removed long ago, or the server may have the wrong data, so the TV says
 * that the link doesn't work and keeps asking (one that is playing says so only after some minutes).
 */
export type LinkAnswer = 'removed' | 'unknown';
/** The same in the body, for a TV behind something that drops headers it doesn't know. Never change these: TVs run old players for a while. */
export const LINK_WORDS: Readonly<Record<LinkAnswer, string>> = { removed: 'menuontv: this screen was removed', unknown: 'menuontv: this screen is not known here' };

/** `playing` is on the page alone, for players that check it with HEAD before their daily reload. */
export function marked(response: Response, answer: LinkAnswer | 'playing'): Response {
  response.headers.set(TV_ANSWER, answer);
  return response;
}

/** What our server says about this TV's link, in the header or in the body. Null for any other answer. */
export async function linkAnswer(response: Response): Promise<LinkAnswer | null> {
  if (response.status !== 404) return null;
  const header = response.headers.get(TV_ANSWER);
  if (header === 'removed' || header === 'unknown') return header;
  const body = await response.clone().text();
  return body.includes(LINK_WORDS.removed) ? 'removed' : body.includes(LINK_WORDS.unknown) ? 'unknown' : null;
}
