# Ready chat UI

`assistant-bridge/chat-ui` is an optional, ready React chat built on `assistant-bridge/chat/react`. It renders the conversation, streams replies, runs host actions with approval and answers host commands. You supply a backend; the model stays on your server.

The core entries stay headless: nothing loads UI code unless you import `/chat-ui`.

## 1. Mount the chat

```tsx
import type { EmbeddedAssistantOptions } from 'assistant-bridge/chat';
import { AssistantChat, httpSseBackend } from 'assistant-bridge/chat-ui';
import 'assistant-bridge/chat-ui/styles.css';

const backend = httpSseBackend({ url: '/api/assistant/chat' });

// A same-window or federated host passes `bridge` and `onReady`.
const Chat = ({ bridge, onReady }: Partial<EmbeddedAssistantOptions>) => (
  <AssistantChat
    bridge={bridge}
    onReady={onReady}
    backend={backend}
    suggestions={['How do I publish a translation?']}
  />
);
```

Without `bridge` the chat works standalone, without host context or actions.

## 2. Answer from your server

`httpSseBackend` sends each round as a `POST` with a JSON body:

```ts
{
  messages: { role: 'user' | 'assistant'; content: string }[];
  context?: HostContext;          // page, entities, capabilities (actions with JSON Schema)
  continuation?: unknown;         // what your server returned with `actions`
  actionResults?: (
    | { id: string; ok: true; result: unknown }
    | { id: string; ok: false; error: string }
  )[];
}
```

It reads a `text/event-stream` answer with these events:

| Event     | Data                                                       | Meaning                                            |
| --------- | ---------------------------------------------------------- | -------------------------------------------------- |
| `text`    | `{ "delta": "…" }`                                         | Reply text to append                               |
| `actions` | `{ "calls": [{ "id", "name", "input" }], "continuation" }` | Pause: run these host actions, then resume         |
| `error`   | `{ "message": "…" }`                                       | The reply failed; the message is shown to the user |

After `actions`, the chat runs each call through the SDK executor (availability, validation, approval for `requiresConfirmation`) and posts a new round with `continuation` and `actionResults`. A reply allows 8 such rounds.

Any other transport fits behind the same interface:

```ts
interface ChatBackend {
  send(request: ChatBackendRequest): AsyncIterable<ChatEvent>;
}
```

`mockBackend()` answers without a model, for demos and tests.

### A server, sketched

A route that streams one round. `runModel` stands for your model call: it streams text and, when the model asks for host actions, returns them with whatever your server needs to resume.

```ts
// POST /api/assistant/chat
export const chat = async (request: Request) => {
  const { messages, context, continuation, actionResults } = await request.json();
  const encoder = new TextEncoder();

  const body = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));

      try {
        // Offer context.capabilities (name, description, JSON Schema) to the model as tools.
        const result = await runModel({ messages, context, continuation, actionResults }, (delta) =>
          send('text', { delta }),
        );

        if (result.toolCalls.length) {
          send('actions', { calls: result.toolCalls, continuation: result.state });
        }
      } catch {
        send('error', { message: 'The assistant is unavailable.' });
      }

      controller.close();
    },
  });

  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
};
```

Each tool call is `{ id, name, input }`, where `name` is a capability name. The next round brings `actionResults` with the same ids.

## 3. Customize

| Level    | How                                                                                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Props    | `layout` (`floating` · `inline`), `open` / `defaultOpen` / `onOpenChange`, `subtitle`, `suggestions`, `actionLabels`, `colorScheme` (`light` · `dark` · `auto`), `accentColor` |
| Labels   | `labels`: every visible string and accessible name, for example `{ title: 'Βοηθός' }`; missing keys keep `DEFAULT_CHAT_LABELS`                                                 |
| Theme    | `colorScheme` and one brand color; see below                                                                                                                                   |
| Slots    | `renderMessage` for assistant messages, `components.ApprovalCard`, `components.EmptyState`                                                                                     |
| Headless | `useChatSession({ backend, getContext, executeAction })` with your own UI                                                                                                      |

### Theme

The chat follows `colorScheme`: `light` (default), `dark`, or `auto` for the operating system. A host with its own theme switch passes its current mode. Fonts are inherited from the page.

Most hosts set one color. The hover and soft shades (user bubbles, the header mark) are derived from it:

```tsx
<AssistantChat backend={backend} colorScheme={mode} accentColor="#e20074" />
```

The same tokens work in CSS, on `:root`, any ancestor or the chat:

| Token                  | Default   | What it changes                                         |
| ---------------------- | --------- | ------------------------------------------------------- |
| `--ab-accent`          | `#2563eb` | Buttons, launcher, focus, links, user bubbles           |
| `--ab-accent-contrast` | `#ffffff` | Text and icons on the accent; set it for a light accent |
| `--ab-radius`          | `16px`    | Corner radius of the panel; smaller radii follow        |
| `--ab-z-index`         | `1200`    | Stacking of the floating panel and launcher             |

```css
:root {
  --ab-accent: #e20074;
}
```

Properties named `--_*` are internal and may change.

### Messages

Assistant messages render as Markdown with `react-markdown`. Raw HTML and images are dropped and links open in a new tab, because model output is untrusted. Pass `renderMessage` to render them yourself, for example with in-app links:

```tsx
<AssistantChat
  backend={backend}
  renderMessage={(turn) => <MyMarkdown>{turn.content}</MyMarkdown>}
/>
```

## What is public

The component and hook props, `labels` keys, the four `--ab-*` tokens above, the `httpSseBackend` request and event format above, and the `ab-*` class names that the custom properties apply to. The internal DOM structure may change in minor releases.
