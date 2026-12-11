import { useCallback, useEffect, useRef, useState } from 'react';

import type { ActionExecutionResult } from '@/chat';
import type { HostContext } from '@/contracts/public';

import type { ChatActionCall, ChatActionResult, ChatBackend, ChatMessage } from './backend';

/** A host action a reply ran, and how it ended. */
export interface ChatTurnAction {
  name: string;
  status: 'running' | 'done' | 'failed';
  error?: string;
}

export interface ChatTurn extends ChatMessage {
  id: string;
  /** The reply failed; `content` holds the error message. */
  error?: boolean;
  /** The reply is still arriving. */
  streaming?: boolean;
  /** The user stopped the reply before it finished. */
  stopped?: boolean;
  /** Host actions the reply ran. */
  actions?: ChatTurnAction[];
}

export interface UseChatSessionOptions {
  backend: ChatBackend;
  /** The host context sent with each round. */
  getContext?: () => HostContext | undefined;
  /** Runs a host action; without it, a reply that requests actions ends there. */
  executeAction?: (
    name: string,
    input: unknown,
    signal: AbortSignal,
  ) => Promise<ActionExecutionResult>;
  /** Action rounds allowed in one reply. Default 8. */
  maxActionRounds?: number;
  /** Most recent messages sent to the backend. Default 40. */
  maxMessages?: number;
}

/** Keeps action results small enough for the conversation. */
const compact = (value: unknown): unknown => {
  try {
    const text = JSON.stringify(value ?? null);

    return text.length > 2000 ? text.slice(0, 2000) : JSON.parse(text);
  } catch {
    return null;
  }
};

const errorText = (result: Exclude<ActionExecutionResult, { status: 'succeeded' }>) =>
  result.status === 'rejected'
    ? 'The user declined this action'
    : (result.error.reason?.message ?? result.error.message).slice(0, 500);

/** Conversation state and the reply loop, without UI. */
export const useChatSession = ({
  backend,
  getContext,
  executeAction,
  maxActionRounds = 8,
  maxMessages = 40,
}: UseChatSessionOptions) => {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [pending, setPending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const history = useRef<ChatTurn[]>([]);
  const generation = useRef(0);

  useEffect(() => {
    history.current = turns;
  }, [turns]);

  useEffect(() => () => controller.current?.abort(), []);

  const send = useCallback(
    (content: string) => {
      const text = content.trim();

      if (!text) {
        throw new Error('Enter a message.');
      }

      if (busy.current) {
        throw new Error('The assistant is still answering.');
      }

      busy.current = true;
      setPending(true);

      const userTurn: ChatTurn = { id: crypto.randomUUID(), role: 'user', content: text };
      const replyId = crypto.randomUUID();
      const abort = new AbortController();
      const started = generation.current;

      const messages: ChatMessage[] = [...history.current, userTurn]
        .filter((turn) => !turn.error && turn.content.trim())
        .slice(-maxMessages)
        .map(({ role, content: body }) => ({ role, content: body }));

      controller.current = abort;
      setTurns((current) => [...current, userTurn]);

      // Updates the reply in place; it is appended on first use.
      // A reset abandons the reply: later updates are dropped.
      const updateReply = (change: (turn: ChatTurn) => ChatTurn) =>
        generation.current === started &&
        setTurns((current) => {
          const existing = current.find((turn) => turn.id === replyId);

          const next = change(
            existing ?? { id: replyId, role: 'assistant', content: '', streaming: true },
          );

          return existing
            ? current.map((turn) => (turn.id === replyId ? next : turn))
            : [...current, next];
        });

      const run = async () => {
        let content = '';
        let continuation: unknown;
        let actionResults: ChatActionResult[] | undefined;

        for (let round = 0; ; round++) {
          let calls: ChatActionCall[] | undefined;

          const events = backend.send({
            messages,
            context: getContext?.(),
            continuation,
            actionResults,
            signal: abort.signal,
          });

          // Text of earlier rounds stays; a new round starts a new paragraph.
          if (round > 0 && content) {
            content += '\n\n';
          }

          for await (const event of events) {
            if (event.type === 'text') {
              content += event.delta;
              updateReply((turn) => ({ ...turn, content }));
            } else if (event.type === 'actions') {
              calls = event.calls;
              continuation = event.continuation;
            } else {
              updateReply((turn) => ({
                ...turn,
                content: event.message,
                error: true,
                streaming: false,
              }));

              return;
            }
          }

          content = content.trimEnd();

          if (!calls?.length || !executeAction || round >= maxActionRounds) {
            updateReply((turn) => ({ ...turn, content, streaming: false }));

            return;
          }

          actionResults = [];

          for (const call of calls) {
            abort.signal.throwIfAborted();

            let index = -1;

            updateReply((turn) => {
              const actions = [
                ...(turn.actions ?? []),
                { name: call.name, status: 'running' as const },
              ];

              index = actions.length - 1;

              return { ...turn, actions };
            });

            const settle = (patch: Partial<ChatTurnAction>) =>
              updateReply((turn) => ({
                ...turn,
                actions: (turn.actions ?? []).map((item, at) =>
                  at === index ? { ...item, ...patch } : item,
                ),
              }));

            const outcome = await executeAction(call.name, call.input, abort.signal);

            if (outcome.status === 'succeeded') {
              actionResults.push({ id: call.id, ok: true, result: compact(outcome.data) });
              settle({ status: 'done' });
            } else {
              const error = errorText(outcome);

              actionResults.push({ id: call.id, ok: false, error });
              settle({ status: 'failed', error });
            }
          }

          abort.signal.throwIfAborted();
        }
      };

      void run()
        .catch((cause: unknown) => {
          if (abort.signal.aborted) {
            updateReply((turn) => ({ ...turn, streaming: false, stopped: true }));

            return;
          }

          updateReply((turn) => ({
            ...turn,
            content: cause instanceof Error ? cause.message : 'The assistant request failed.',
            error: true,
            streaming: false,
          }));
        })
        .finally(() => {
          if (controller.current === abort) {
            controller.current = null;
            busy.current = false;
            setPending(false);
          }
        });
    },
    [backend, getContext, executeAction, maxActionRounds, maxMessages],
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  const reset = useCallback(() => {
    generation.current += 1;
    controller.current?.abort();
    controller.current = null;
    busy.current = false;
    history.current = [];
    setPending(false);
    setTurns([]);
  }, []);

  return { turns, pending, send, stop, reset };
};
