// Payment state machine. Pure functions only: no timers, no network, no storage.
//
//   idle -> awaiting_card -> processing -> approved | declined | timed_out
//   cancel is allowed from any state that is not final.

export const PAYMENT_STATUSES = [
  'idle',
  'awaiting_card',
  'processing',
  'approved',
  'declined',
  'timed_out',
  'canceled',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type PaymentEvent =
  | 'start'
  | 'card_presented'
  | 'approve'
  | 'decline'
  | 'time_out'
  | 'cancel';

const FINAL_STATUSES: readonly PaymentStatus[] = ['approved', 'declined', 'timed_out', 'canceled'];

// For each status, which events are allowed and where they lead.
// Anything missing from this table is an invalid transition.
const TRANSITIONS: Record<PaymentStatus, Partial<Record<PaymentEvent, PaymentStatus>>> = {
  idle: { start: 'awaiting_card', cancel: 'canceled' },
  awaiting_card: { card_presented: 'processing', cancel: 'canceled' },
  processing: { approve: 'approved', decline: 'declined', time_out: 'timed_out', cancel: 'canceled' },
  approved: {},
  declined: {},
  timed_out: {},
  canceled: {},
};

export class InvalidTransitionError extends Error {
  readonly from: PaymentStatus;
  readonly event: PaymentEvent;

  constructor(from: PaymentStatus, event: PaymentEvent) {
    super(`Cannot apply "${event}" when payment is "${from}"`);
    this.name = 'InvalidTransitionError';
    this.from = from;
    this.event = event;
  }
}

export function isFinal(status: PaymentStatus): boolean {
  return FINAL_STATUSES.includes(status);
}

export function transition(from: PaymentStatus, event: PaymentEvent): PaymentStatus {
  const next = TRANSITIONS[from][event];
  if (next === undefined) {
    throw new InvalidTransitionError(from, event);
  }
  return next;
}
