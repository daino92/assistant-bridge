import { useCallback, useEffect, useRef, useState } from 'react';

import type { ActionExecutionResult } from '@/chat';
import type { HostContext } from '@/contracts/public';

import type { ChatBackend, ChatEvent, ChatMessage, ChatPart } from './backend';

/** A message as the chat keeps it: the wire message plus display state. Serializable. */
export interface ChatTurn extends ChatMessage {
  id: string;
  /** The reply failed with this message; failed turns are not sent back to the backend. */
  error?: string;
  /** The reply is still arriving. */
  streaming?: boolean;
  /** The user stopped the reply before it finished. */
  stopped?: boolean;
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
  /** A conversation to start from, for example one restored from storage. */
  initialMessages?: ChatTurn[];
  /** Called with the whole conversation after every change, for example to store it. */
  onMessagesChange?: (turns: ChatTurn[]) => void;
  /** Action rounds allowed in one reply. Default 8. */
  maxActionRounds?: number;
  /** Most recent messages sent to the backend. Default 40. */
  maxMessages?: number;
  /** Called once a reply ends without an error, including a reply the user stopped. */
  onFinish?: (turn: ChatTurn) => void;
  /** Called once a reply ends with an error, with the error text and the failed turn. */
  onError?: (error: string, turn: ChatTurn) => void;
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

/** The text of a message: its text parts, one paragraph each. */
export const messageText = (message: Pick<ChatMessage, 'parts'>) =>
  message.parts
    .flatMap((part) => (part.type === 'text' && part.text ? [part.text] : []))
    .join('\n\n');

const STOPPED = 'Stopped by the user before it ran';
const NOT_RUN = 'Not run';

type ActionCall = Extract<ChatPart, { type: 'action-call' }>;

const callsOf = (turn: Pick<ChatMessage, 'parts'> | undefined) =>
  (turn?.parts ?? []).filter((part): part is ActionCall => part.type === 'action-call');

const notRun = (call: ActionCall, error: string): ChatPart => ({
  type: 'action-result',
  id: call.id,
  ok: false,
  error,
});

/**
 * What the backend receives, always with matching calls and results: no failed turns; an
 * assistant message with an unanswered call (a reply cut before `finish`) loses its calls and its
 * `state`; results without a sent call are dropped. The history starts with a user message.
 */
const toHistory = (turns: ChatTurn[], maxMessages: number): ChatMessage[] => {
  const kept = turns.filter((turn) => !turn.error);

  const answered = new Set(
    kept.flatMap((turn) =>
      turn.parts.flatMap((part) => (part.type === 'action-result' ? [part.id] : [])),
    ),
  );

  const sent = new Set<string>();

  const messages = kept
    .map(({ role, parts, state }): ChatMessage => {
      const complete = callsOf({ parts }).every((call) => answered.has(call.id));

      const own = parts.filter((part) => {
        if (part.type === 'action-call') {
          if (complete) {
            sent.add(part.id);
          }

          return complete;
        }

        return part.type !== 'action-result' || sent.has(part.id);
      });

      return { role, parts: own, ...(complete && state !== undefined ? { state } : {}) };
    })
    .filter((message) => message.parts.length || message.state !== undefined)
    .slice(-maxMessages);

  const start = messages.findIndex((message) => message.role === 'user');

  return start === -1 ? [] : messages.slice(start);
};

/**
 * A stored conversation may end mid-reply: a streaming turn becomes stopped, and calls of a
 * finished round that never got results are answered as stopped.
 */
const restore = (turns: ChatTurn[] = []): ChatTurn[] => {
  const answered = new Set(
    turns.flatMap((turn) =>
      turn.parts.flatMap((part) => (part.type === 'action-result' ? [part.id] : [])),
    ),
  );

  return turns.flatMap((turn): ChatTurn[] => {
    if (turn.streaming) {
      return [{ ...turn, streaming: false, stopped: true }];
    }

    const open = turn.error ? [] : callsOf(turn).filter((call) => !answered.has(call.id));

    return open.length
      ? [
          turn,
          {
            id: `${turn.id}-stopped`,
            role: 'action',
            parts: open.map((call) => notRun(call, STOPPED)),
          },
        ]
      : [turn];
  });
};

/** Conversation state and the reply loop, without UI. */
export const useChatSession = ({
  backend,
  getContext,
  executeAction,
  initialMessages,
  onMessagesChange,
  maxActionRounds = 8,
  maxMessages = 40,
  onFinish,
  onError,
}: UseChatSessionOptions) => {
  const [turns, setTurns] = useState<ChatTurn[]>(() => restore(initialMessages));
  const [pending, setPending] = useState(false);
  const current = useRef(turns);
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const generation = useRef(0);
  const changed = useRef(onMessagesChange);
  const ended = useRef({ onFinish, onError });

  useEffect(() => {
    changed.current = onMessagesChange;
    ended.current = { onFinish, onError };
  }, [onMessagesChange, onFinish, onError]);

  useEffect(() => {
    changed.current?.(turns);
  }, [turns]);

  useEffect(() => () => controller.current?.abort(), []);

  const commit = useCallback((next: ChatTurn[]) => {
    current.current = next;
    setTurns(next);
  }, []);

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

      const abort = new AbortController();
      const started = generation.current;
      let replyId = '';

      controller.current = abort;

      // A reset abandons the reply: later updates are dropped.
      const append = (turn: ChatTurn) => {
        if (generation.current === started) {
          commit([...current.current, turn]);
        }
      };

      const update = (id: string, change: (turn: ChatTurn) => ChatTurn) => {
        if (generation.current === started) {
          commit(current.current.map((turn) => (turn.id === id ? change(turn) : turn)));
        }
      };

      const addPart = (id: string, part: ChatPart) =>
        update(id, (turn) => {
          const last = turn.parts.at(-1);

          // Consecutive text deltas extend one text part.
          if (part.type === 'text' && last?.type === 'text') {
            return {
              ...turn,
              parts: [...turn.parts.slice(0, -1), { type: 'text', text: last.text + part.text }],
            };
          }

          return { ...turn, parts: [...turn.parts, part] };
        });

      append({ id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text }] });

      const run = async () => {
        for (let round = 0; ; round++) {
          replyId = crypto.randomUUID();
          append({ id: replyId, role: 'assistant', parts: [], streaming: true });

          const events = backend.send({
            messages: toHistory(current.current, maxMessages),
            context: getContext?.(),
            signal: abort.signal,
          });

          let finish: Extract<ChatEvent, { type: 'finish' }> | undefined;

          for await (const event of events) {
            if (event.type === 'text-delta') {
              addPart(replyId, { type: 'text', text: event.text });
            } else if (event.type === 'action-call') {
              addPart(replyId, {
                type: 'action-call',
                id: event.id,
                name: event.name,
                input: event.input,
              });
            } else if (event.type === 'data') {
              addPart(replyId, { type: 'data', name: event.name, value: event.value });
            } else {
              finish = event;
              break;
            }
          }

          // A stream that ends without `finish` was cut: its calls never run.
          if (!finish) {
            throw new Error('The assistant reply ended unexpectedly.');
          }

          const { reason, message, state } = finish;

          update(replyId, (turn) => ({
            ...turn,
            streaming: false,
            ...(state === undefined ? {} : { state }),
            ...(reason === 'error' ? { error: message ?? 'The assistant request failed.' } : {}),
          }));

          const calls = callsOf(current.current.find((turn) => turn.id === replyId));

          if (reason !== 'actions' || !calls.length) {
            return;
          }

          // From here every call gets a result, so the history always pairs them.
          const resultsId = crypto.randomUUID();

          append({ id: resultsId, role: 'action', parts: [] });

          if (!executeAction || round >= maxActionRounds) {
            calls.forEach((call) => addPart(resultsId, notRun(call, NOT_RUN)));

            return;
          }

          let index = 0;

          try {
            for (; index < calls.length; index++) {
              const call = calls[index];

              abort.signal.throwIfAborted();

              const outcome = await executeAction(call.name, call.input, abort.signal);

              addPart(
                resultsId,
                outcome.status === 'succeeded'
                  ? { type: 'action-result', id: call.id, ok: true, output: compact(outcome.data) }
                  : { type: 'action-result', id: call.id, ok: false, error: errorText(outcome) },
              );
            }

            abort.signal.throwIfAborted();
          } catch (cause) {
            const stopped = abort.signal.aborted;

            const reasonText = stopped
              ? STOPPED
              : cause instanceof Error
                ? cause.message.slice(0, 500)
                : NOT_RUN;

            calls.slice(index).forEach((call) => addPart(resultsId, notRun(call, reasonText)));

            if (stopped) {
              update(replyId, (turn) => ({ ...turn, stopped: true }));
            }

            return;
          }
        }
      };

      void run()
        .catch((cause: unknown) => {
          const stopped = abort.signal.aborted;

          update(replyId, (turn) => ({
            ...turn,
            streaming: false,
            ...(stopped
              ? { stopped: true }
              : {
                  error: cause instanceof Error ? cause.message : 'The assistant request failed.',
                }),
          }));
        })
        .finally(() => {
          const reply =
            generation.current === started
              ? current.current.find((turn) => turn.id === replyId)
              : undefined;

          if (reply?.error) {
            ended.current.onError?.(reply.error, reply);
          } else if (reply) {
            ended.current.onFinish?.(reply);
          }

          if (controller.current === abort) {
            controller.current = null;
            busy.current = false;
            setPending(false);
          }
        });
    },
    [backend, getContext, executeAction, maxActionRounds, maxMessages, commit],
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  const reset = useCallback(() => {
    generation.current += 1;
    controller.current?.abort();
    controller.current = null;
    busy.current = false;
    setPending(false);
    commit([]);
  }, [commit]);

  return { turns, pending, send, stop, reset };
};
