import { setTimeout as sleep } from 'node:timers/promises';
import type { StepDelays } from './config.ts';
import type { EventHub } from './events.ts';
import type { PaymentStore } from './store.ts';
import { isFinal, type PaymentEvent } from './stateMachine.ts';

export type RunPaymentInput = {
  store: PaymentStore;
  hub: EventHub;
  paymentId: string;
  delays: StepDelays;
  signal: AbortSignal; // aborted when the server shuts down
};

// Plays the fake terminal for one payment: card is presented, then the scenario decides the end.
// The payment can be canceled through the API between steps, so we check before every step.
// Status changes send their own WebSocket events through the store. This file only sends the two
// events that are not a status change: card_presented and terminal_disconnected.
export async function runPayment({ store, hub, paymentId, delays, signal }: RunPaymentInput): Promise<void> {
  const payment = store.get(paymentId);
  if (payment === undefined) return;
  const { scenario, terminalId } = payment;

  try {
    await sleep(delays.cardPresentedMs, undefined, { signal });
    if (isFinal(payment.status)) return;
    hub.publish(terminalId, {
      type: 'card_presented',
      paymentId,
      status: payment.status,
      at: new Date().toISOString(),
    });
    applyIfNotFinal(store, paymentId, 'card_presented'); // -> processing

    if (scenario === 'disconnect_mid_transaction') {
      // The terminal drops off the network. No final event is sent and the payment stays
      // "processing", so the outcome is unknown to the app.
      hub.publish(terminalId, {
        type: 'terminal_disconnected',
        paymentId,
        status: payment.status,
        at: new Date().toISOString(),
      });
      hub.disconnectAll(terminalId);
      return;
    }

    if (scenario === 'timeout') {
      await sleep(delays.timeoutMs, undefined, { signal });
      applyIfNotFinal(store, paymentId, 'time_out');
      return;
    }

    await sleep(delays.processingMs, undefined, { signal });
    applyIfNotFinal(store, paymentId, scenario === 'approved' ? 'approve' : 'decline');
  } catch (error) {
    // The server is shutting down. Stop quietly.
    if (error instanceof Error && error.name === 'AbortError') return;
    throw error;
  }
}

function applyIfNotFinal(store: PaymentStore, paymentId: string, event: PaymentEvent): boolean {
  const payment = store.get(paymentId);
  if (payment === undefined || isFinal(payment.status)) return false;
  store.applyEvent(paymentId, event);
  return true;
}
