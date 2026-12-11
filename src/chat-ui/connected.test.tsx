import { configure, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { connectEmbeddedAssistant } from '@/connections';
import { createIntegration, type HostIntegration } from '@/create-host-integration';

import { AssistantChat, mockBackend, type AssistantChatProps, type ChatMessage } from '.';

// UI tests type and wait on async replies; keep them stable on a loaded machine.
vi.setConfig({ testTimeout: 15_000 });
configure({ asyncUtilTimeout: 5_000 });

const integrations: HostIntegration[] = [];

afterEach(async () => {
  cleanup();
  await Promise.resolve();
  integrations.splice(0).forEach((integration) => integration.dispose());
});

/** A host with one protected action and a chat whose model asks to run it once. */
const setup = (
  layout: 'inline' | 'floating' = 'inline',
  props: Partial<AssistantChatProps> = {},
) => {
  const handler = vi.fn(({ value }: { value: string }) => ({ saved: value }));

  const integration = createIntegration({
    actions: [
      {
        name: 'test.save',
        description: 'Save the draft',
        schema: z.object({ value: z.string() }),
        requiresConfirmation: true,
        handler,
      },
    ],
  });

  integrations.push(integration);

  const connection = connectEmbeddedAssistant(integration, {});
  const results: ChatMessage[][] = [];

  const backend = mockBackend({
    delayMs: 0,
    reply: ({ messages }) => {
      results.push(messages);

      return messages.at(-1)?.role === 'action'
        ? 'Saved.'
        : [
            { type: 'action-call', id: 'c1', name: 'test.save', input: { value: 'x' } },
            { type: 'finish', reason: 'actions' },
          ];
    },
  });

  render(
    <AssistantChat
      layout={layout}
      bridge={connection.bridge}
      onReady={connection.onReady}
      backend={backend}
      actionLabels={{ 'test.save': 'Saved draft' }}
      {...props}
    />,
  );

  return { integration, handler, results };
};

it('runs an approved action and sends its result in the next round', async () => {
  const user = userEvent.setup();
  const { handler, results } = setup();

  await user.type(screen.getByLabelText('Message the assistant'), 'save{Enter}');
  expect((await screen.findByRole('region', { name: 'Action approval' })).textContent).toContain(
    'Save the draft',
  );
  await user.click(screen.getByRole('button', { name: 'Yes' }));

  expect(await screen.findByText('Saved.')).toBeTruthy();
  expect(handler).toHaveBeenCalledWith({ value: 'x' }, expect.anything());
  expect(results[1].at(-1)).toEqual({
    role: 'action',
    parts: [{ type: 'action-result', id: 'c1', ok: true, output: { saved: 'x' } }],
  });

  const line = screen.getByRole('list', { name: 'Actions in the app' }).querySelector('li')!;

  expect(line.querySelector('.ab-action-mark')?.textContent).toBe('✓');
  expect(line.getAttribute('data-live')).toBe('true');
  expect(line.textContent).toContain('Saved draft, Done');
});

it('reports a declined action to the backend', async () => {
  const user = userEvent.setup();
  const { handler, results } = setup();

  await user.type(screen.getByLabelText('Message the assistant'), 'save{Enter}');
  await user.click(await screen.findByRole('button', { name: 'No' }));

  expect(await screen.findByText('Saved.')).toBeTruthy();
  expect(handler).not.toHaveBeenCalled();
  expect(results[1].at(-1)).toEqual({
    role: 'action',
    parts: [{ type: 'action-result', id: 'c1', ok: false, error: 'The user declined this action' }],
  });
});

it('cancels a pending approval on Stop', async () => {
  const user = userEvent.setup();
  const { handler, results } = setup();

  await user.type(screen.getByLabelText('Message the assistant'), 'save{Enter}');
  await screen.findByRole('region', { name: 'Action approval' });
  await user.click(screen.getByRole('button', { name: 'Stop response' }));

  await waitFor(() => expect(screen.queryByRole('region', { name: 'Action approval' })).toBeNull());
  expect(await screen.findByText('Stopped')).toBeTruthy();
  expect(handler).not.toHaveBeenCalled();
  expect(results).toHaveLength(1);
});

it('answers host commands, including open on an inline chat', async () => {
  const { integration } = setup();
  const commands = integration.assistantCommands;

  await expect(commands.prefillAndOpen('Draft text')).resolves.toEqual({ prefilled: true });
  await waitFor(() =>
    expect((screen.getByLabelText('Message the assistant') as HTMLTextAreaElement).value).toBe(
      'Draft text',
    ),
  );

  await expect(commands.askAbout('save')).resolves.toEqual({ accepted: true });
  await expect(commands.submitPrompt('again')).rejects.toThrow();
  expect(await screen.findByRole('region', { name: 'Action approval' })).toBeTruthy();
});

it('opens the floating chat on a host prompt', async () => {
  const { integration } = setup('floating');

  await integration.assistantCommands.open();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Close assistant', expanded: true })).toBeTruthy(),
  );
  await integration.assistantCommands.close();
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Open assistant' }).getAttribute('aria-expanded'),
    ).toBe('false'),
  );
});

it('runs auto-approved actions without the approval card', async () => {
  const user = userEvent.setup();
  const autoApprove = vi.fn(() => true);
  const { handler } = setup('inline', { autoApprove });

  await user.type(screen.getByLabelText('Message the assistant'), 'save{Enter}');
  await screen.findByText('Saved.');
  expect(autoApprove).toHaveBeenCalledWith('test.save', { value: 'x' });
  expect(handler).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('region', { name: 'Action approval' })).toBeNull();
});

it('still asks for actions not in the auto-approve list', async () => {
  const user = userEvent.setup();

  setup('inline', { autoApprove: ['other.action'] });

  await user.type(screen.getByLabelText('Message the assistant'), 'save{Enter}');
  expect(await screen.findByRole('region', { name: 'Action approval' })).toBeTruthy();
});
