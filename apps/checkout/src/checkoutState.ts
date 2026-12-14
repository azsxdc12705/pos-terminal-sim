// What the checkout screen is showing, as a pure reducer: (state, action) -> new state.
// No network calls here, which keeps the rules easy to read and to test (same idea as the
// server's stateMachine.ts).
import type { PaymentStatus, TerminalEvent } from './posClient';

export type CheckoutStatus =
  | 'idle'
  | 'starting' // connecting to the terminal and creating the payment
  | PaymentStatus
  | 'disconnected' // lost the terminal before a result arrived: outcome unknown
  | 'error'; // the payment could not be started

export type FinalStatus = 'approved' | 'declined' | 'timed_out' | 'canceled';

// One press of Pay. Retry after a network error sends the same key again.
export type Attempt = {
  amountCents: number;
  idempotencyKey: string;
};

export type CheckoutState = {
  status: CheckoutStatus;
  paymentId: string | null;
  attempt: Attempt | null;
  actionFailed: boolean; // the last Cancel or Retry could not reach the server
};

export const initialCheckoutState: CheckoutState = {
  status: 'idle',
  paymentId: null,
  attempt: null,
  actionFailed: false,
};

export type CheckoutAction =
  | { type: 'start'; attempt: Attempt }
  | { type: 'payment_created'; paymentId: string; status: PaymentStatus }
  | { type: 'terminal_event'; event: TerminalEvent }
  | { type: 'connection_lost' }
  | { type: 'start_failed' }
  | { type: 'resolved'; status: FinalStatus }
  | { type: 'action_failed' };

const FINAL_STATUSES: readonly CheckoutStatus[] = ['approved', 'declined', 'timed_out', 'canceled'];
const RETRYABLE_STATUSES: readonly CheckoutStatus[] = ['declined', 'timed_out', 'disconnected', 'error'];
const CANCELABLE_STATUSES: readonly CheckoutStatus[] = ['awaiting_card', 'processing', 'disconnected'];

export function isFinal(status: CheckoutStatus): status is FinalStatus {
  return FINAL_STATUSES.includes(status);
}

export function isInProgress(status: CheckoutStatus): boolean {
  return status === 'starting' || status === 'awaiting_card' || status === 'processing';
}

// A new payment is blocked while one is running, and while an unconfirmed one is not resolved.
export function canStartPayment(state: CheckoutState): boolean {
  return !isInProgress(state.status) && state.status !== 'disconnected';
}

export function canCancel(state: CheckoutState): boolean {
  return state.paymentId !== null && CANCELABLE_STATUSES.includes(state.status);
}

export function canRetry(state: CheckoutState): boolean {
  return state.attempt !== null && RETRYABLE_STATUSES.includes(state.status);
}

export function checkoutReducer(state: CheckoutState, action: CheckoutAction): CheckoutState {
  switch (action.type) {
    case 'start':
      return { status: 'starting', paymentId: null, attempt: action.attempt, actionFailed: false };

    case 'payment_created':
      // Events can arrive before the POST response. Never move the status backwards.
      if (state.status !== 'starting') {
        return { ...state, paymentId: state.paymentId ?? action.paymentId };
      }
      return { ...state, paymentId: action.paymentId, status: action.status, actionFailed: false };

    case 'terminal_event': {
      if (!isInProgress(state.status)) return state;
      // Ignore events that belong to another payment on the same terminal.
      if (state.paymentId !== null && action.event.paymentId !== state.paymentId) return state;
      const status = action.event.type === 'terminal_disconnected' ? 'disconnected' : action.event.status;
      return { ...state, paymentId: action.event.paymentId, status, actionFailed: false };
    }

    case 'connection_lost':
      if (!isInProgress(state.status)) return state;
      return { ...state, status: 'disconnected', actionFailed: false };

    case 'start_failed':
      if (state.status !== 'starting') return state;
      return { ...state, status: 'error', actionFailed: false };

    case 'resolved':
      if (!isInProgress(state.status) && state.status !== 'disconnected') return state;
      return { ...state, status: action.status, actionFailed: false };

    case 'action_failed':
      return { ...state, actionFailed: true };
  }
}
