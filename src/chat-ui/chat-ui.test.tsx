import {
  act,
  cleanup,
  configure,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AssistantChat,
  httpBackend,
  messageText,
  mockBackend,
  useChatSession,
  type ChatEvent,
  type ChatMessage,
  type ChatTurn,
} from '.';

// UI tests type and wait on async replies; keep them stable on a loaded machine.
vi.setConfig({ testTimeout: 15_000 });
configure({ asyncUtilTimeout: 5_000 });
afterEach(cleanup);

const collect = async (events: AsyncIterable<ChatEvent>) => {
  const list: ChatEvent[] = [];

  for await (const event of events) {
    list.push(event);
  }

  return list;
};

const user = (text: string): ChatMessage => ({ role: 'user', parts: [{ type: 'text', text }] });

const streamOf = (text: string, parts = [text]) => {
  const encoder = new TextEncoder();

  return new Response(
    new ReadableStream({
      start(controller) {
        parts.forEach((part) => controller.enqueue(encoder.encode(part)));
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
};

describe('httpBackend', () => {
  it('posts the protocol request and parses streamed events split across chunks', async () => {
    const body =
      'event: text-delta\ndata: {"text":"Hel"}\n\nevent: text-de' +
      'lta\r\ndata: {"text":"lo"}\r\n\r\nevent: ping\ndata: {}\n\n' +
      'event: action-call\ndata: {"id":"1","name":"ui.navigate","input":{"path":"/x"}}\n\n' +
      'event: data\ndata: {"name":"source","value":{"url":"/doc"}}\n\n' +
      'event: finish\ndata: {"reason":"actions","state":"s1"}\n\n';

    const fetcher = vi.fn(async () => streamOf(body, [body.slice(0, 30), body.slice(30)]));

    const backend = httpBackend({
      url: () => '/chat',
      headers: new Headers({ authorization: 'x' }),
      body: () => ({ locale: 'el' }),
      fetch: fetcher,
    });

    const events = await collect(
      backend.send({ messages: [user('hi')], signal: new AbortController().signal }),
    );

    expect(events).toEqual([
      { type: 'text-delta', text: 'Hel' },
      { type: 'text-delta', text: 'lo' },
      { type: 'action-call', id: '1', name: 'ui.navigate', input: { path: '/x' } },
      { type: 'data', name: 'source', value: { url: '/doc' } },
      { type: 'finish', reason: 'actions', state: 's1' },
    ]);

    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe('/chat');
    expect(JSON.parse(init.body as string)).toEqual({
      locale: 'el',
      protocol: 1,
      messages: [user('hi')],
    });
    expect(new Headers(init.headers).get('authorization')).toBe('x');
  });

  it('reads a non-streaming JSON answer', async () => {
    const backend = httpBackend({
      url: '/chat',
      fetch: async () =>
        Response.json({
          parts: [
            { type: 'text', text: 'All done.' },
            { type: 'action-call', id: '2', name: 'ui.highlight', input: {} },
          ],
          finish: { reason: 'actions' },
        }),
    });

    expect(
      await collect(backend.send({ messages: [user('hi')], signal: new AbortController().signal })),
    ).toEqual([
      { type: 'text-delta', text: 'All done.' },
      { type: 'action-call', id: '2', name: 'ui.highlight', input: {} },
      { type: 'finish', reason: 'actions' },
    ]);
  });

  it('rejects a failed response', async () => {
    const backend = httpBackend({
      url: '/chat',
      fetch: async () => new Response('no', { status: 500 }),
    });

    await expect(
      collect(backend.send({ messages: [], signal: new AbortController().signal })),
    ).rejects.toThrow('(500)');
  });
});

describe('useChatSession', () => {
  it('runs requested actions and sends the history with their results and the state', async () => {
    const rounds: ChatMessage[][] = [];

    const backend = mockBackend({
      delayMs: 0,
      reply: ({ messages }) => {
        rounds.push(messages);

        return messages.at(-1)?.role === 'action'
          ? 'Done.'
          : [
              { type: 'text-delta', text: 'Opening it.' },
              { type: 'action-call', id: 'a', name: 'ui.navigate', input: { path: '/x' } },
              { type: 'action-call', id: 'b', name: 'cms.publish', input: {} },
              { type: 'finish', reason: 'actions', state: 'server-steps' },
            ];
      },
    });

    const executeAction = vi.fn(async (name: string) =>
      name === 'ui.navigate'
        ? ({ status: 'succeeded', data: { ok: true } } as const)
        : ({ status: 'rejected', error: { code: 'ACTION_REJECTED', message: 'no' } } as never),
    );

    const { result } = renderHook(() => useChatSession({ backend, executeAction }));

    act(() => result.current.send('open x'));
    await waitFor(() => expect(result.current.pending).toBe(false));

    expect(rounds[1]).toEqual([
      user('open x'),
      {
        role: 'assistant',
        state: 'server-steps',
        parts: [
          { type: 'text', text: 'Opening it.' },
          { type: 'action-call', id: 'a', name: 'ui.navigate', input: { path: '/x' } },
          { type: 'action-call', id: 'b', name: 'cms.publish', input: {} },
        ],
      },
      {
        role: 'action',
        parts: [
          { type: 'action-result', id: 'a', ok: true, output: { ok: true } },
          { type: 'action-result', id: 'b', ok: false, error: 'The user declined this action' },
        ],
      },
    ]);
    expect(messageText(result.current.turns.at(-1)!)).toBe('Done.');
  });

  it('refuses a second prompt while answering, stops, and drops unanswered calls later', async () => {
    const seen: ChatMessage[][] = [];

    const backend = mockBackend({
      delayMs: 30,
      reply: ({ messages }) => {
        seen.push(messages);

        return [
          { type: 'action-call', id: 'x', name: 'slow', input: {} },
          { type: 'text-delta', text: 'a b c d e' },
          { type: 'finish', reason: 'stop' },
        ];
      },
    });

    const { result } = renderHook(() => useChatSession({ backend }));

    act(() => result.current.send('one'));
    expect(() => result.current.send('two')).toThrow('still answering');
    await waitFor(() => expect(result.current.turns.at(-1)?.parts.length).toBe(1));
    act(() => result.current.stop());
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.turns.at(-1)).toMatchObject({ stopped: true, streaming: false });

    act(() => result.current.send('two'));
    await waitFor(() => expect(result.current.pending).toBe(false));
    // The stopped reply had only an unanswered call, so nothing of it is sent back.
    expect(seen[1]).toEqual([user('one'), user('two')]);
  });

  it('keeps failed replies out of later history', async () => {
    const seen: number[] = [];

    const backend = mockBackend({
      delayMs: 0,
      reply: ({ messages }) => {
        seen.push(messages.length);

        return seen.length === 1 ? [{ type: 'finish', reason: 'error', message: 'Quota' }] : 'ok';
      },
    });

    const { result } = renderHook(() => useChatSession({ backend }));

    act(() => result.current.send('one'));
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.turns[1]).toMatchObject({ error: 'Quota' });
    act(() => result.current.send('two'));
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(seen).toEqual([1, 2]);
  });

  it('answers every call of a finished round when stopped or failing, keeping the state', async () => {
    const seen: ChatMessage[][] = [];

    const backend = mockBackend({
      delayMs: 0,
      reply: ({ messages }) => {
        seen.push(messages);

        return seen.length > 1
          ? 'ok'
          : [
              { type: 'action-call', id: 'a', name: 'first', input: {} },
              { type: 'action-call', id: 'b', name: 'second', input: {} },
              { type: 'finish', reason: 'actions', state: 's' },
            ];
      },
    });

    let release = () => {};

    const executeAction = vi.fn(
      (_name: string, _input: unknown, signal: AbortSignal) =>
        new Promise<never>((_, reject) => {
          release = () => reject(new Error('Executor broke'));
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        }),
    );

    const { result } = renderHook(() => useChatSession({ backend, executeAction }));

    act(() => result.current.send('go'));
    await waitFor(() => expect(executeAction).toHaveBeenCalledTimes(1));
    act(() => result.current.stop());
    await waitFor(() => expect(result.current.pending).toBe(false));

    act(() => result.current.send('again'));
    await waitFor(() => expect(result.current.pending).toBe(false));

    expect(seen[1].slice(1)).toEqual([
      {
        role: 'assistant',
        state: 's',
        parts: [
          { type: 'action-call', id: 'a', name: 'first', input: {} },
          { type: 'action-call', id: 'b', name: 'second', input: {} },
        ],
      },
      {
        role: 'action',
        parts: [
          { type: 'action-result', id: 'a', ok: false, error: 'Stopped by the user before it ran' },
          { type: 'action-result', id: 'b', ok: false, error: 'Stopped by the user before it ran' },
        ],
      },
      user('again'),
    ]);

    // A throwing executor answers the rest with its error; the reply is not marked failed.
    seen.length = 0;
    act(() => result.current.reset());
    act(() => result.current.send('go'));
    await waitFor(() => expect(executeAction).toHaveBeenCalledTimes(2));
    act(() => release());
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.turns.at(-1)?.parts).toEqual([
      { type: 'action-result', id: 'a', ok: false, error: 'Executor broke' },
      { type: 'action-result', id: 'b', ok: false, error: 'Executor broke' },
    ]);
    expect(result.current.turns.some((turn) => turn.error)).toBe(false);
  });

  it('runs actions only after finish with reason actions, and fails a stream without finish', async () => {
    const executeAction = vi.fn();
    let round = 0;

    const backend = mockBackend({
      delayMs: 0,
      reply: () =>
        ++round === 1
          ? [
              { type: 'action-call', id: 'a', name: 'x', input: {} },
              { type: 'finish', reason: 'stop' },
            ]
          : [{ type: 'text-delta', text: 'cut' }],
    });

    const { result } = renderHook(() => useChatSession({ backend, executeAction }));

    act(() => result.current.send('one'));
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(executeAction).not.toHaveBeenCalled();

    act(() => result.current.send('two'));
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.turns.at(-1)).toMatchObject({
      error: 'The assistant reply ended unexpectedly.',
    });
  });

  it('restores a conversation and reports changes', async () => {
    const saved: ChatTurn[] = [
      { id: '1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
      {
        id: '2',
        role: 'assistant',
        parts: [{ type: 'action-call', id: 'c', name: 'x', input: {} }],
        state: 's',
      },
      { id: '3', role: 'user', parts: [{ type: 'text', text: 'and' }] },
      { id: '4', role: 'assistant', parts: [{ type: 'text', text: 'hel' }], streaming: true },
    ];

    const onMessagesChange = vi.fn();

    const { result } = renderHook(() =>
      useChatSession({
        backend: mockBackend({ delayMs: 0 }),
        initialMessages: saved,
        onMessagesChange,
      }),
    );

    expect(result.current.turns[2]).toMatchObject({
      role: 'action',
      parts: [{ type: 'action-result', id: 'c', ok: false }],
    });
    expect(result.current.turns[4]).toMatchObject({ streaming: false, stopped: true });
    act(() => result.current.send('again'));
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(onMessagesChange.mock.lastCall?.[0]).toHaveLength(7);
  });
});

describe('AssistantChat', () => {
  it('sends with Enter and renders Markdown without raw HTML or images', async () => {
    const actor = userEvent.setup();

    render(
      <AssistantChat
        layout="inline"
        suggestions={['Help me']}
        backend={mockBackend({
          delayMs: 0,
          reply: () => '**Bold** <img src=x onerror=alert(1)> ![x](https://example.com/x.png)',
        })}
      />,
    );

    expect(screen.getByRole('button', { name: 'Help me' })).toBeTruthy();
    await actor.type(screen.getByLabelText('Message the assistant'), 'Hi{Enter}');

    expect((await screen.findByText('Bold')).tagName).toBe('STRONG');
    expect(document.querySelector('img')).toBeNull();
    expect((screen.getByLabelText('Message the assistant') as HTMLTextAreaElement).value).toBe('');
  });

  it('renders data parts by name, grouped per reply', async () => {
    const actor = userEvent.setup();

    render(
      <AssistantChat
        layout="inline"
        renderData={{
          source: (values) => (
            <p>Sources: {(values as { title: string }[]).map((v) => v.title).join(', ')}</p>
          ),
        }}
        backend={mockBackend({
          delayMs: 0,
          reply: () => [
            { type: 'text-delta', text: 'See these.' },
            { type: 'data', name: 'source', value: { title: 'Guide' } },
            { type: 'data', name: 'unknown', value: 1 },
            { type: 'data', name: 'source', value: { title: 'FAQ' } },
            { type: 'finish', reason: 'stop' },
          ],
        })}
      />,
    );

    await actor.type(screen.getByLabelText('Message the assistant'), 'Hi{Enter}');
    expect(await screen.findByText('Sources: Guide, FAQ')).toBeTruthy();
  });

  it('opens and closes the floating panel from the launcher', async () => {
    const actor = userEvent.setup();

    render(<AssistantChat backend={mockBackend()} />);

    const launcher = screen.getByRole('button', { name: 'Open assistant' });
    const panel = document.getElementById(launcher.getAttribute('aria-controls')!)!;

    expect(panel.getAttribute('data-state')).toBe('closed');
    await actor.click(launcher);
    expect(panel.getAttribute('data-state')).toBe('open');
    await actor.keyboard('{Escape}');
    expect(panel.getAttribute('data-state')).toBe('closed');
    expect(document.activeElement).toBe(launcher);
  });

  it('reports finished and failed replies', async () => {
    const actor = userEvent.setup();
    const onFinish = vi.fn();
    const onError = vi.fn();

    const backend = mockBackend({
      delayMs: 0,
      reply: ({ messages }) =>
        messageText(messages.at(-1)!) === 'fail'
          ? [{ type: 'finish', reason: 'error', message: 'Boom' }]
          : 'Hi.',
    });

    render(
      <AssistantChat layout="inline" backend={backend} onFinish={onFinish} onError={onError} />,
    );

    const field = screen.getByLabelText('Message the assistant');

    await actor.type(field, 'hello{Enter}');
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(messageText(onFinish.mock.calls[0][0])).toBe('Hi.');

    await actor.type(field, 'fail{Enter}');
    await waitFor(() => expect(onError).toHaveBeenCalledWith('Boom', expect.anything()));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('hides reset and stop when not allowed and limits the input length', async () => {
    const actor = userEvent.setup();

    render(
      <AssistantChat
        layout="inline"
        backend={mockBackend({ delayMs: 50, reply: () => 'Hi.' })}
        allowReset={false}
        allowStop={false}
        maxInputLength={5}
      />,
    );

    const field = screen.getByLabelText('Message the assistant');

    await actor.type(field, 'hello world{Enter}');
    expect(screen.queryByRole('button', { name: 'Stop response' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send message' })).toHaveProperty('disabled', true);
    await screen.findByText('Hi.');
    expect(screen.getByText('hello')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New conversation' })).toBeNull();
  });

  it('places the floating chat and can leave out the launcher', () => {
    const { unmount } = render(<AssistantChat backend={mockBackend()} position="bottom-left" />);

    expect(
      screen.getByRole('button', { name: 'Open assistant' }).getAttribute('data-position'),
    ).toBe('bottom-left');
    unmount();

    render(<AssistantChat backend={mockBackend()} launcher={false} defaultOpen />);
    expect(screen.queryByRole('button', { name: 'Open assistant' })).toBeNull();
    expect(screen.getByLabelText('Message the assistant')).toBeTruthy();
  });

  it('renders custom header, composer and action status slots', async () => {
    const backend = mockBackend({
      delayMs: 0,
      reply: () => [
        { type: 'action-call', id: 'a1', name: 'x.run', input: {} },
        { type: 'finish', reason: 'actions' },
      ],
    });

    render(
      <AssistantChat
        layout="inline"
        backend={backend}
        avatar={<b>AV</b>}
        components={{
          Header: ({ labels, avatar }) => (
            <header>
              {avatar} custom {labels.title}
            </header>
          ),
          Composer: ({ value, onChange, onSubmit, inputRef }) => (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                onSubmit();
              }}
            >
              <input
                aria-label="custom field"
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
              <textarea ref={inputRef} hidden readOnly />
              <button type="submit">go</button>
            </form>
          ),
          ActionStatus: ({ name, status }) => <li>{`${name} is ${status}`}</li>,
        }}
      />,
    );

    const actor = userEvent.setup();

    expect(screen.getByText(/custom Assistant/).textContent).toContain('AV');
    await actor.type(screen.getByLabelText('custom field'), 'hi');
    await actor.click(screen.getByRole('button', { name: 'go' }));
    expect(await screen.findByText('x.run is failed')).toBeTruthy();
  });

  it('passes markdown options and keeps raw HTML out', async () => {
    const actor = userEvent.setup();

    render(
      <AssistantChat
        layout="inline"
        backend={mockBackend({ delayMs: 0, reply: () => '# Title <b>raw</b>' })}
        markdown={{ components: { h1: ({ children }) => <p data-testid="h1">{children}</p> } }}
      />,
    );

    await actor.type(screen.getByLabelText('Message the assistant'), 'hi{Enter}');
    await waitFor(() => expect(screen.getByTestId('h1').textContent).toBe('Title raw'));
    expect(document.querySelector('.ab-chat b')).toBeNull();
  });

  it('names authors, action states and new-tab links for screen readers', async () => {
    const actor = userEvent.setup();

    const backend = mockBackend({
      delayMs: 0,
      reply: () => [
        { type: 'text-delta', text: 'See [docs](https://example.com).' },
        { type: 'action-call', id: 'a1', name: 'x.run', input: {} },
        { type: 'finish', reason: 'actions' },
      ],
    });

    render(<AssistantChat layout="inline" backend={backend} />);

    const field = screen.getByLabelText('Message the assistant');

    expect(field.getAttribute('aria-describedby')).toBeTruthy();
    await actor.type(field, 'hi{Enter}');

    // The reply streams in chunks: wait for its last part before reading the rest.
    await waitFor(() =>
      expect(screen.getByRole('list', { name: 'Actions in the app' }).textContent).toContain(
        'x.run, Failed',
      ),
    );

    const link = screen.getByRole('link');

    expect(link.textContent).toBe('docs (opens in a new tab)');

    expect(link.getAttribute('target')).toBe('_blank');
    expect(screen.getByText('hi').parentElement?.textContent).toBe('You: hi');
    expect(screen.getByRole('list', { name: 'Actions in the app' }).textContent).toContain(
      'x.run, Failed',
    );
    expect(screen.getByRole('log').getAttribute('aria-busy')).toBe('false');
  });

  it('animates only action lines that appear live', () => {
    const initialMessages: ChatTurn[] = [
      { id: 'u', role: 'user', parts: [{ type: 'text', text: 'go' }] },
      {
        id: 'a',
        role: 'assistant',
        parts: [{ type: 'action-call', id: 'old', name: 'x.run', input: {} }],
      },
      {
        id: 'r',
        role: 'action',
        parts: [{ type: 'action-result', id: 'old', ok: true, output: null }],
      },
    ];

    render(
      <AssistantChat layout="inline" backend={mockBackend()} initialMessages={initialMessages} />,
    );

    const line = screen.getByRole('list', { name: 'Actions in the app' }).querySelector('li')!;

    expect(line.hasAttribute('data-live')).toBe(false);
    expect(line.querySelector('.ab-letters')).toBeNull();
    expect(line.textContent).toBe('✓x.run, Done');
  });
});
