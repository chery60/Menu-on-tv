/**
 * Our server's word on a TV's link. Anything can answer in our place for a while: a router's sign-in page, a host's
 * error page, a server with other data. So a TV takes an answer only when it is what it asked for, and stops only for
 * `removed`, which our server says when someone removed that TV or gave it a new link. public/sw.js reads this too.
 */
export const TV_ANSWER = 'X-MenuOnTV-Screen';
/** The same in the body, for a TV behind something that drops headers it doesn't know. Never change it: TVs run old players for a while. */
export const REMOVED_WORDS = 'menuontv: this screen was removed';

/** `playing` is on the page alone, for players that check it with HEAD before their daily reload. */
export type TvAnswer = 'playing' | 'removed';

export function marked(response: Response, answer: TvAnswer): Response {
  response.headers.set(TV_ANSWER, answer);
  return response;
}

/** Whether our server says that this TV was removed, in the header or in the body. */
export async function saysRemoved(response: Response): Promise<boolean> {
  if (response.headers.get(TV_ANSWER) === 'removed') return true;
  return response.status === 404 && (await response.clone().text()).includes(REMOVED_WORDS);
}
