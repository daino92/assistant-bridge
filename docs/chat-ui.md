# Ready chat UI

`assistant-bridge/chat-ui` is an optional, ready React chat built on `assistant-bridge/chat/react`. It renders the conversation, streams replies, runs host actions with approval and answers host commands. You supply a backend; the model stays on your server.

The core entries stay headless: nothing loads UI code unless you import `/chat-ui`.

## Quick start

1. Install the package. `/chat-ui` needs React 19 and `react-markdown` 10 as peer dependencies.
   They are optional for the rest of the package, so apps that do not use the ready chat do not
   install them:

   ```bash
   pnpm add assistant-bridge react react-dom react-markdown
   ```

2. Load the styles once, for example in your app entry:

   ```ts
   import 'assistant-bridge/chat-ui/styles.css';
   ```

3. Mount the chat. `mockBackend` answers without a server, so you can see it work first:

   ```tsx
   import { AssistantChat, mockBackend } from 'assistant-bridge/chat-ui';

   export const App = () => <AssistantChat backend={mockBackend()} defaultOpen />;
   ```

4. Point it at your server with `httpBackend` (see [Answer from your server](#2-answer-from-your-server)) and pass `bridge` and `onReady` to connect it to the host.

To try every prop live, run the playground from a checkout of this repository:

```bash
pnpm install && pnpm dev:chat
```

All settings of the playground are kept in its URL, and its Code section shows the JSX for the current setup.

## 1. Mount the chat

```tsx
import type { EmbeddedAssistantOptions } from 'assistant-bridge/chat';
import { AssistantChat, httpBackend } from 'assistant-bridge/chat-ui';
import 'assistant-bridge/chat-ui/styles.css';

const backend = httpBackend({ url: '/api/assistant/chat' });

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

The server is stateless: every round carries the whole conversation, including the host actions the model asked for and their results. This maps one to one to tool calling in the model APIs.

`httpBackend` sends each round as a `POST` with a JSON body:

```ts
{
  protocol: 1;
  messages: {
    role: 'user' | 'assistant' | 'action';
    parts: (
      | { type: 'text'; text: string }
      | { type: 'action-call'; id: string; name: string; input: unknown }
      | { type: 'action-result'; id: string; ok: true; output: unknown }
      | { type: 'action-result'; id: string; ok: false; error: string }
      | { type: 'data'; name: string; value: unknown }
    )[];
    state?: string; // returned unchanged from your `finish` event
  }[];
  context?: HostContext; // page, entities, capabilities (actions with JSON Schema)
  // ...fields from the `body` option, for example { locale }
}
```

An `action` message follows the assistant message whose calls it answers, with one `action-result` per `action-call` id.

The server answers in one of two ways, by `content-type`.

**Streaming** (`text/event-stream`):

| Event         | Data                                                                 | Meaning                                  |
| ------------- | -------------------------------------------------------------------- | ---------------------------------------- |
| `text-delta`  | `{ "text": "…" }`                                                    | Reply text to append                     |
| `action-call` | `{ "id", "name", "input" }`                                          | The model asks for a host action         |
| `data`        | `{ "name", "value" }`                                                | Structured app content, see `renderData` |
| `finish`      | `{ "reason": "stop" \| "actions" \| "error", "message"?, "state"? }` | End of the round                         |

**Not streaming** (`application/json`): the same content at once.

```json
{
  "parts": [
    { "type": "text", "text": "…" },
    { "type": "action-call", "id": "c1", "name": "ui.navigate", "input": {} }
  ],
  "finish": { "reason": "actions" }
}
```

After `finish` with `reason: 'actions'`, the chat runs each call through the SDK executor (availability, validation, approval for `requiresConfirmation`), appends an `action` message with the results and sends the history again. A reply allows 8 such rounds. With `reason: 'error'`, `message` is shown to the user. Every round must end with `finish`: a stream that ends without it is shown as failed, and its calls do not run. Calls run only after `reason: 'actions'`.

Every call the chat sends back has a result. A call that did not run (the user pressed Stop, the round limit, an error) gets `ok: false` with the reason.

`state` is optional and opaque. A server that runs its own tools during a reply can put those steps there when it pauses for host actions; the chat stores it on the assistant message and sends it back with the history. A server without its own tools ignores it.

Any other transport fits behind the same interface:

```ts
interface ChatBackend {
  send(request: ChatBackendRequest): AsyncIterable<ChatEvent>;
}
```

`mockBackend()` answers without a model, for demos and tests.

### A server, sketched

A route that streams one round. `toModelMessages`, `toTools` and `streamModel` stand for your model SDK.

```ts
// POST /api/assistant/chat
export const chat = async (request: Request) => {
  const { messages, context } = await request.json();
  const encoder = new TextEncoder();

  const body = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));

      try {
        // action-call parts become tool calls, action messages become tool results,
        // and context.capabilities (name, description, JSON Schema) become tools.
        const calls = await streamModel(
          { messages: toModelMessages(messages), tools: toTools(context?.capabilities) },
          (text) => send('text-delta', { text }),
        );

        for (const call of calls) {
          send('action-call', { id: call.id, name: call.name, input: call.input });
        }

        send('finish', { reason: calls.length ? 'actions' : 'stop' });
      } catch {
        send('finish', { reason: 'error', message: 'The assistant is unavailable.' });
      }

      controller.close();
    },
  });

  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
};
```

Options of `httpBackend`: `url` (string or function), `headers` (object or async function, for example a fresh token), `body` (extra fields per request), `credentials`, `fetch`.

## 3. Customize

| Level     | How                                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Props     | `layout` (`floating` · `inline`), `open` / `defaultOpen` / `onOpenChange`, `subtitle`, `suggestions`, `actionLabels`, `colorScheme` (`light` · `dark` · `auto`), `accentColor` |
| Behaviour | `maxInputLength`, `allowReset`, `allowStop`, `autoApprove`, `onFinish`, `onError`; see below                                                                                   |
| Floating  | `position` (`bottom-right` · `bottom-left`), `launcher={false}` to open the panel only from your own UI or bridge commands                                                     |
| Labels    | `labels`: every visible string and accessible name, for example `{ title: 'Βοηθός', placeholder: 'Ρώτα…' }`; missing keys keep `DEFAULT_CHAT_LABELS`                           |
| Theme     | `colorScheme`, one brand color and a few sizes; see below                                                                                                                      |
| Slots     | `renderMessage`, `renderData`, `markdown`, `avatar`, and `components`: `Header`, `Composer`, `ActionStatus`, `ApprovalCard`, `EmptyState`; see below                           |
| History   | `initialMessages` and `onMessagesChange` to keep the conversation, for example in `sessionStorage`                                                                             |
| Headless  | `useChatSession({ backend, getContext, executeAction, initialMessages, onMessagesChange, onFinish, onError })` with your own UI                                                |

### Behaviour

- `autoApprove` runs actions that the host marks as needing confirmation without the approval card: a list of action names, or `(name, input) => boolean`. The host still validates every action. Use it only for actions that are safe to run unasked.
- `onFinish(turn)` runs once a reply ends without an error, a stopped reply included. `onError(error, turn)` runs once a reply fails, for example to log it or show a toast.
- `allowReset={false}` hides the new-conversation button; `allowStop={false}` hides Stop, so a reply always runs to its end.
- `maxInputLength` limits the characters the message field accepts.

### Slots

Each slot replaces one part and receives what the default uses (`HeaderProps`, `ComposerProps`, `ActionStatusProps`, `ApprovalCardProps`, `EmptyStateProps`). A custom `Composer` attaches `inputRef` to its text field, so host commands can focus and prefill it and Enter sends.

- `markdown={{ components, remarkPlugins, rehypePlugins }}` goes to react-markdown for the default assistant message, for example `remark-gfm` or a code highlighter. Raw HTML stays off; your `components` replace the defaults for the same tag, including `img` and `a`.
- `avatar` replaces the icon before the title.

### Accessibility

- The conversation is a polite live region; it is `aria-busy` while a reply streams, so screen readers read the reply once rather than every piece.
- Each message starts with a hidden author (`labels.you`, `labels.assistant`); action lines say their state in words (`labels.actionRunning`, `actionDone`, `actionFailed`), not only with marks.
- An approval request is announced (`labels.approvalNeeded`), and keyboard focus inside the chat moves to its buttons.
- Links say they open in a new tab (`labels.opensInNewTab`); the disclaimer describes the message field.
- Escape closes the floating panel and returns focus to the launcher or to where it was; a closed panel is `inert`.
- Action lines that appear during the visit animate: the line fades in, its text letter by letter with a small bounce, a spinner while running and a check that pops in when done. Lines restored with `initialMessages` do not animate, and `prefers-reduced-motion` turns all of it off. A custom `ActionStatus` gets `live` to do the same.
- Text meets WCAG AA contrast in both schemes; `prefers-reduced-motion` and forced colors are respected.

Every accessible name is a `labels` key, so translating `labels` translates them too.

### Theme

The chat follows `colorScheme`: `light` (default), `dark`, or `auto` for the operating system. A host with its own theme switch passes its current mode. Fonts are inherited from the page.

Most hosts set one color. The hover and soft shades (user bubbles, the header mark) are derived from it:

```tsx
<AssistantChat backend={backend} colorScheme={mode} accentColor="#e20074" />
```

The same tokens work in CSS, on `:root`, any ancestor or the chat:

| Token                   | Default                    | What it changes                                         |
| ----------------------- | -------------------------- | ------------------------------------------------------- |
| `--ab-accent`           | `#2563eb`                  | Buttons, launcher, focus, links, user bubbles           |
| `--ab-accent-contrast`  | `#ffffff`                  | Text and icons on the accent; set it for a light accent |
| `--ab-radius`           | `16px`                     | Corner radius of the panel; smaller radii follow        |
| `--ab-z-index`          | `1200`                     | Stacking of the floating panel and launcher             |
| `--ab-success`          | `#15803d` (dark `#4ade80`) | Mark of finished actions                                |
| `--ab-font-size`        | `13.5px`                   | Base text size; the other sizes scale with it           |
| `--ab-surface`          | `#ffffff`                  | Panel background, in light and dark (dark `#131316`)    |
| `--ab-bubble-user`      | soft accent                | Background of the user's messages                       |
| `--ab-bubble-user-text` | text color                 | Text of the user's messages                             |
| `--ab-panel-width`      | `400px`                    | Floating panel width, capped to the viewport            |
| `--ab-panel-height`     | `640px`                    | Floating panel height, capped to the viewport           |
| `--ab-offset`           | `24px`                     | Floating distance from the viewport edges               |

```css
:root {
  --ab-accent: #e20074;
}

/* A surface per scheme, when the default dark one does not fit. */
.ab-chat[data-color-scheme='dark'] {
  --ab-surface: #101418;
}
```

Properties named `--_*` are internal and may change. All tokens are defined in `src/chat-ui/tokens.css`, which `styles.css` imports.

### Messages

Assistant messages render as Markdown with `react-markdown`. Raw HTML and images are dropped and links open in a new tab, because model output is untrusted. Pass `renderMessage` to render them yourself, for example with in-app links:

```tsx
<AssistantChat
  backend={backend}
  renderMessage={(turn) => <MyMarkdown>{messageText(turn)}</MyMarkdown>}
/>
```

### App data

A `data` part carries structured content of your app: proposals, sources, cards. Render each name with `renderData`. The function receives every value of that name in one reply, so related items can be grouped. Names without a renderer are not shown, and the parts stay in the history.

```tsx
<AssistantChat
  backend={backend}
  renderData={{
    source: (values) => <Sources items={values as Source[]} />,
    proposal: (values) => <ProposalCard proposals={values as Proposal[]} />,
  }}
/>
```

### Keeping the conversation

Messages are plain JSON. Store them and pass them back:

```tsx
<AssistantChat
  backend={backend}
  initialMessages={JSON.parse(sessionStorage.getItem('chat') ?? '[]')}
  onMessagesChange={(messages) => sessionStorage.setItem('chat', JSON.stringify(messages))}
/>
```

A reply that was still streaming is restored as stopped.

## Props reference

Every prop of `AssistantChat` is optional except `backend`.

### Connection

| Prop      | Type                            | Default | What it does                                                        |
| --------- | ------------------------------- | ------- | ------------------------------------------------------------------- |
| `backend` | `ChatBackend`                   | —       | Where replies come from: `httpBackend(...)` or `mockBackend(...)`   |
| `bridge`  | from `EmbeddedAssistantOptions` | —       | The host bridge; without it the chat has no host context or actions |
| `onReady` | from `EmbeddedAssistantOptions` | —       | Tells the host the chat is ready for commands                       |

### Layout

| Prop           | Type                              | Default          | What it does                                                               |
| -------------- | --------------------------------- | ---------------- | -------------------------------------------------------------------------- |
| `layout`       | `'floating' \| 'inline'`          | `'floating'`     | A launcher bubble and a panel, or a chat that fills its container          |
| `position`     | `'bottom-right' \| 'bottom-left'` | `'bottom-right'` | Floating only: the corner of the launcher and panel                        |
| `launcher`     | `boolean`                         | `true`           | Floating only: shows the launcher; without it open with `open` or commands |
| `open`         | `boolean`                         | —                | Floating only: open state, controlled                                      |
| `defaultOpen`  | `boolean`                         | `false`          | Floating only: initial open state, uncontrolled                            |
| `onOpenChange` | `(open: boolean) => void`         | —                | Called when the panel opens or closes                                      |
| `className`    | `string`                          | —                | Added to the chat element                                                  |

### Theme

| Prop          | Type                          | Default   | What it does                        |
| ------------- | ----------------------------- | --------- | ----------------------------------- |
| `colorScheme` | `'light' \| 'dark' \| 'auto'` | `'light'` | `auto` follows the operating system |
| `accentColor` | `string`                      | `#2563eb` | Brand color; same as `--ab-accent`  |

More is set with the [CSS tokens](#theme).

### Texts

| Prop           | Type                     | Default               | What it does                                |
| -------------- | ------------------------ | --------------------- | ------------------------------------------- |
| `labels`       | `Partial<ChatLabels>`    | `DEFAULT_CHAT_LABELS` | Every visible string and accessible name    |
| `subtitle`     | `string`                 | the host page title   | The line under the title                    |
| `suggestions`  | `string[]`               | `[]`                  | Prompts shown in an empty conversation      |
| `actionLabels` | `Record<string, string>` | the action name       | Text of each host action in the action list |

### Behaviour

| Prop             | Type                                                    | Default | What it does                                           |
| ---------------- | ------------------------------------------------------- | ------- | ------------------------------------------------------ |
| `autoApprove`    | `string[] \| (name: string, input: unknown) => boolean` | —       | Runs these protected actions without the approval card |
| `allowReset`     | `boolean`                                               | `true`  | Shows the new-conversation button                      |
| `allowStop`      | `boolean`                                               | `true`  | Shows Stop while a reply runs                          |
| `maxInputLength` | `number`                                                | —       | Most characters the message field accepts              |
| `onFinish`       | `(turn: ChatTurn) => void`                              | —       | A reply ended without an error, a stopped one included |
| `onError`        | `(error: string, turn: ChatTurn) => void`               | —       | A reply ended with an error                            |

### Rendering

| Prop                      | Type                                                     | Default        | What it does                                    |
| ------------------------- | -------------------------------------------------------- | -------------- | ----------------------------------------------- |
| `renderMessage`           | `(turn: ChatTurn) => ReactNode`                          | Markdown       | Renders an assistant message                    |
| `renderData`              | `Record<string, (values: unknown[], turn) => ReactNode>` | `{}`           | Renders `data` parts by name, grouped per reply |
| `markdown`                | `ChatMarkdownOptions`                                    | —              | `components`, `remarkPlugins`, `rehypePlugins`  |
| `avatar`                  | `ReactNode`                                              | an icon        | Shown before the title                          |
| `components.Header`       | `ComponentType<HeaderProps>`                             | built in       | Title row with reset and close                  |
| `components.Composer`     | `ComponentType<ComposerProps>`                           | built in       | Message field with send and stop                |
| `components.ActionStatus` | `ComponentType<ActionStatusProps>`                       | built in       | One line of the action list                     |
| `components.ApprovalCard` | `ComponentType<ApprovalCardProps>`                       | `ApprovalCard` | Yes or no for a protected action                |
| `components.EmptyState`   | `ComponentType<EmptyStateProps>`                         | built in       | Shown before the first message                  |

### History

| Prop               | Type                          | Default | What it does                                           |
| ------------------ | ----------------------------- | ------- | ------------------------------------------------------ |
| `initialMessages`  | `ChatTurn[]`                  | —       | A conversation to start from, for example from storage |
| `onMessagesChange` | `(turns: ChatTurn[]) => void` | —       | The whole conversation after every change              |

### Backends

| Function      | Options                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| `httpBackend` | `url` (string or function), `headers` (object or async function), `body()` for extra fields, `credentials`, `fetch` |
| `mockBackend` | `reply(request)` returning events or a string, `delayMs` per streamed word                                          |

## What is public

The component and hook props, `labels` keys, the `--ab-*` tokens above, the protocol above (version 1: request, events and JSON answer), and the `ab-*` class names that the custom properties apply to. The internal DOM structure may change in minor releases.
