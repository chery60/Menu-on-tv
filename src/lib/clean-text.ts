import { z } from 'zod';

/** Words someone typed, without what Postgres can't keep in JSON: null characters go, and half an emoji, as a phone cuts one at a length limit, becomes the usual �. */
export const typedText = () => z.string().overwrite((text) => text.replaceAll('\0', '').replace(/\p{Surrogate}/gu, '\ufffd'));
