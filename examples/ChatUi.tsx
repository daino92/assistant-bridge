import type { EmbeddedAssistantOptions } from 'assistant-bridge/chat';
import { AssistantChat, httpSseBackend } from 'assistant-bridge/chat-ui';
import 'assistant-bridge/chat-ui/styles.css';

// The server streams `text`, `actions` and `error` events; see docs/chat-ui.md.
const backend = httpSseBackend({ url: '/api/assistant/chat', credentials: 'include' });

// The module a federation host loads, or the component a same-window host renders.
const Chat = ({ bridge, onReady }: Partial<EmbeddedAssistantOptions>) => (
  <AssistantChat
    bridge={bridge}
    onReady={onReady}
    backend={backend}
    suggestions={['How do I publish a translation?', 'What is a Reference?']}
    labels={{ emptyText: 'Ask how to do something in this app.' }}
    actionLabels={{ 'ui.navigate': 'Opened page' }}
  />
);

export default Chat;
