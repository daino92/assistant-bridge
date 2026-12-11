import { act, configure, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { AssistantChat, httpSseBackend, mockBackend, useChatSession, type ChatEvent } from '.';

// UI tests type and wait on async replies; keep them stable on a loaded machine.
vi.setConfig({ testTimeout: 15_000 });
configure({ asyncUtilTimeout: 5_000 });

const collect = async (events: AsyncIterable<ChatEvent>) => {
  const list: ChatEvent[] = [];

  for await (const event of events) {
    list.push(event);
  }

  return list;
};

describe('httpSseBackend', () => {
  it('posts the request and parses named events split across chunks', async () => {
    const body =
      'event: text\ndata: {"delta":"Hel"}\n\nevent: te' +
      'xt\r\ndata: {"delta":"lo"}\r\n\r\nevent: ping\ndata: {}\n\n' +
      'event: actions\ndata: {"calls":[{"id":"1","name":"ui.navigate","input":{}}],"continuation":"c1"}\n\n';

    const encoder = new TextEncoder();
    const parts = [body.slice(0, 25), body.slice(25)];

    const fetcher = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              parts.forEach((part) => controller.enqueue(encoder.encode(part)));
              controller.close();
            },
          }),
        ),
    );

    const backend = httpSseBackend({
      url: '/chat',
      headers: { authorization: 'x' },
      fetch: fetcher,
    });

    const events = await collect(
      backend.send({
        messages: [{ role: 'user', content: 'hi' }],
        signal: new AbortController().signal,
      }),
    );

    expect(events).toEqual([
      { type: 'text', delta: 'Hel' },
      { type: 'text', delta: 'lo' },
      {
        type: 'actions',
        calls: [{ id: '1', name: 'ui.navigate', input: {} }],
        continuation: 'c1',
      },
    ]);

    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];

    expect(JSON.parse(init.body as string)).toEqual({
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(new Headers(init.headers).get('authorization')).toBe('x');
  });

  it('rejects a failed response', async () => {
    const backend = httpSseBackend({
      url: '/chat',
      fetch: async () => new Response('no', { status: 500 }),
    });

    await expect(
      collect(backend.send({ messages: [], signal: new AbortController().signal })),
    ).rejects.toThrow('(500)');
  });
});

describe('useChatSession', () => {
  it('runs requested actions and resumes with their results', async () => {
    const rounds: unknown[] = [];

    const backend = mockBackend({
      delayMs: 0,
      reply: (request) => {
        rounds.push(request.actionResults);

        return request.continuation
          ? 'Done.'
          : [
              { type: 'text', delta: 'Opening it.' },
              {
                type: 'actions',
                calls: [
                  { id: 'a', name: 'ui.navigate', input: { path: '/x' } },
                  { id: 'b', name: 'cms.publish', input: {} },
                ],
                continuation: 'next',
              },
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

    const reply = result.current.turns[1];

    expect(reply.content).toBe('Opening it.\n\nDone.');
    expect(reply.actions).toEqual([
      { name: 'ui.navigate', status: 'done' },
      { name: 'cms.publish', status: 'failed', error: 'The user declined this action' },
    ]);
    expect(rounds[1]).toEqual([
      { id: 'a', ok: true, result: { ok: true } },
      { id: 'b', ok: false, error: 'The user declined this action' },
    ]);
  });

  it('refuses a second prompt while answering, and stops on request', async () => {
    const { result } = renderHook(() =>
      useChatSession({ backend: mockBackend({ delayMs: 50, reply: () => 'a b c d e f' }) }),
    );

    act(() => result.current.send('one'));
    expect(() => result.current.send('two')).toThrow('still answering');
    act(() => result.current.stop());
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.turns.at(-1)).toMatchObject({ stopped: true, streaming: false });
  });

  it('turns a backend error into an error turn kept out of later history', async () => {
    const seen: number[] = [];

    const backend = mockBackend({
      delayMs: 0,
      reply: (request) => {
        seen.push(request.messages.length);

        return seen.length === 1 ? [{ type: 'error', message: 'Quota' }] : 'ok';
      },
    });

    const { result } = renderHook(() => useChatSession({ backend }));

    act(() => result.current.send('one'));
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.turns[1]).toMatchObject({ content: 'Quota', error: true });
    act(() => result.current.send('two'));
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(seen).toEqual([1, 2]);
  });
});

describe('AssistantChat', () => {
  it('sends with Enter and renders Markdown without raw HTML or images', async () => {
    const user = userEvent.setup();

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
    await user.type(screen.getByLabelText('Message the assistant'), 'Hi{Enter}');

    expect((await screen.findByText('Bold')).tagName).toBe('STRONG');
    expect(document.querySelector('img')).toBeNull();
    expect((screen.getByLabelText('Message the assistant') as HTMLTextAreaElement).value).toBe('');
  });

  it('opens and closes the floating panel from the launcher', async () => {
    const user = userEvent.setup();

    render(<AssistantChat backend={mockBackend()} />);

    const launcher = screen.getByRole('button', { name: 'Open assistant' });
    const panel = document.getElementById(launcher.getAttribute('aria-controls')!)!;

    expect(panel.getAttribute('data-state')).toBe('closed');
    await user.click(launcher);
    expect(panel.getAttribute('data-state')).toBe('open');
    await user.keyboard('{Escape}');
    expect(panel.getAttribute('data-state')).toBe('closed');
    expect(document.activeElement).toBe(launcher);
  });
});
