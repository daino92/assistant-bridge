import { messageText, mockBackend, type ChatEvent } from '@/chat-ui';

const LONG = `## Publishing, step by step

1. Open the entry and check the **preview**.
2. Choose *Publish* or schedule it.
3. Share the link.

\`\`\`ts
await cms.publish({ id: 'home' });
\`\`\`

> Turn on “markdown components” in Slots to restyle headings and code.`;

const HELP =
  'This is a **mock** reply. Try:\n\n- “publish home” for an action with approval\n- “sources” for app data cards\n- “markdown” for a long formatted answer\n- “error” for a failed reply\n\nAnswers stream word by word, so you can press `Stop`. [Docs](https://github.com/daino92/assistant-bridge)';

/** Canned replies, chosen by keywords in the last message. */
export const createMockBackend = (delayMs: number) =>
  mockBackend({
    delayMs,
    reply: ({ messages }): ChatEvent[] | string => {
      const last = messages.at(-1);

      if (last?.role === 'action') {
        const result = last.parts[0];

        return result?.type === 'action-result' && result.ok
          ? 'Done. The entry is published.'
          : 'Okay, I did not publish it.';
      }

      const text = (last ? messageText(last) : '').toLowerCase();

      if (text.includes('source')) {
        return [
          { type: 'text-delta', text: 'Here is where that comes from.' },
          { type: 'data', name: 'source', value: { title: 'Publishing guide', url: '#guide' } },
          {
            type: 'data',
            name: 'source',
            value: { title: 'Roles and permissions', url: '#roles' },
          },
          { type: 'finish', reason: 'stop' },
        ];
      }

      if (text.includes('publish')) {
        return [
          { type: 'text-delta', text: 'I can publish it once you confirm.' },
          {
            type: 'action-call',
            id: crypto.randomUUID(),
            name: 'cms.publishEntry',
            input: { id: 'home' },
          },
          { type: 'finish', reason: 'actions' },
        ];
      }

      if (text.includes('error')) {
        return [{ type: 'finish', reason: 'error', message: 'The provider is unavailable.' }];
      }

      return text.includes('markdown') ? LONG : HELP;
    },
  });

export const SCENARIOS = [
  ['Action with approval', 'Publish home'],
  ['Data cards', 'Show sources'],
  ['Long Markdown', 'Show markdown'],
  ['Failed reply', 'Show me an error'],
] as const;
