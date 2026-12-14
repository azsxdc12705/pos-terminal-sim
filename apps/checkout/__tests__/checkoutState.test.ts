import {
  canCancel,
  canRetry,
  canStartPayment,
  checkoutReducer,
  initialCheckoutState,
  type CheckoutState,
} from '../src/checkoutState';
import type { TerminalEvent } from '../src/posClient';

const attempt = { amountCents: 1250, idempotencyKey: 'key-1' };

function stateWith(overrides: Partial<CheckoutState>): CheckoutState {
  return { ...initialCheckoutState, attempt, ...overrides };
}

function event(type: TerminalEvent['type'], status: TerminalEvent['status'], paymentId = 'pay_1'): TerminalEvent {
  return { type, status, paymentId, at: '2026-01-01T00:00:00.000Z' };
}

describe('checkoutReducer', () => {
  it('start resets everything and remembers the attempt', () => {
    const before = stateWith({ status: 'declined', paymentId: 'pay_old', actionFailed: true });
    expect(checkoutReducer(before, { type: 'start', attempt })).toEqual({
      status: 'starting',
      paymentId: null,
      attempt,
      actionFailed: false,
    });
  });

  it('payment_created sets the status while starting', () => {
    const next = checkoutReducer(stateWith({ status: 'starting' }), {
      type: 'payment_created',
      paymentId: 'pay_1',
      status: 'awaiting_card',
    });
    expect(next).toMatchObject({ status: 'awaiting_card', paymentId: 'pay_1' });
  });

  it('payment_created never moves the status backwards when events arrived first', () => {
    const next = checkoutReducer(stateWith({ status: 'approved', paymentId: 'pay_1' }), {
      type: 'payment_created',
      paymentId: 'pay_1',
      status: 'awaiting_card',
    });
    expect(next.status).toBe('approved');
  });

  it('follows terminal events for the current payment', () => {
    const next = checkoutReducer(stateWith({ status: 'awaiting_card', paymentId: 'pay_1' }), {
      type: 'terminal_event',
      event: event('processing', 'processing'),
    });
    expect(next.status).toBe('processing');
  });

  it('ignores events for another payment', () => {
    const before = stateWith({ status: 'awaiting_card', paymentId: 'pay_1' });
    const next = checkoutReducer(before, { type: 'terminal_event', event: event('approved', 'approved', 'pay_2') });
    expect(next).toBe(before);
  });

  it('ignores events after a final result', () => {
    const before = stateWith({ status: 'canceled', paymentId: 'pay_1' });
    const next = checkoutReducer(before, { type: 'terminal_event', event: event('approved', 'approved') });
    expect(next).toBe(before);
  });

  it('terminal_disconnected and connection_lost both mean disconnected', () => {
    const processing = stateWith({ status: 'processing', paymentId: 'pay_1' });
    expect(
      checkoutReducer(processing, {
        type: 'terminal_event',
        event: event('terminal_disconnected', 'processing'),
      }).status,
    ).toBe('disconnected');
    expect(checkoutReducer(processing, { type: 'connection_lost' }).status).toBe('disconnected');
  });

  it('connection_lost after a final result changes nothing', () => {
    const approved = stateWith({ status: 'approved', paymentId: 'pay_1' });
    expect(checkoutReducer(approved, { type: 'connection_lost' })).toBe(approved);
  });

  it('start_failed only applies while starting', () => {
    expect(checkoutReducer(stateWith({ status: 'starting' }), { type: 'start_failed' }).status).toBe('error');
    const disconnected = stateWith({ status: 'disconnected' });
    expect(checkoutReducer(disconnected, { type: 'start_failed' })).toBe(disconnected);
  });

  it('resolved applies to an unconfirmed payment', () => {
    const next = checkoutReducer(stateWith({ status: 'disconnected', paymentId: 'pay_1' }), {
      type: 'resolved',
      status: 'approved',
    });
    expect(next.status).toBe('approved');
  });

  it('action_failed keeps the status and sets the flag', () => {
    const next = checkoutReducer(stateWith({ status: 'processing', paymentId: 'pay_1' }), { type: 'action_failed' });
    expect(next).toMatchObject({ status: 'processing', actionFailed: true });
  });
});

describe('what the screen allows', () => {
  it.each([
    ['idle', true, false, false],
    ['starting', false, false, false],
    ['awaiting_card', false, true, false],
    ['processing', false, true, false],
    ['approved', true, false, false],
    ['declined', true, false, true],
    ['timed_out', true, false, true],
    ['canceled', true, false, false],
    ['disconnected', false, true, true],
    ['error', true, false, true],
  ] as const)('%s: start %s, cancel %s, retry %s', (status, start, cancel, retry) => {
    const state = stateWith({ status, paymentId: 'pay_1' });
    expect(canStartPayment(state)).toBe(start);
    expect(canCancel(state)).toBe(cancel);
    expect(canRetry(state)).toBe(retry);
  });

  it('cannot cancel before the server returned a paymentId', () => {
    expect(canCancel(stateWith({ status: 'awaiting_card', paymentId: null }))).toBe(false);
  });

  it('cannot retry without a previous attempt', () => {
    expect(canRetry({ ...initialCheckoutState, status: 'declined' })).toBe(false);
  });
});
