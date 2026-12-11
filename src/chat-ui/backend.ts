import type { HostContext } from '@/contracts/public';

/** Version of the chat wire protocol, sent as `protocol` in every request. */
export const CHAT_PROTOCOL_VERSION = 1;

/** One piece of a message. */
export type ChatPart =
  | { type: 'text'; text: string }
  /** The model asked to run a host action. */
  | { type: 'action-call'; id: string; name: string; input: unknown }
  /** How a requested host action ended; `id` matches its `action-call`. */
  | { type: 'action-result'; id: string; ok: true; output: unknown }
  | { type: 'action-result'; id: string; ok: false; error: string }
  /** Structured content of the application, shown through `renderData`. */
  | { type: 'data'; name: string; value: unknown };

/**
 * One message of the conversation. `action` messages carry the results of the host actions the
 * assistant message before them requested.
 */
export interface ChatMessage {
  role: 'user' | 'assistant' | 'action';
  parts: ChatPart[];
  /**
   * Opaque server state of an assistant message, for example the server-side tool steps of a
   * reply that paused for host actions. Sent back unchanged with the history.
   */
  state?: string;
}

export interface ChatBackendRequest {
  /** The whole conversation, oldest first. */
  messages: ChatMessage[];
  /** The latest host context, when a host is connected. */
  context?: HostContext;
  signal: AbortSignal;
}

export type ChatFinishReason = 'stop' | 'actions' | 'error';

/**
 * What a backend round produces. A round ends with `finish`; `reason: 'actions'` pauses the reply
 * until the requested host actions have run, then the chat sends the history again.
 */
export type ChatEvent =
  | { type: 'text-delta'; text: string }
  | { type: 'action-call'; id: string; name: string; input: unknown }
  | { type: 'data'; name: string; value: unknown }
  | { type: 'finish'; reason: ChatFinishReason; message?: string; state?: string };

/** Connects the chat to a model. The chat owns the UI and the loop; the backend owns the model. */
export interface ChatBackend {
  send(request: ChatBackendRequest): AsyncIterable<ChatEvent>;
}

export interface HttpBackendOptions {
  url: string | (() => string);
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  /** Extra fields merged into each request body, for example `{ locale }`. */
  body?: () => Record<string, unknown>;
  credentials?: RequestCredentials;
  fetch?: typeof fetch;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const REASONS: readonly ChatFinishReason[] = ['stop', 'actions', 'error'];

const toEvent = (name: string, data: Record<string, unknown>): ChatEvent | undefined => {
  switch (name) {
    case 'text-delta':
      return { type: 'text-delta', text: String(data.text ?? '') };
    case 'action-call':
      return {
        type: 'action-call',
        id: String(data.id),
        name: String(data.name),
        input: data.input ?? {},
      };
    case 'data':
      return { type: 'data', name: String(data.name), value: data.value };
    case 'finish':
      return {
        type: 'finish',
        reason: REASONS.find((reason) => reason === data.reason) ?? 'stop',
        ...(typeof data.message === 'string' ? { message: data.message } : {}),
        ...(typeof data.state === 'string' ? { state: data.state } : {}),
      };
    default:
      return undefined;
  }
};

async function* readSse(body: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<ChatEvent> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';

  for (;;) {
    const { value, done } = await reader.read();

    if (done) {
      return;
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

      const event = toEvent(name, asRecord(data.length ? JSON.parse(data.join('\n')) : {}));

      if (event) {
        yield event;
      }
    }
  }
}

/** A non-streaming answer: `{ parts, finish }`, the same content as the events of one round. */
function* readJson(answer: Record<string, unknown>): Generator<ChatEvent> {
  for (const part of Array.isArray(answer.parts) ? answer.parts : []) {
    const item = asRecord(part);
    const event = toEvent(item.type === 'text' ? 'text-delta' : String(item.type), item);

    if (event) {
      yield event;
    }
  }

  yield toEvent('finish', asRecord(answer.finish)) as ChatEvent;
}

/**
 * A backend over HTTP. Each round is a `POST` of `{ protocol, messages, context }` as JSON. The
 * server answers either with Server-Sent Events (`text-delta`, `action-call`, `data`, `finish`)
 * to stream, or with JSON `{ parts, finish }` when it does not stream.
 */
export const httpBackend = ({
  url,
  headers,
  body,
  credentials,
  fetch: fetcher = globalThis.fetch,
}: HttpBackendOptions): ChatBackend => ({
  async *send({ signal, messages, context }) {
    const merged = new Headers({
      'content-type': 'application/json',
      accept: 'text/event-stream, application/json',
    });

    new Headers(typeof headers === 'function' ? await headers() : headers).forEach((value, key) =>
      merged.set(key, value),
    );

    const response = await fetcher(typeof url === 'function' ? url() : url, {
      method: 'POST',
      headers: merged,
      body: JSON.stringify({ ...body?.(), protocol: CHAT_PROTOCOL_VERSION, messages, context }),
      credentials,
      signal,
    });

    if (!response.ok) {
      throw new Error(`The assistant request failed (${response.status}).`);
    }

    if (response.headers.get('content-type')?.includes('application/json')) {
      yield* readJson(asRecord(await response.json()));

      return;
    }

    if (!response.body) {
      throw new Error('The assistant sent an empty response.');
    }

    yield* readSse(response.body);
  },
});

export interface MockBackendOptions {
  /** The events of each round; a string streams as text and finishes. Default: an echo. */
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

const lastUserText = (messages: ChatMessage[]) =>
  [...messages]
    .reverse()
    .find((message) => message.role === 'user')
    ?.parts.map((part) => (part.type === 'text' ? part.text : ''))
    .join('') ?? '';

/** A backend without a model, for demos and tests. */
export const mockBackend = ({ reply, delayMs = 20 }: MockBackendOptions = {}): ChatBackend => ({
  async *send({ signal, ...request }) {
    const answer = reply?.(request) ?? `You said: ${lastUserText(request.messages)}`;

    const events: ChatEvent[] =
      typeof answer === 'string'
        ? [
            ...answer.split(/(?<=\s)/).map((text) => ({ type: 'text-delta' as const, text })),
            { type: 'finish', reason: 'stop' },
          ]
        : answer;

    for (const event of events) {
      await wait(delayMs, signal);
      yield event;
    }
  },
});
