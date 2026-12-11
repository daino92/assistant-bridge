import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';

import { createAssistantActionExecutor, type EmbeddedAssistantOptions } from '@/chat';
import type { ActionPreview } from '@/contracts/public';
import { useAssistantIntegration } from '@/chat/react';

import type { ChatBackend } from './backend';
import { DEFAULT_CHAT_LABELS, type ChatLabels } from './labels';
import { MessageMarkdown, type ChatMarkdownOptions } from './markdown';
import { CloseIcon, ResetIcon, SendIcon, ShieldIcon, SparkleIcon, StopIcon } from './icons';
import { messageText, useChatSession, type ChatTurn } from './useChatSession';

export interface ApprovalCardProps {
  preview: ActionPreview;
  labels: ChatLabels;
  onApprove: () => void;
  onReject: () => void;
}

export interface EmptyStateProps {
  labels: ChatLabels;
  suggestions: string[];
  onSuggestion: (prompt: string) => void;
}

export interface HeaderProps {
  labels: ChatLabels;
  /** Line under the title, if any. */
  status?: string;
  /** The mark before the title: the `avatar` prop or the default icon. */
  avatar: ReactNode;
  /** False while a reply runs. */
  canReset: boolean;
  /** Starts a new conversation; missing without a conversation or when `allowReset` is false. */
  onReset?: () => void;
  /** Closes the floating panel; missing in the inline layout. */
  onClose?: () => void;
}

export interface ComposerProps {
  labels: ChatLabels;
  value: string;
  onChange: (value: string) => void;
  /** Sends the current value; ignored while a reply runs. */
  onSubmit: () => void;
  /** Stops the running reply; missing when `allowStop` is false. */
  onStop?: () => void;
  pending: boolean;
  /**
   * Attach to the text field: host commands focus and prefill it, and Enter sends from it
   * (Shift+Enter adds a line).
   */
  inputRef: RefObject<HTMLTextAreaElement | null>;
  maxLength?: number;
}

export type ActionStatus = 'running' | 'done' | 'failed';

export interface ActionStatusProps {
  labels: ChatLabels;
  /** The action name as the backend sent it. */
  name: string;
  /** Its text from `actionLabels`, or the name. */
  label: string;
  status: ActionStatus;
  /** Why it failed, when the host or the user said so. */
  error?: string;
  /** True for a line that appeared in this visit; false for one restored from history. */
  live: boolean;
}

export interface AssistantChatProps extends Partial<EmbeddedAssistantOptions> {
  backend: ChatBackend;
  /** `floating` (default): a launcher bubble and a panel above it. `inline`: fills its container. */
  layout?: 'floating' | 'inline';
  /** Floating layout only: open state, controlled. */
  open?: boolean;
  /** Floating layout only: initial open state when uncontrolled. */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Text and accessible names; missing keys use the English defaults. */
  labels?: Partial<ChatLabels>;
  /** Line under the title; defaults to the host page title while connected. */
  subtitle?: string;
  suggestions?: string[];
  /** `light` (default), `dark`, or `auto` to follow the operating system. */
  colorScheme?: 'light' | 'dark' | 'auto';
  /** Brand color; hover and soft shades are derived. Same as setting `--ab-accent` in CSS. */
  accentColor?: string;
  /** Text shown for host actions, by action name. */
  actionLabels?: Record<string, string>;
  /**
   * Renders an assistant message. The default renders Markdown without raw HTML or images;
   * model output is untrusted.
   */
  renderMessage?: (turn: ChatTurn) => ReactNode;
  /**
   * Renders `data` parts by name. Each function receives every value of that name in one
   * assistant message, in order, so related items can be grouped. Unknown names are not shown.
   */
  renderData?: Record<string, (values: unknown[], turn: ChatTurn) => ReactNode>;
  /** A conversation to start from, for example one restored from storage. */
  initialMessages?: ChatTurn[];
  /** Called with the whole conversation after every change, for example to store it. */
  onMessagesChange?: (turns: ChatTurn[]) => void;
  /** Markdown settings for the default assistant message: components and plugins. */
  markdown?: ChatMarkdownOptions;
  /** Shown before the title instead of the default icon, for example an image. */
  avatar?: ReactNode;
  components?: {
    ApprovalCard?: ComponentType<ApprovalCardProps>;
    EmptyState?: ComponentType<EmptyStateProps>;
    Header?: ComponentType<HeaderProps>;
    Composer?: ComponentType<ComposerProps>;
    /** One line of the action list under a reply. */
    ActionStatus?: ComponentType<ActionStatusProps>;
  };
  /** Most characters the message field accepts. */
  maxInputLength?: number;
  /** Called once a reply ends without an error, including a reply the user stopped. */
  onFinish?: (turn: ChatTurn) => void;
  /** Called once a reply ends with an error, with the error text and the failed turn. */
  onError?: (error: string, turn: ChatTurn) => void;
  /**
   * Actions that run without the approval card: a list of action names, or a function. Applies
   * only to actions the host marks as needing confirmation; the host still validates each one.
   */
  autoApprove?: string[] | ((name: string, input: unknown) => boolean);
  /** Shows the new-conversation button. Default true. */
  allowReset?: boolean;
  /** Shows the stop button while a reply runs. Default true. */
  allowStop?: boolean;
  /** Floating layout only: the corner of the launcher and panel. Default `bottom-right`. */
  position?: 'bottom-right' | 'bottom-left';
  /**
   * Floating layout only: shows the launcher bubble. Default true. Without it, open the panel
   * with `open` or a bridge command.
   */
  launcher?: boolean;
  className?: string;
}

const ACTION_MARK = { running: '', done: '✓', failed: '✕' } as const;

/** Yes or no for a protected action; nothing runs until the user answers. */
export const ApprovalCard = ({ preview, labels, onApprove, onReject }: ApprovalCardProps) => {
  const card = useRef<HTMLElement>(null);

  // The question must not wait below the fold of a long conversation. Keyboard users already in
  // the chat land on the answer buttons.
  useEffect(() => {
    const element = card.current;

    element?.scrollIntoView?.({ block: 'end', behavior: 'smooth' });

    if (element?.closest('.ab-chat')?.contains(document.activeElement)) {
      element.querySelector('button')?.focus();
    }
  }, []);

  return (
    <section ref={card} className="ab-approval" role="region" aria-label={labels.approval}>
      <header>
        <ShieldIcon size={14} />
        {preview.title}
      </header>
      {!!preview.details.length && (
        <ul>
          {preview.details.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <footer>
        <button type="button" className="ab-button ab-button-primary" onClick={onApprove}>
          {labels.approve}
        </button>
        <button type="button" className="ab-button" onClick={onReject}>
          {labels.reject}
        </button>
      </footer>
    </section>
  );
};

const DefaultEmptyState = ({ labels, suggestions, onSuggestion }: EmptyStateProps) => (
  <div className="ab-empty">
    <h3>{labels.emptyTitle}</h3>
    {labels.emptyText && <p>{labels.emptyText}</p>}
    {!!suggestions.length && (
      <div className="ab-suggestions">
        {suggestions.map((suggestion) => (
          <button key={suggestion} type="button" onClick={() => onSuggestion(suggestion)}>
            {suggestion}
          </button>
        ))}
      </div>
    )}
  </div>
);

const DefaultHeader = ({ labels, status, avatar, canReset, onReset, onClose }: HeaderProps) => (
  <header className="ab-header">
    <span className="ab-mark" aria-hidden="true">
      {avatar}
    </span>
    <div>
      <h2>{labels.title}</h2>
      {status && <span className="ab-status">{status}</span>}
    </div>
    <div className="ab-header-actions">
      {onReset && (
        <button
          type="button"
          className="ab-icon-button"
          title={labels.newConversation}
          aria-label={labels.newConversation}
          onClick={onReset}
          disabled={!canReset}
        >
          <ResetIcon />
        </button>
      )}
      {onClose && (
        <button
          type="button"
          className="ab-icon-button"
          title={labels.close}
          aria-label={labels.closeAssistant}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      )}
    </div>
  </header>
);

const DefaultComposer = ({
  labels,
  value,
  onChange,
  onSubmit,
  onStop,
  pending,
  inputRef,
  maxLength,
}: ComposerProps) => {
  const hint = useId();

  return (
    <form
      className="ab-composer"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="ab-field">
        <textarea
          ref={inputRef}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={labels.placeholder}
          aria-label={labels.messageInput}
          aria-describedby={labels.disclaimer ? hint : undefined}
          maxLength={maxLength}
        />
        {pending && onStop ? (
          <button type="button" className="ab-send" aria-label={labels.stop} onClick={onStop}>
            <StopIcon />
          </button>
        ) : (
          <button
            type="submit"
            className="ab-send"
            aria-label={labels.send}
            disabled={!value.trim() || pending}
          >
            <SendIcon />
          </button>
        )}
      </div>
      {labels.disclaimer && <small id={hint}>{labels.disclaimer}</small>}
    </form>
  );
};

const STATUS_LABEL = {
  running: 'actionRunning',
  done: 'actionDone',
  failed: 'actionFailed',
} as const satisfies Record<ActionStatus, keyof ChatLabels>;

/** Each letter fades in and bounces after the one before; the whole text stays for readers. */
const Letters = ({ text }: { text: string }) => (
  <>
    <span className="ab-letters" aria-hidden="true">
      {Array.from(text).map((letter, index) => (
        <span key={index} style={{ '--_i': Math.min(index, 30) } as CSSProperties}>
          {letter}
        </span>
      ))}
    </span>
    <span className="ab-sr-only">{text}</span>
  </>
);

const DefaultActionStatus = ({ labels, label, status, error, live }: ActionStatusProps) => (
  <li className={`ab-action ab-action-${status}`} data-live={live || undefined}>
    <span className="ab-action-mark" aria-hidden="true">
      {ACTION_MARK[status]}
    </span>
    {live ? <Letters text={label} /> : label}
    <span className="ab-sr-only">, {labels[STATUS_LABEL[status]]}</span>
    {error ? `: ${error}` : ''}
  </li>
);

/** A ready chat connected to the host through the bridge. */
export const AssistantChat = ({
  bridge,
  onReady,
  backend,
  layout = 'floating',
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  labels: labelOverrides,
  subtitle,
  suggestions = [],
  colorScheme = 'light',
  accentColor,
  actionLabels = {},
  renderMessage,
  renderData = {},
  initialMessages,
  onMessagesChange,
  components = {},
  markdown,
  avatar,
  maxInputLength,
  onFinish,
  onError,
  autoApprove,
  allowReset = true,
  allowStop = true,
  position = 'bottom-right',
  launcher: showLauncher = true,
  className,
}: AssistantChatProps) => {
  const floating = layout === 'floating';

  const style = accentColor ? ({ '--ab-accent': accentColor } as CSSProperties) : undefined;

  const labels = useMemo(() => ({ ...DEFAULT_CHAT_LABELS, ...labelOverrides }), [labelOverrides]);

  const panelId = useId();
  const [openState, setOpenState] = useState(defaultOpen);
  const open = !floating || (openProp ?? openState);
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const sendRef = useRef<(text: string) => void>(() => undefined);

  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );

  const commands = useMemo(
    () => ({
      // An inline chat is always open: both answer as done, so askAbout and prefillAndOpen work.
      onOpen: () => floating && setOpen(true),
      onClose: () => floating && setOpen(false),
      onFocus: () => input.current?.focus(),
      onPrefill: (text: string) => {
        setDraft(text);
        input.current?.focus();
      },
      onSubmit: (prompt: string) => {
        if (floating) {
          setOpen(true);
        }

        sendRef.current(prompt);
      },
    }),
    [floating, setOpen],
  );

  const integration = useAssistantIntegration({ bridge, onReady, commands });
  const { bridge: connected, requestConfirmation } = integration;

  const getContext = useCallback(() => connected?.getContext(), [connected]);

  // Runs on the reply's signal, so Stop also cancels a pending approval and the rest of the batch.
  const autoApproveRef = useRef(autoApprove);

  useEffect(() => {
    autoApproveRef.current = autoApprove;
  }, [autoApprove]);

  const confirm = useCallback<typeof requestConfirmation>(
    (request, signal) => {
      const rule = autoApproveRef.current;

      const approved =
        typeof rule === 'function'
          ? rule(request.name, request.args)
          : (rule?.includes(request.name) ?? false);

      return approved ? Promise.resolve(true) : requestConfirmation(request, signal);
    },
    [requestConfirmation],
  );

  const executeAction = useCallback(
    (name: string, input: unknown, signal: AbortSignal) =>
      createAssistantActionExecutor(connected!, {
        requestConfirmation: confirm,
        signal,
      }).executeActionResult(name, input),
    [connected, confirm],
  );

  // Calls of a restored conversation appear without animation.
  const restoredCalls = useRef<Set<string> | null>(null);

  restoredCalls.current ??= new Set(
    (initialMessages ?? []).flatMap((turn) =>
      turn.parts.flatMap((part) => (part.type === 'action-call' ? [part.id] : [])),
    ),
  );

  const session = useChatSession({
    backend,
    getContext,
    executeAction: connected ? executeAction : undefined,
    initialMessages,
    onMessagesChange,
    onFinish,
    onError,
  });

  // Action results by call id, for the status line under each reply.
  const results = useMemo(
    () =>
      new Map(
        session.turns.flatMap((turn) =>
          turn.parts.flatMap((part) =>
            part.type === 'action-result' ? [[part.id, part] as const] : [],
          ),
        ),
      ),
    [session.turns],
  );

  useEffect(() => {
    sendRef.current = session.send;
  }, [session.send]);

  useEffect(() => {
    if (open && floating) {
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== launcher.current
      ) {
        previousFocus.current = document.activeElement;
      }

      input.current?.focus();
    }
  }, [open, floating]);

  useEffect(() => {
    log.current?.scrollTo?.({ top: log.current.scrollHeight });
  }, [session.turns, session.pending]);

  const submit = useCallback(() => {
    // While a reply is running the text stays, so nothing the user typed is lost.
    if (!draft.trim() || session.pending) {
      return;
    }

    session.send(draft);
    setDraft('');
  }, [draft, session]);

  const close = useCallback(() => {
    setOpen(false);
    (launcher.current ?? previousFocus.current)?.focus();
  }, [setOpen]);

  const handleKeys = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Escape' && floating) {
        close();
      }

      if (event.key === 'Enter' && !event.shiftKey && event.target === input.current) {
        event.preventDefault();
        submit();
      }
    },
    [close, floating, submit],
  );

  const ask = useCallback(
    (prompt: string) => {
      if (!session.pending) {
        session.send(prompt);
      }
    },
    [session],
  );

  const Approval = components.ApprovalCard ?? ApprovalCard;
  const Header = components.Header ?? DefaultHeader;
  const Composer = components.Composer ?? DefaultComposer;
  const ActionLine = components.ActionStatus ?? DefaultActionStatus;
  const restored = restoredCalls.current;
  const confirmation = integration.confirmation;

  const preview = confirmation
    ? (confirmation.preview ?? { title: confirmation.description, details: [] })
    : undefined;

  const status =
    subtitle ?? (integration.isConnected ? integration.context?.page.title : undefined);

  const streamingText = session.turns.some((turn) => turn.streaming && messageText(turn));

  const panel = (
    <aside
      id={panelId}
      className={['ab-chat', `ab-chat-${layout}`, className].filter(Boolean).join(' ')}
      data-state={open ? 'open' : 'closed'}
      data-color-scheme={colorScheme}
      data-position={floating ? position : undefined}
      style={style}
      inert={!open}
      aria-label={labels.title}
      onKeyDown={handleKeys}
    >
      <Header
        labels={labels}
        status={status}
        avatar={avatar ?? <SparkleIcon />}
        canReset={!session.pending}
        onReset={allowReset && session.turns.length > 0 ? session.reset : undefined}
        onClose={floating ? close : undefined}
      />

      <div
        ref={log}
        className="ab-log"
        role="log"
        aria-live="polite"
        aria-busy={streamingText}
        aria-label={labels.conversation}
      >
        {!session.turns.length &&
          (components.EmptyState ? (
            <components.EmptyState labels={labels} suggestions={suggestions} onSuggestion={ask} />
          ) : (
            <DefaultEmptyState labels={labels} suggestions={suggestions} onSuggestion={ask} />
          ))}
        {session.turns.map((turn) => {
          if (turn.role === 'action') {
            return null;
          }

          const text = messageText(turn);
          const calls = turn.parts.flatMap((part) => (part.type === 'action-call' ? [part] : []));
          const data = new Map<string, unknown[]>();

          for (const part of turn.parts) {
            if (part.type === 'data' && renderData[part.name]) {
              data.set(part.name, [...(data.get(part.name) ?? []), part.value]);
            }
          }

          return (
            <div key={turn.id} style={{ display: 'contents' }}>
              {(text || turn.error || turn.stopped) && (
                <div
                  className={['ab-bubble', `ab-${turn.role}`, turn.error && 'ab-error']
                    .filter(Boolean)
                    .join(' ')}
                  role={turn.error ? 'alert' : undefined}
                >
                  <span className="ab-sr-only">
                    {turn.role === 'user' ? labels.you : labels.assistant}:{' '}
                  </span>
                  {turn.error ??
                    (turn.role === 'assistant'
                      ? (renderMessage?.(turn) ?? (
                          <MessageMarkdown
                            content={text}
                            options={markdown}
                            newTabLabel={labels.opensInNewTab}
                          />
                        ))
                      : text)}
                  {turn.stopped && <em className="ab-stopped">{labels.stopped}</em>}
                </div>
              )}
              {!!calls.length && (
                <ul className="ab-actions" aria-label={labels.actions}>
                  {calls.map((call) => {
                    const result = results.get(call.id);

                    // Without a result and without a running reply, the call never ran.
                    const status = result
                      ? result.ok
                        ? 'done'
                        : 'failed'
                      : session.pending
                        ? 'running'
                        : 'failed';

                    return (
                      <ActionLine
                        key={call.id}
                        labels={labels}
                        name={call.name}
                        label={actionLabels[call.name] ?? call.name}
                        status={status}
                        error={result && !result.ok ? result.error : undefined}
                        live={!restored.has(call.id)}
                      />
                    );
                  })}
                </ul>
              )}
              {[...data].map(([name, values]) => (
                <div key={name} className="ab-data">
                  {renderData[name](values, turn)}
                </div>
              ))}
            </div>
          );
        })}
        {preview && (
          <Approval
            preview={preview}
            labels={labels}
            onApprove={integration.approve}
            onReject={integration.reject}
          />
        )}
        {session.pending && !confirmation && !streamingText && (
          <div className="ab-thinking" role="status">
            <span aria-hidden="true" />
            <span aria-hidden="true" />
            <span aria-hidden="true" />
            <span className="ab-sr-only">{labels.thinking}</span>
          </div>
        )}
      </div>

      <Composer
        labels={labels}
        value={draft}
        onChange={setDraft}
        onSubmit={submit}
        onStop={allowStop ? session.stop : undefined}
        pending={session.pending}
        inputRef={input}
        maxLength={maxInputLength}
      />
      <div className="ab-sr-only" role="status">
        {preview ? labels.approvalNeeded : ''}
      </div>
    </aside>
  );

  if (!floating || !showLauncher) {
    return panel;
  }

  return (
    <>
      {panel}
      <button
        ref={launcher}
        type="button"
        className="ab-launcher"
        data-color-scheme={colorScheme}
        data-position={position}
        style={style}
        onClick={() => setOpen(!open)}
        aria-label={open ? labels.closeAssistant : labels.openAssistant}
        aria-controls={panelId}
        aria-expanded={open}
      >
        <span className="ab-launcher-icon ab-launcher-open" aria-hidden="true">
          <SparkleIcon size={20} />
        </span>
        <span className="ab-launcher-icon ab-launcher-close" aria-hidden="true">
          <CloseIcon size={20} />
        </span>
      </button>
    </>
  );
};
