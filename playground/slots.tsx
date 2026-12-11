import type { ChatMarkdownOptions } from '@/chat-ui';
import type {
  ActionStatusProps,
  ChatLabels,
  ComposerProps,
  EmptyStateProps,
  HeaderProps,
} from '@/chat-ui';

/** Demo replacements for each slot, deliberately different from the defaults. */
export const DemoHeader = ({ labels, status, avatar, canReset, onReset, onClose }: HeaderProps) => (
  <header className="demo-header">
    <span className="demo-avatar">{avatar}</span>
    <div>
      <strong>{labels.title}</strong>
      {status && <small> · {status}</small>}
    </div>
    {onReset && (
      <button type="button" onClick={onReset} disabled={!canReset}>
        {labels.newConversation}
      </button>
    )}
    {onClose && (
      <button type="button" onClick={onClose} aria-label={labels.closeAssistant}>
        ✕
      </button>
    )}
  </header>
);

export const DemoComposer = ({
  labels,
  value,
  onChange,
  onSubmit,
  onStop,
  pending,
  inputRef,
  maxLength,
}: ComposerProps) => (
  <form
    className="demo-composer"
    onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}
  >
    <textarea
      ref={inputRef}
      rows={2}
      value={value}
      maxLength={maxLength}
      aria-label={labels.messageInput}
      placeholder={labels.placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
    {pending && onStop ? (
      <button type="button" onClick={onStop}>
        {labels.stop}
      </button>
    ) : (
      <button type="submit" disabled={!value.trim() || pending}>
        {labels.send}
      </button>
    )}
  </form>
);

const BADGE = { running: '⏳', done: '🟢', failed: '🔴' } as const;

export const DemoActionStatus = ({ label, status, error }: ActionStatusProps) => (
  <li className="demo-action">
    {BADGE[status]} <b>{label}</b>
    {error && <em> — {error}</em>}
  </li>
);

export const DemoEmptyState = ({ labels, suggestions, onSuggestion }: EmptyStateProps) => (
  <div className="demo-empty">
    <p>👋 {labels.emptyTitle}</p>
    {suggestions.map((suggestion) => (
      <button key={suggestion} type="button" onClick={() => onSuggestion(suggestion)}>
        → {suggestion}
      </button>
    ))}
  </div>
);

export const Sources = ({ values }: { values: unknown[] }) => (
  <div className="playground-sources">
    <strong>Sources</strong>
    {(values as { title: string; url: string }[]).map((source) => (
      <a key={source.url} href={source.url}>
        {source.title}
      </a>
    ))}
  </div>
);

export const DEMO_MARKDOWN: ChatMarkdownOptions = {
  components: {
    h2: ({ children }) => <h2 className="demo-h2">{children}</h2>,
    pre: ({ children }) => <pre className="demo-pre">{children}</pre>,
  },
};

export const GREEK_LABELS: ChatLabels = {
  title: 'Βοηθός',
  placeholder: 'Ρώτα κάτι…',
  emptyTitle: 'Πώς μπορώ να βοηθήσω;',
  emptyText: 'Ρώτα πώς γίνεται κάτι σε αυτή την εφαρμογή.',
  disclaimer: 'Οι απαντήσεις μπορεί να είναι λάθος.',
  newConversation: 'Νέα συζήτηση',
  close: 'Κλείσιμο',
  openAssistant: 'Άνοιγμα βοηθού',
  closeAssistant: 'Κλείσιμο βοηθού',
  send: 'Αποστολή',
  stop: 'Διακοπή απάντησης',
  messageInput: 'Μήνυμα στον βοηθό',
  conversation: 'Συζήτηση',
  thinking: 'Ο βοηθός σκέφτεται',
  stopped: 'Διακόπηκε',
  approve: 'Ναι',
  reject: 'Όχι',
  approval: 'Έγκριση ενέργειας',
  actions: 'Ενέργειες στην εφαρμογή',
  you: 'Εσύ',
  assistant: 'Βοηθός',
  actionRunning: 'Σε εξέλιξη',
  actionDone: 'Ολοκληρώθηκε',
  actionFailed: 'Απέτυχε',
  opensInNewTab: '(ανοίγει σε νέα καρτέλα)',
  approvalNeeded: 'Χρειάζεται η έγκρισή σου',
};
