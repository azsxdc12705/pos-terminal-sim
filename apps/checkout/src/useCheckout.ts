// Connects the pure checkout reducer to the network (posClient). The screen calls pay, cancel,
// and retry. Everything the screen shows comes from `state`.
import { useEffect, useReducer, useRef } from 'react';
import {
  cancelPayment,
  createPayment,
  openEventStream,
  PosRequestError,
  type EventStream,
  type Scenario,
} from './posClient';
import {
  checkoutReducer,
  initialCheckoutState,
  isFinal,
  type Attempt,
  type FinalStatus,
} from './checkoutState';

// Unique enough for a test app. A production app would use a real UUID (for example expo-crypto).
export function newIdempotencyKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function useCheckout() {
  const [state, dispatch] = useReducer(checkoutReducer, initialCheckoutState);
  const streamRef = useRef<EventStream | null>(null);

  function closeStream() {
    streamRef.current?.close();
    streamRef.current = null;
  }

  // Stop listening once the payment has a result, and when the screen goes away.
  useEffect(() => {
    if (isFinal(state.status) || state.status === 'error') {
      closeStream();
    }
  }, [state.status]);
  useEffect(() => closeStream, []);

  async function startAttempt(attempt: Attempt, scenario: Scenario | null) {
    closeStream();
    dispatch({ type: 'start', attempt });
    try {
      // Listen first, then create the payment, so no event can be missed.
      streamRef.current = await openEventStream({
        onEvent: (event) => dispatch({ type: 'terminal_event', event }),
        onClose: () => dispatch({ type: 'connection_lost' }),
      });
      const payment = await createPayment({ ...attempt, scenario });
      dispatch({ type: 'payment_created', paymentId: payment.paymentId, status: payment.status });
    } catch {
      dispatch({ type: 'start_failed' });
    }
  }

  // Asks the server to cancel. Returns how the payment ended, or null if the server could not be reached.
  async function cancelOnServer(paymentId: string): Promise<FinalStatus | null> {
    try {
      const payment = await cancelPayment(paymentId);
      return isFinal(payment.status) ? payment.status : null;
    } catch (error) {
      // 409: the payment had already finished. The response says how it ended.
      if (error instanceof PosRequestError && error.httpStatus === 409 && error.paymentStatus !== null) {
        return isFinal(error.paymentStatus) ? error.paymentStatus : null;
      }
      return null;
    }
  }

  function pay(amountCents: number, scenario: Scenario | null) {
    void startAttempt({ amountCents, idempotencyKey: newIdempotencyKey() }, scenario);
  }

  async function cancel() {
    if (state.paymentId === null) return;
    const result = await cancelOnServer(state.paymentId);
    if (result === null) {
      dispatch({ type: 'action_failed' });
    } else {
      dispatch({ type: 'resolved', status: result });
    }
  }

  async function retry(scenario: Scenario | null) {
    const { attempt, status, paymentId } = state;
    if (attempt === null) return;

    if (status === 'error') {
      // The first request may have reached the server before failing. Sending the same key means
      // the server returns that payment instead of charging again.
      await startAttempt(attempt, scenario);
      return;
    }

    if (status === 'disconnected' && paymentId !== null) {
      // The old payment was never confirmed and could still go through. Cancel it before charging again.
      const result = await cancelOnServer(paymentId);
      if (result === null) {
        dispatch({ type: 'action_failed' });
        return;
      }
      if (result !== 'canceled') {
        // It had already finished (for example approved). Show that instead of charging again.
        dispatch({ type: 'resolved', status: result });
        return;
      }
    }

    // Declined, timed out, or the unconfirmed payment is now canceled: a new attempt needs a new key.
    await startAttempt({ amountCents: attempt.amountCents, idempotencyKey: newIdempotencyKey() }, scenario);
  }

  return { state, pay, cancel, retry };
}
