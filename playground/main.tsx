import { StrictMode, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';

import { AssistantChat, type AssistantChatProps, type ChatTurn } from '@/chat-ui';
import { connectEmbeddedAssistant } from '@/connections';
import { createIntegration } from '@/create-host-integration';

import { toCode } from './code';
import { Color, Group, Range, Segmented, Switch, Text, type Setter } from './controls';
import { DEFAULTS, readUrl, writeUrl } from './config';
import { createMockBackend, SCENARIOS } from './mock';
import {
  DEMO_MARKDOWN,
  DemoActionStatus,
  DemoComposer,
  DemoEmptyState,
  DemoHeader,
  GREEK_LABELS,
  Sources,
} from './slots';

import '@/chat-ui/styles.css';
import './playground.css';

/** A fake host with one protected action. */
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

const STORAGE_KEY = 'chat-ui-playground';

const saved = (): ChatTurn[] | undefined => {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
};

interface LogEntry {
  id: number;
  name: string;
  detail: string;
}

let logId = 0;

const Playground = () => {
  const [config, setConfig] = useState(readUrl);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [mount, setMount] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => writeUrl(config), [config]);

  const set: Setter = useCallback(
    (key, value) => setConfig((old) => ({ ...old, [key]: value })),
    [],
  );

  const field = { config, set };

  const record = useCallback((name: string, detail = '') => {
    setLog((old) => {
      // Streaming changes the messages many times a second: keep one line for a run of them.
      if (old[0]?.name === name && name === 'onMessagesChange') {
        return [{ ...old[0], detail }, ...old.slice(1)];
      }

      return [{ id: ++logId, name, detail }, ...old].slice(0, 40);
    });
  }, []);

  const backend = useMemo(() => createMockBackend(config.delayMs), [config.delayMs]);

  const tokens = {
    '--ab-radius': `${config.radius}px`,
    '--ab-font-size': `${config.fontSize}px`,
    '--ab-panel-width': `${config.panelWidth}px`,
    '--ab-panel-height': `${config.panelHeight}px`,
    '--ab-offset': `${config.offset}px`,
    ...(config.surface ? { '--ab-surface': config.surface } : {}),
    ...(config.bubbleUser ? { '--ab-bubble-user': config.bubbleUser } : {}),
    ...(config.success ? { '--ab-success': config.success } : {}),
  } as CSSProperties;

  const labels = useMemo(
    () => ({
      ...(config.lang === 'el'
        ? GREEK_LABELS
        : { emptyText: 'Ask how to do something in this app.' }),
      ...(config.title ? { title: config.title } : {}),
    }),
    [config.lang, config.title],
  );

  const props: AssistantChatProps = {
    bridge: connection.bridge,
    onReady: connection.onReady,
    backend,
    layout: config.layout,
    position: config.position,
    launcher: config.launcher,
    defaultOpen: config.defaultOpen,
    colorScheme: config.colorScheme,
    accentColor: config.accent,
    allowReset: config.allowReset,
    allowStop: config.allowStop,
    maxInputLength: config.maxInputLength || undefined,
    autoApprove: config.autoApprove ? ['cms.publishEntry'] : undefined,
    subtitle: config.subtitle || undefined,
    labels,
    suggestions: config.suggestions ? SCENARIOS.map(([, prompt]) => prompt) : [],
    renderData: config.renderData ? { source: (values) => <Sources values={values} /> } : {},
    markdown: config.markdownComponents ? DEMO_MARKDOWN : undefined,
    avatar: config.avatar ? <span className="demo-logo">AB</span> : undefined,
    components: {
      ...(config.header ? { Header: DemoHeader } : {}),
      ...(config.composer ? { Composer: DemoComposer } : {}),
      ...(config.actionStatus ? { ActionStatus: DemoActionStatus } : {}),
      ...(config.emptyState ? { EmptyState: DemoEmptyState } : {}),
    },
    actionLabels: {
      'cms.publishEntry': config.lang === 'el' ? 'Δημοσιεύτηκε η καταχώριση' : 'Published entry',
    },
    initialMessages: saved(),
    onMessagesChange: (turns) => {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(turns));
      record('onMessagesChange', `${turns.length} messages`);
    },
    onFinish: (turn) => record('onFinish', turn.stopped ? 'stopped' : 'stop'),
    onError: (error) => record('onError', error),
    onOpenChange: (open) => record('onOpenChange', String(open)),
  };

  // Settings read only on mount remount the chat.
  const key = [config.layout, config.launcher, config.defaultOpen, mount].join('-');
  const code = toCode(config);
  const dark = config.colorScheme === 'dark';

  return (
    <div className={`playground${dark ? ' playground-dark' : ''}`}>
      <aside className="sidebar">
        <header className="sidebar-head">
          <div>
            <h1>chat-ui playground</h1>
            <p>Settings live in the URL</p>
          </div>
          <div className="row">
            <button type="button" className="ghost" onClick={() => setConfig(DEFAULTS)}>
              Reset all
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                sessionStorage.removeItem(STORAGE_KEY);
                setMount((value) => value + 1);
              }}
            >
              Clear chat
            </button>
          </div>
        </header>

        <div className="sidebar-body">
          <Group
            title="Layout"
            config={config}
            keys={['layout', 'position', 'launcher', 'defaultOpen', 'inlineWidth', 'inlineHeight']}
          >
            <Segmented {...field} name="layout" options={['floating', 'inline']} />
            {config.layout === 'floating' ? (
              <>
                <Segmented {...field} name="position" options={['bottom-right', 'bottom-left']} />
                <Switch
                  {...field}
                  name="launcher"
                  hint="Without it, open the chat with host commands"
                />
                <Switch {...field} name="defaultOpen" />
              </>
            ) : (
              <>
                <Range {...field} name="inlineWidth" label="container width" min={280} max={720} />
                <Range
                  {...field}
                  name="inlineHeight"
                  label="container height"
                  min={320}
                  max={900}
                />
              </>
            )}
          </Group>

          <Group
            title="Theme"
            config={config}
            keys={[
              'colorScheme',
              'accent',
              'radius',
              'fontSize',
              'panelWidth',
              'panelHeight',
              'offset',
              'surface',
              'bubbleUser',
              'success',
            ]}
          >
            <Segmented {...field} name="colorScheme" options={['light', 'dark', 'auto']} />
            <div className="grid-2">
              <Color {...field} name="accent" label="accentColor" />
              <Color {...field} name="success" label="--ab-success" />
              <Color {...field} name="surface" label="--ab-surface" />
              <Color {...field} name="bubbleUser" label="--ab-bubble-user" />
            </div>
            <Range {...field} name="radius" label="--ab-radius" min={0} max={28} />
            <Range {...field} name="fontSize" label="--ab-font-size" min={11} max={18} step={0.5} />
            {config.layout === 'floating' && (
              <>
                <Range {...field} name="panelWidth" label="--ab-panel-width" min={300} max={640} />
                <Range
                  {...field}
                  name="panelHeight"
                  label="--ab-panel-height"
                  min={360}
                  max={900}
                />
                <Range {...field} name="offset" label="--ab-offset" min={0} max={64} />
              </>
            )}
          </Group>

          <Group
            title="Behaviour"
            config={config}
            keys={['allowReset', 'allowStop', 'autoApprove', 'suggestions', 'maxInputLength']}
          >
            <Switch {...field} name="allowReset" />
            <Switch {...field} name="allowStop" />
            <Switch
              {...field}
              name="autoApprove"
              hint="Runs cms.publishEntry without the approval card"
            />
            <Switch {...field} name="suggestions" />
            <Text {...field} name="maxInputLength" placeholder="no limit" />
          </Group>

          <Group title="Texts" config={config} keys={['lang', 'title', 'subtitle']}>
            <Segmented {...field} name="lang" label="labels" options={['en', 'el']} />
            <Text {...field} name="title" label="labels.title" />
            <Text {...field} name="subtitle" placeholder="host page title" />
          </Group>

          <Group
            title="Slots"
            config={config}
            keys={[
              'header',
              'composer',
              'actionStatus',
              'emptyState',
              'avatar',
              'renderData',
              'markdownComponents',
            ]}
          >
            <Switch {...field} name="header" label="components.Header" />
            <Switch {...field} name="composer" label="components.Composer" />
            <Switch {...field} name="actionStatus" label="components.ActionStatus" />
            <Switch {...field} name="emptyState" label="components.EmptyState" />
            <Switch {...field} name="avatar" />
            <Switch {...field} name="renderData" label="renderData (sources)" />
            <Switch {...field} name="markdownComponents" label="markdown components" />
          </Group>

          <Group title="Try it" config={config} keys={['delayMs']}>
            <Range
              {...field}
              name="delayMs"
              label="mock delay per word"
              min={0}
              max={200}
              unit="ms"
            />
            <div className="chips">
              {SCENARIOS.map(([label, prompt]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => void integration.assistantCommands.askAbout(prompt)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="chips">
              <button type="button" onClick={() => void integration.assistantCommands.open()}>
                open()
              </button>
              <button type="button" onClick={() => void integration.assistantCommands.close()}>
                close()
              </button>
              <button
                type="button"
                onClick={() =>
                  void integration.assistantCommands.prefillAndOpen('Hello from the host')
                }
              >
                prefillAndOpen()
              </button>
            </div>
          </Group>

          <Group title="Events" open={false}>
            <ol className="events">
              {log.map((entry) => (
                <li key={entry.id}>
                  <code>{entry.name}</code> {entry.detail}
                </li>
              ))}
              {!log.length && <li className="muted">Nothing yet</li>}
            </ol>
            {!!log.length && (
              <button type="button" className="ghost" onClick={() => setLog([])}>
                Clear
              </button>
            )}
          </Group>

          <Group title="Code" open={false}>
            <div className="code-box">
              <pre className="code">{code}</pre>
              <button
                type="button"
                className="copy"
                onClick={() => {
                  void navigator.clipboard.writeText(code).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </Group>
        </div>
      </aside>

      <main className="stage" style={tokens}>
        {config.layout === 'inline' ? (
          <div
            className="inline-slot"
            style={{ width: config.inlineWidth, height: config.inlineHeight }}
          >
            <AssistantChat key={key} {...props} />
          </div>
        ) : (
          <>
            <p className="muted">
              The floating chat sits in the corner.
              {!config.launcher && ' Without a launcher, open it with the host commands.'}
            </p>
            <AssistantChat key={key} {...props} />
          </>
        )}
      </main>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Playground />
  </StrictMode>,
);
