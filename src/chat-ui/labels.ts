/** Every visible string and accessible name of the chat. */
export interface ChatLabels {
  title: string;
  placeholder: string;
  emptyTitle: string;
  emptyText: string;
  /** Small print under the composer; empty hides it. */
  disclaimer: string;
  newConversation: string;
  close: string;
  openAssistant: string;
  closeAssistant: string;
  send: string;
  stop: string;
  messageInput: string;
  conversation: string;
  thinking: string;
  stopped: string;
  approve: string;
  reject: string;
  approval: string;
  actions: string;
  /** Screen-reader prefix of the user's messages. */
  you: string;
  /** Screen-reader prefix of assistant messages. */
  assistant: string;
  actionRunning: string;
  actionDone: string;
  actionFailed: string;
  /** Screen-reader note after links that open in a new tab. */
  opensInNewTab: string;
  /** Announced when an approval is needed. */
  approvalNeeded: string;
}

export const DEFAULT_CHAT_LABELS: ChatLabels = {
  title: 'Assistant',
  placeholder: 'Ask the assistant…',
  emptyTitle: 'How can I help?',
  emptyText: '',
  disclaimer: 'Answers can be wrong.',
  newConversation: 'New conversation',
  close: 'Close',
  openAssistant: 'Open assistant',
  closeAssistant: 'Close assistant',
  send: 'Send message',
  stop: 'Stop response',
  messageInput: 'Message the assistant',
  conversation: 'Conversation',
  thinking: 'Assistant is thinking',
  stopped: 'Stopped',
  approve: 'Yes',
  reject: 'No',
  approval: 'Action approval',
  actions: 'Actions in the app',
  you: 'You',
  assistant: 'Assistant',
  actionRunning: 'Running',
  actionDone: 'Done',
  actionFailed: 'Failed',
  opensInNewTab: '(opens in a new tab)',
  approvalNeeded: 'Your approval is needed',
};
