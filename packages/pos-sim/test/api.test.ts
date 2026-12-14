import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer, type PosServer } from '../src/server.ts';
import type { Payment } from '../src/store.ts';

// Every delay is 0, so the fake terminal finishes right away and tests never wait on real time.
const TEST_CONFIG = {
  delays: { cardPresentedMs: 0, processingMs: 0, timeoutMs: 0 },
  logger: false,
};

let server: PosServer;
let app: FastifyInstance;

beforeEach(() => {
  server = buildServer(TEST_CONFIG);
  app = server.app;
});

afterEach(async () => {
  await app.close();
});

let keyCounter = 0;
function validBody(overrides: Record<string, unknown> = {}) {
  keyCounter += 1;
  return { amountCents: 1250, currency: 'USD', idempotencyKey: `key-${keyCounter}`, ...overrides };
}

function createPayment(body: object, headers: Record<string, string> = {}, terminalId = 'term-1') {
  return app.inject({ method: 'POST', url: `/terminals/${terminalId}/payments`, payload: body, headers });
}

function getPayment(paymentId: string) {
  return app.inject({ method: 'GET', url: `/payments/${paymentId}` });
}

function setScenario(terminalId: string, body: object) {
  return app.inject({ method: 'POST', url: `/__control/terminals/${terminalId}/scenario`, payload: body });
}

// Starts a payment with the given scenario and returns it once the fake terminal is done.
async function runToEnd(scenario: string): Promise<Payment> {
  const created = await createPayment(validBody(), { 'x-scenario': scenario });
  expect(created.statusCode).toBe(202);
  const { paymentId } = created.json<Payment>();
  await server.waitForPaymentRun(paymentId);
  return (await getPayment(paymentId)).json<Payment>();
}

describe('POST /terminals/:terminalId/payments', () => {
  it('returns 202 with status awaiting_card', async () => {
    const res = await createPayment(validBody());
    expect(res.statusCode).toBe(202);
    const payment = res.json<Payment>();
    expect(payment.paymentId).toMatch(/^pay_/);
    expect(payment.status).toBe('awaiting_card');
    expect(payment.terminalId).toBe('term-1');
    expect(payment.amountCents).toBe(1250);
  });

  it.each([
    ['missing body', undefined],
    ['amount is zero', { amountCents: 0 }],
    ['amount is negative', { amountCents: -100 }],
    ['amount is not an integer', { amountCents: 12.5 }],
    ['amount is a string', { amountCents: '1250' }],
    ['currency is not USD', { currency: 'EUR' }],
    ['idempotency key is empty', { idempotencyKey: '' }],
  ])('returns 400 when %s', async (_name, overrides) => {
    const body = overrides === undefined ? undefined : validBody(overrides);
    const res = await app.inject({ method: 'POST', url: '/terminals/term-1/payments', payload: body });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('validation_error');
  });

  it('names the invalid field in the 400 response', async () => {
    const res = await createPayment(validBody({ amountCents: -1 }));
    expect(res.json().details).toEqual([{ path: 'amountCents', message: expect.any(String) }]);
  });

  it('returns 400 for an unknown x-scenario header', async () => {
    const res = await createPayment(validBody(), { 'x-scenario': 'not_a_scenario' });
    expect(res.statusCode).toBe(400);
  });
});

describe('idempotency', () => {
  it('returns the original payment for the same key and does not create a new one', async () => {
    const body = validBody();
    const first = await createPayment(body);
    const second = await createPayment(body);

    expect(first.statusCode).toBe(202);
    expect(second.statusCode).toBe(200);
    expect(second.json<Payment>().paymentId).toBe(first.json<Payment>().paymentId);
  });

  it('creates separate payments for different keys', async () => {
    const first = await createPayment(validBody());
    const second = await createPayment(validBody());
    expect(second.json<Payment>().paymentId).not.toBe(first.json<Payment>().paymentId);
  });

  it('scopes keys per terminal', async () => {
    const body = validBody();
    const a = await createPayment(body, {}, 'term-a');
    const b = await createPayment(body, {}, 'term-b');
    expect(b.statusCode).toBe(202);
    expect(b.json<Payment>().paymentId).not.toBe(a.json<Payment>().paymentId);
  });
});

describe('scenarios (final status)', () => {
  it('approved -> approved', async () => {
    const payment = await runToEnd('approved');
    expect(payment.status).toBe('approved');
    expect(payment.declineReason).toBeNull();
  });

  it('declined_insufficient_funds -> declined with reason', async () => {
    const payment = await runToEnd('declined_insufficient_funds');
    expect(payment.status).toBe('declined');
    expect(payment.declineReason).toBe('insufficient_funds');
  });

  it('declined_card_error -> declined with reason', async () => {
    const payment = await runToEnd('declined_card_error');
    expect(payment.status).toBe('declined');
    expect(payment.declineReason).toBe('card_error');
  });

  it('timeout -> timed_out', async () => {
    const payment = await runToEnd('timeout');
    expect(payment.status).toBe('timed_out');
  });

  it('disconnect_mid_transaction -> stuck in processing', async () => {
    const payment = await runToEnd('disconnect_mid_transaction');
    expect(payment.status).toBe('processing');
  });

  it('defaults to approved when no scenario is set', async () => {
    const created = await createPayment(validBody());
    const { paymentId } = created.json<Payment>();
    await server.waitForPaymentRun(paymentId);
    expect((await getPayment(paymentId)).json<Payment>().status).toBe('approved');
  });
});

describe('POST /__control/terminals/:terminalId/scenario', () => {
  it('sets the scenario for later payments on that terminal', async () => {
    const res = await setScenario('term-1', { scenario: 'declined_card_error' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ terminalId: 'term-1', scenario: 'declined_card_error', delayMs: null });

    const created = await createPayment(validBody());
    const { paymentId } = created.json<Payment>();
    await server.waitForPaymentRun(paymentId);
    expect((await getPayment(paymentId)).json<Payment>().status).toBe('declined');
  });

  it('does not affect other terminals', async () => {
    await setScenario('term-1', { scenario: 'declined_card_error' });
    const created = await createPayment(validBody(), {}, 'term-2');
    const { paymentId } = created.json<Payment>();
    await server.waitForPaymentRun(paymentId);
    expect((await getPayment(paymentId)).json<Payment>().status).toBe('approved');
  });

  it('lets the x-scenario header override the terminal scenario', async () => {
    await setScenario('term-1', { scenario: 'declined_card_error' });
    const payment = await runToEnd('approved');
    expect(payment.status).toBe('approved');
  });

  it.each([
    ['unknown scenario', { scenario: 'nope' }],
    ['negative delay', { scenario: 'approved', delayMs: -1 }],
  ])('returns 400 for %s', async (_name, body) => {
    const res = await setScenario('term-1', body);
    expect(res.statusCode).toBe(400);
  });
});

describe('GET /payments/:paymentId', () => {
  it('returns 404 for an unknown id', async () => {
    const res = await getPayment('pay_does_not_exist');
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('payment_not_found');
  });
});

describe('POST /payments/:paymentId/cancel', () => {
  it('cancels a payment that is still in progress', async () => {
    // A long delay keeps the payment in awaiting_card. app.close() stops the timer after the test.
    await setScenario('term-1', { scenario: 'approved', delayMs: 60_000 });
    const created = await createPayment(validBody());
    const { paymentId } = created.json<Payment>();

    const res = await app.inject({ method: 'POST', url: `/payments/${paymentId}/cancel` });
    expect(res.statusCode).toBe(200);
    expect(res.json<Payment>().status).toBe('canceled');
    expect((await getPayment(paymentId)).json<Payment>().status).toBe('canceled');
  });

  it('cancels a payment stuck in processing after a disconnect', async () => {
    const payment = await runToEnd('disconnect_mid_transaction');
    const res = await app.inject({ method: 'POST', url: `/payments/${payment.paymentId}/cancel` });
    expect(res.statusCode).toBe(200);
    expect(res.json<Payment>().status).toBe('canceled');
  });

  it.each(['approved', 'declined_card_error', 'timeout'])(
    'returns 409 after the payment reached a final state (%s)',
    async (scenario) => {
      const payment = await runToEnd(scenario);
      const res = await app.inject({ method: 'POST', url: `/payments/${payment.paymentId}/cancel` });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe('invalid_transition');
      expect(res.json().status).toBe(payment.status);
    },
  );

  it('returns 409 when canceling twice', async () => {
    await setScenario('term-1', { scenario: 'approved', delayMs: 60_000 });
    const { paymentId } = (await createPayment(validBody())).json<Payment>();
    await app.inject({ method: 'POST', url: `/payments/${paymentId}/cancel` });
    const second = await app.inject({ method: 'POST', url: `/payments/${paymentId}/cancel` });
    expect(second.statusCode).toBe(409);
  });

  it('returns 404 for an unknown id', async () => {
    const res = await app.inject({ method: 'POST', url: '/payments/pay_does_not_exist/cancel' });
    expect(res.statusCode).toBe(404);
  });
});
