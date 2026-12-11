import { StrictMode, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';

import { AssistantChat, mockBackend, type ChatEvent } from '@/chat-ui';
import { connectEmbeddedAssistant } from '@/connections';
import { createIntegration } from '@/create-host-integration';

import '@/chat-ui/styles.css';
import './playground.css';

/** A fake host: two pages and one protected action. */
const integration = createIntegration({
  actions: [
    {
      name: 'cms.publishEntry',
      description: 'Publish the entry “Home”',
      schema: z.object({ id: z.string() }),
      requiresConfirmation: true,
      handler: ({ id }) => ({ published: id }),
    },
  ],
});

const connection = connectEmbeddedAssistant(integration, {});

/** Canned replies, chosen by keywords in the last message. */
const backend = mockBackend({
  delayMs: 25,
  reply: ({ messages, continuation, actionResults }): ChatEvent[] | string => {
    if (continuation) {
      return actionResults?.[0]?.ok
        ? 'Done. The entry is published.'
        : 'Okay, I did not publish it.';
    }

    const text = messages.at(-1)?.content.toLowerCase() ?? '';

    if (text.includes('publish')) {
      return [
        { type: 'text', delta: 'I can publish it once you confirm.' },
        {
          type: 'actions',
          calls: [{ id: '1', name: 'cms.publishEntry', input: { id: 'home' } }],
          continuation: 'resume',
        },
      ];
    }

    if (text.includes('error')) {
      return [{ type: 'error', message: 'The provider is unavailable.' }];
    }

    return 'This is a **mock** reply. Try:\n\n- “publish home” for an action with approval\n- “error” for a failed reply\n\nAnswers stream word by word, so you can press `Stop`. [Docs](https://github.com/daino92/assistant-bridge)';
  },
});

const Playground = () => {
  const [layout, setLayout] = useState<'floating' | 'inline'>('floating');
  const [scheme, setScheme] = useState<'light' | 'dark' | 'auto'>('light');
  const [greek, setGreek] = useState(false);
  const [accent, setAccent] = useState('#2563eb');

  const labels = useMemo(
    () =>
      greek
        ? {
            title: 'Βοηθός',
            placeholder: 'Ρώτα κάτι…',
            emptyTitle: 'Πώς μπορώ να βοηθήσω;',
            disclaimer: 'Οι απαντήσεις μπορεί να είναι λάθος.',
          }
        : { emptyText: 'Ask how to do something in this app.' },
    [greek],
  );

  return (
    <main className={`page page-${scheme}`}>
      <h1>chat-ui playground</h1>
      <p>Dev only. Mock backend, fake host with one protected action.</p>

      <fieldset>
        <label>
          Layout{' '}
          <select value={layout} onChange={(event) => setLayout(event.target.value as never)}>
            <option value="floating">floating</option>
            <option value="inline">inline</option>
          </select>
        </label>
        <label>
          Color scheme{' '}
          <select value={scheme} onChange={(event) => setScheme(event.target.value as never)}>
            <option value="light">light</option>
            <option value="dark">dark</option>
            <option value="auto">auto</option>
          </select>
        </label>
        <label>
          Accent{' '}
          <input type="color" value={accent} onChange={(event) => setAccent(event.target.value)} />
        </label>
        <label>
          <input type="checkbox" checked={greek} onChange={() => setGreek(!greek)} /> Greek labels
        </label>
      </fieldset>

      <fieldset>
        <span>Host commands:</span>
        <button onClick={() => void integration.assistantCommands.askAbout('Publish home')}>
          askAbout(“Publish home”)
        </button>
        <button
          onClick={() => void integration.assistantCommands.prefillAndOpen('Hello from the host')}
        >
          prefillAndOpen
        </button>
        <button onClick={() => void integration.assistantCommands.close()}>close</button>
      </fieldset>

      <div className={layout === 'inline' ? 'inline-slot' : undefined}>
        <AssistantChat
          key={layout}
          layout={layout}
          colorScheme={scheme}
          accentColor={accent}
          bridge={connection.bridge}
          onReady={connection.onReady}
          backend={backend}
          labels={labels}
          suggestions={['Publish home', 'Show me an error', 'What can you do?']}
          actionLabels={{ 'cms.publishEntry': 'Published entry' }}
        />
      </div>
    </main>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Playground />
  </StrictMode>,
);
