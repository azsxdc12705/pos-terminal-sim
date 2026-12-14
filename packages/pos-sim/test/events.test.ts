import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer, type PosServer } from '../src/server.ts';
import { TERMINAL_DISCONNECTED_CLOSE_CODE, type TerminalEvent } from '../src/events.ts';
import type { Payment } from '../src/store.ts';

// These tests start a real server on a random free port and connect a real WebSocket client
// (Node's built-in WebSocket). All step delays are 0, so nothing waits on real time.
const TEST_CONFIG = {
  delays: { cardPresentedMs: 0, processingMs: 0, timeoutMs: 0 },
  logger: false,
};

let server: PosServer;
let wsBaseUrl: string;
const openSockets: WebSocket[] = [];

beforeEach(async () => {
  server = buildServer(TEST_CONFIG);
  // Port 0 asks the OS for any free port, so tests never fight over a fixed port.
  await server.app.listen({ port: 0, host: '127.0.0.1' });
  const address = server.app.server.address();
  if (address === null || typeof address === 'string') throw new Error('Server has no port');
  wsBaseUrl = `ws://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  for (const socket of openSockets) socket.close();
  openSockets.length = 0;
  await server.app.close();
});

type Listener = {
  socket: WebSocket;
  events: TerminalEvent[];
  // Resolves once `count` events have arrived.
  waitForEvents: (count: number) => Promise<TerminalEvent[]>;
  // Resolves with the close code once the server closes the socket.
  waitForClose: () => Promise<number>;
};

async function listen(terminalId: string): Promise<Listener> {
  const socket = new WebSocket(`${wsBaseUrl}/terminals/${terminalId}/events`);
  openSockets.push(socket);
  const events: TerminalEvent[] = [];
  let onEvent = () => {};

  socket.addEventListener('message', (message) => {
    events.push(JSON.parse(String(message.data)) as TerminalEvent);
    onEvent();
  });

  const closed = new Promise<number>((resolve) => {
    socket.addEventListener('close', (event) => resolve(event.code));
  });

  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve());
    socket.addEventListener('error', () => reject(new Error('WebSocket failed to open')));
  });

  return {
    socket,
    events,
    waitForEvents: (count) =>
      new Promise((resolve) => {
        onEvent = () => {
          if (events.length >= count) resolve(events);
        };
        onEvent();
      }),
    waitForClose: () => closed,
  };
}

async function startPayment(terminalId: string, scenario: string): Promise<Payment> {
  const res = await server.app.inject({
    method: 'POST',
    url: `/terminals/${terminalId}/payments`,
    headers: { 'x-scenario': scenario },
    payload: { amountCents: 1250, currency: 'USD', idempotencyKey: `key-${Math.random()}` },
  });
  expect(res.statusCode).toBe(202);
  return res.json<Payment>();
}

// Only type and status: paymentId and timestamps are checked separately.
const summary = (events: TerminalEvent[]) => events.map(({ type, status }) => ({ type, status }));

describe('WS /terminals/:terminalId/events', () => {
  it('sends card_presented, processing, approved in order for an approved payment', async () => {
    const listener = await listen('term-1');
    const payment = await startPayment('term-1', 'approved');

    const events = await listener.waitForEvents(3);

    expect(summary(events)).toEqual([
      { type: 'card_presented', status: 'awaiting_card' },
      { type: 'processing', status: 'processing' },
      { type: 'approved', status: 'approved' },
    ]);
    for (const event of events) {
      expect(event.paymentId).toBe(payment.paymentId);
      expect(new Date(event.at).toISOString()).toBe(event.at);
    }
  });

  it('sends terminal_disconnected and closes the socket with no final event for disconnect_mid_transaction', async () => {
    const listener = await listen('term-1');
    const payment = await startPayment('term-1', 'disconnect_mid_transaction');

    const closeCode = await listener.waitForClose();

    expect(closeCode).toBe(TERMINAL_DISCONNECTED_CLOSE_CODE);
    expect(summary(listener.events)).toEqual([
      { type: 'card_presented', status: 'awaiting_card' },
      { type: 'processing', status: 'processing' },
      { type: 'terminal_disconnected', status: 'processing' },
    ]);

    // The server still thinks the payment is processing: the outcome is unknown.
    const res = await server.app.inject({ method: 'GET', url: `/payments/${payment.paymentId}` });
    expect(res.json<Payment>().status).toBe('processing');
  });

  it.each([
    ['declined_insufficient_funds', 'declined'],
    ['declined_card_error', 'declined'],
    ['timeout', 'timed_out'],
  ])('ends with a %s final event', async (scenario, finalType) => {
    const listener = await listen('term-1');
    await startPayment('term-1', scenario);

    const events = await listener.waitForEvents(3);

    expect(events.map((event) => event.type)).toEqual(['card_presented', 'processing', finalType]);
  });

  it('sends a canceled event when the payment is canceled through the API', async () => {
    await server.app.inject({
      method: 'POST',
      url: '/__control/terminals/term-1/scenario',
      payload: { scenario: 'approved', delayMs: 60_000 }, // stays in awaiting_card
    });
    const listener = await listen('term-1');
    const payment = await startPayment('term-1', 'approved');

    await server.app.inject({ method: 'POST', url: `/payments/${payment.paymentId}/cancel` });
    const events = await listener.waitForEvents(1);

    expect(summary(events)).toEqual([{ type: 'canceled', status: 'canceled' }]);
  });

  it('only sends events to listeners of the same terminal', async () => {
    const listenerA = await listen('term-a');
    const listenerB = await listen('term-b');

    await startPayment('term-b', 'approved');
    await listenerB.waitForEvents(3);

    expect(listenerA.events).toEqual([]);
  });

  it('sends the same events to every listener of a terminal', async () => {
    const first = await listen('term-1');
    const second = await listen('term-1');

    await startPayment('term-1', 'approved');

    expect(summary(await first.waitForEvents(3))).toEqual(summary(await second.waitForEvents(3)));
  });
});
