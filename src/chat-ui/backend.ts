import type { HostContext } from '@/contracts/public';

/** One message of the conversation, as the backend receives it. */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** A host action the model asked to run. */
export interface ChatActionCall {
  id: string;
  name: string;
  input: unknown;
}

/** How a requested host action ended, sent back to the backend on the next round. */
export type ChatActionResult =
  { id: string; ok: true; result: unknown } | { id: string; ok: false; error: string };

export interface ChatBackendRequest {
  messages: ChatMessage[];
  /** The latest host context, when a host is connected. */
  context?: HostContext;
  /** Present on a round that resumes after host actions. */
  continuation?: unknown;
  /** Results of the actions requested by the previous round, in request order. */
  actionResults?: ChatActionResult[];
  signal: AbortSignal;
}

/**
 * What a backend round streams. A round ends when the stream ends. A round that ends with
 * `actions` pauses the reply: the chat runs the actions in the host and starts a new round with
 * their results and the `continuation`.
 */
export type ChatEvent =
  | { type: 'text'; delta: string }
  | { type: 'actions'; calls: ChatActionCall[]; continuation?: unknown }
  | { type: 'error'; message: string };

/** Connects the chat to a model. The chat owns the UI and the loop; the backend owns the model. */
export interface ChatBackend {
  send(request: ChatBackendRequest): AsyncIterable<ChatEvent>;
}

export interface HttpSseBackendOptions {
  url: string;
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  credentials?: RequestCredentials;
  fetch?: typeof fetch;
}

const parseEvent = (name: string, data: string): ChatEvent | undefined => {
  const payload = data ? (JSON.parse(data) as Record<string, unknown>) : {};

  switch (name) {
    case 'text':
      return { type: 'text', delta: String(payload.delta ?? '') };
    case 'actions':
      return {
        type: 'actions',
        calls: (payload.calls ?? []) as ChatActionCall[],
        continuation: payload.continuation,
      };
    case 'error':
      return { type: 'error', message: String(payload.message ?? 'The assistant request failed.') };
    default:
      return undefined;
  }
};

/**
 * A backend over HTTP: each round is a `POST` of the request as JSON, answered with
 * Server-Sent Events named `text` (`{ delta }`), `actions` (`{ calls, continuation }`) and
 * `error` (`{ message }`). Unknown events are ignored.
 */
export const httpSseBackend = ({
  url,
  headers,
  credentials,
  fetch: fetcher = globalThis.fetch,
}: HttpSseBackendOptions): ChatBackend => ({
  async *send({ signal, ...body }) {
    const merged = new Headers({ 'content-type': 'application/json', accept: 'text/event-stream' });

    new Headers(typeof headers === 'function' ? await headers() : headers).forEach((value, key) =>
      merged.set(key, value),
    );

    const response = await fetcher(url, {
      method: 'POST',
      headers: merged,
      body: JSON.stringify(body),
      credentials,
      signal,
    });

    if (!response.ok || !response.body) {
      throw new Error(`The assistant request failed (${response.status}).`);
    }

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';

    for (;;) {
      const { value, done } = await reader.read();

      if (done) {
        break;
      }

      buffer += value.replace(/\r\n?/g, '\n');

      let boundary = buffer.indexOf('\n\n');

      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);

        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');

        let name = 'message';
        const data: string[] = [];

        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) {
            name = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            data.push(line.slice(5).replace(/^ /, ''));
          }
        }

        const event = parseEvent(name, data.join('\n'));

        if (event) {
          yield event;
        }
      }
    }
  },
});

export interface MockBackendOptions {
  /** The events of each round; the default echoes the last message. */
  reply?: (request: Omit<ChatBackendRequest, 'signal'>) => ChatEvent[] | string;
  /** Delay between streamed events, in milliseconds. */
  delayMs?: number;
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);

    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

/** A backend without a model, for demos and tests. */
export const mockBackend = ({ reply, delayMs = 20 }: MockBackendOptions = {}): ChatBackend => ({
  async *send({ signal, ...request }) {
    const answer = reply?.(request) ?? `You said: ${request.messages.at(-1)?.content ?? ''}`;

    const events: ChatEvent[] =
      typeof answer === 'string'
        ? answer.split(/(?<=\s)/).map((delta) => ({ type: 'text', delta }))
        : answer;

    for (const event of events) {
      await wait(delayMs, signal);
      yield event;
    }
  },
});
