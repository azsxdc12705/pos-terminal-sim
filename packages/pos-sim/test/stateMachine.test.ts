import { describe, expect, it } from 'vitest';
import {
  InvalidTransitionError,
  isFinal,
  PAYMENT_STATUSES,
  transition,
  type PaymentEvent,
  type PaymentStatus,
} from '../src/stateMachine.ts';

const EVENTS: PaymentEvent[] = ['start', 'card_presented', 'approve', 'decline', 'time_out', 'cancel'];

// Written out by hand on purpose, so a mistake in the source table cannot hide in the test.
const VALID: Array<[PaymentStatus, PaymentEvent, PaymentStatus]> = [
  ['idle', 'start', 'awaiting_card'],
  ['idle', 'cancel', 'canceled'],
  ['awaiting_card', 'card_presented', 'processing'],
  ['awaiting_card', 'cancel', 'canceled'],
  ['processing', 'approve', 'approved'],
  ['processing', 'decline', 'declined'],
  ['processing', 'time_out', 'timed_out'],
  ['processing', 'cancel', 'canceled'],
];

const isValid = (from: PaymentStatus, event: PaymentEvent) =>
  VALID.some(([f, e]) => f === from && e === event);

// Every (status, event) pair that is not in VALID must be rejected.
const INVALID: Array<[PaymentStatus, PaymentEvent]> = PAYMENT_STATUSES.flatMap((from) =>
  EVENTS.filter((event) => !isValid(from, event)).map((event): [PaymentStatus, PaymentEvent] => [from, event]),
);

describe('transition', () => {
  it.each(VALID)('%s + %s -> %s', (from, event, expected) => {
    expect(transition(from, event)).toBe(expected);
  });

  it.each(INVALID)('%s + %s throws InvalidTransitionError', (from, event) => {
    expect(() => transition(from, event)).toThrow(InvalidTransitionError);
  });

  it('covers every status and event pair', () => {
    expect(VALID.length + INVALID.length).toBe(PAYMENT_STATUSES.length * EVENTS.length);
  });

  it('puts the from state and event on the error', () => {
    try {
      transition('approved', 'cancel');
      expect.unreachable('transition should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidTransitionError);
      const typed = error as InvalidTransitionError;
      expect(typed.from).toBe('approved');
      expect(typed.event).toBe('cancel');
      expect(typed.message).toBe('Cannot apply "cancel" when payment is "approved"');
    }
  });
});

describe('isFinal', () => {
  it.each<[PaymentStatus, boolean]>([
    ['idle', false],
    ['awaiting_card', false],
    ['processing', false],
    ['approved', true],
    ['declined', true],
    ['timed_out', true],
    ['canceled', true],
  ])('%s -> %s', (status, expected) => {
    expect(isFinal(status)).toBe(expected);
  });
});
