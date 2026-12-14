import { setTimeout as sleep } from 'node:timers/promises';
import type { StepDelays } from './config.ts';
import type { PaymentStore } from './store.ts';
import { isFinal, type PaymentEvent } from './stateMachine.ts';

// Plays the fake terminal for one payment: card is presented, then the scenario decides the end.
// The payment can be canceled through the API between steps, so we check before every step.
export async function runPayment(
  store: PaymentStore,
  paymentId: string,
  delays: StepDelays,
  signal: AbortSignal,
): Promise<void> {
  const payment = store.get(paymentId);
  if (payment === undefined) return;
  const scenario = payment.scenario;

  try {
    await sleep(delays.cardPresentedMs, undefined, { signal });
    if (!applyIfNotFinal(store, paymentId, 'card_presented')) return;

    if (scenario === 'disconnect_mid_transaction') {
      // The terminal goes silent. The payment stays "processing" and the outcome is unknown.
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
