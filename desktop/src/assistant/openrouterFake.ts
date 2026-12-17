import type { Fetch } from './openrouter';

/**
 * An SSE body sent in exactly these pieces, so a test can split a line or a JSON string anywhere.
 * With `hang`, it stays open after them until `signal` aborts, which errors it as fetch does.
 */
export function sseResponse(pieces: readonly string[], { hang = false, signal }: { hang?: boolean; signal?: AbortSignal } = {}): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece));
      if (!hang) controller.close();
      else signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')), { once: true });
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

/**
 * An SSE body sent over time: a number waits that many milliseconds (fake timers in tests), a string is sent.
 * It stays open after the last step until `signal` aborts, which errors it as fetch does.
 */
export function timedResponse(steps: readonly (string | number)[], signal: AbortSignal | undefined): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')), { once: true });
      void (async () => {
        for (const step of steps) {
          if (signal?.aborted) return;
          if (typeof step === 'number') await new Promise((resolve) => setTimeout(resolve, step));
          else controller.enqueue(encoder.encode(step));
        }
      })();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

/** An answer that never comes: it waits until `signal` aborts, then fails as fetch does. */
export const neverAnswers = (signal: AbortSignal | undefined): Promise<Response> =>
  new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));

export const KEEP_ALIVE = ': OPENROUTER PROCESSING\n\n';

export const data = (chunk: unknown): string => `data: ${JSON.stringify(chunk)}\n\n`;
export const DONE = 'data: [DONE]\n\n';

export const textChunk = (content: string) => data({ choices: [{ index: 0, delta: { content }, finish_reason: null }] });
export const finishChunk = (finish_reason: string, usage?: unknown) => data({ choices: [{ index: 0, delta: {}, finish_reason }], ...(usage === undefined ? {} : { usage }) });

export interface SentRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

/** A stand-in for OpenRouter: every request is recorded, and `answer` decides the response. Nothing touches the network. */
export function fakeFetch(answer: (request: SentRequest, index: number, signal: AbortSignal | undefined) => Response | Promise<Response>) {
  const requests: SentRequest[] = [];
  const send: Fetch = async (input, init) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const request: SentRequest = { url: String(input), method: init?.method ?? 'GET', headers, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null };
    requests.push(request);
    if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    return answer(request, requests.length - 1, init?.signal ?? undefined);
  };
  return { send, requests };
}
