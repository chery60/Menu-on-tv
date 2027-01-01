import type { z } from 'zod';

/** Consistent JSON envelope for every API route. */
export interface ApiResponse<T> {
  readonly success: boolean;
  readonly data?: T;
  readonly error?: string;
  readonly details?: readonly string[];
}

export function ok<T>(data: T, status = 200): Response {
  const body: ApiResponse<T> = { success: true, data };
  return Response.json(body, { status });
}

export function fail(error: string, status: number, details?: readonly string[]): Response {
  const body: ApiResponse<never> = details?.length ? { success: false, error, details } : { success: false, error };
  return Response.json(body, { status });
}

/** Nothing was saved because too much was going on: the same request can be sent again in a moment. */
export function busy(error: string): Response {
  const response = fail(error, 503);
  response.headers.set('Retry-After', '2');
  return response;
}

/** Turns zod issues into short, field-named messages safe to show to a person. */
export function describeIssues(error: z.ZodError): readonly string[] {
  return error.issues.map((issue) => {
    const field = issue.path.join('.');
    return field ? `${field}: ${issue.message}` : issue.message;
  });
}

/** Reads a JSON body without throwing; returns undefined when the body is not valid JSON, or has more than `maxBytes`. */
export async function readJson(request: Request, maxBytes = Infinity): Promise<unknown> {
  try {
    return maxBytes === Infinity ? await request.json() : JSON.parse(await readText(request, maxBytes));
  } catch {
    return undefined;
  }
}

/** Stops reading at the limit, whatever the request says its length is. */
async function readText(request: Request, maxBytes: number): Promise<string> {
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (let chunk = await reader?.read(); chunk && !chunk.done; chunk = await reader?.read()) {
    size += chunk.value.byteLength;
    if (size > maxBytes) throw new Error('The body is too long.');
    text += decoder.decode(chunk.value, { stream: true });
  }
  return text + decoder.decode();
}
