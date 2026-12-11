/**
 * `assistant-bridge/chat-ui`: a ready React chat on top of `assistant-bridge/chat/react`.
 * Import `assistant-bridge/chat-ui/styles.css` once for the default look.
 */
export {
  AssistantChat,
  ApprovalCard,
  type AssistantChatProps,
  type ApprovalCardProps,
  type EmptyStateProps,
} from './AssistantChat';

export { DEFAULT_CHAT_LABELS, type ChatLabels } from './labels';

export {
  useChatSession,
  type UseChatSessionOptions,
  type ChatTurn,
  type ChatTurnAction,
} from './useChatSession';

export {
  httpSseBackend,
  mockBackend,
  type ChatBackend,
  type ChatBackendRequest,
  type ChatEvent,
  type ChatMessage,
  type ChatActionCall,
  type ChatActionResult,
  type HttpSseBackendOptions,
  type MockBackendOptions,
} from './backend';
