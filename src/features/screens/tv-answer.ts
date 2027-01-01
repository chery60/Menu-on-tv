/**
 * Our server's word on a TV's link. Anything can answer in our place for a while: a router's sign-in page, a host's
 * error page, a server with other data. So a TV takes an answer only when it is what it asked for, and stops only for
 * `removed`, which our server says when someone removed that TV or gave it a new link. public/sw.js reads this too.
 */
export const TV_ANSWER = 'X-MenuOnTV-Screen';

/** `playing` is on the page alone, for the check before the daily reload, which has no body to go by. */
export type TvAnswer = 'playing' | 'removed';

export function marked(response: Response, answer: TvAnswer): Response {
  response.headers.set(TV_ANSWER, answer);
  return response;
}
