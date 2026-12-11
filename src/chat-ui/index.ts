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
  messageText,
  type UseChatSessionOptions,
  type ChatTurn,
} from './useChatSession';

export {
  httpBackend,
  mockBackend,
  CHAT_PROTOCOL_VERSION,
  type ChatBackend,
  type ChatBackendRequest,
  type ChatEvent,
  type ChatFinishReason,
  type ChatMessage,
  type ChatPart,
  type HttpBackendOptions,
  type MockBackendOptions,
} from './backend';
