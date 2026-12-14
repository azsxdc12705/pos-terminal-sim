import { randomUUID } from 'node:crypto';
import { declineReasonFor, DEFAULT_SCENARIO, type DeclineReason, type Scenario } from './scenarios.ts';
import { transition, type PaymentEvent, type PaymentStatus } from './stateMachine.ts';

export type Payment = {
  paymentId: string;
  terminalId: string;
  amountCents: number;
  currency: 'USD';
  idempotencyKey: string;
  scenario: Scenario;
  status: PaymentStatus;
  declineReason: DeclineReason | null;
  createdAt: string;
  updatedAt: string;
};

export type TerminalSettings = {
  scenario: Scenario;
  delayMs: number | null; // when set, replaces every step delay for this terminal
};

export type NewPayment = {
  terminalId: string;
  amountCents: number;
  currency: 'USD';
  idempotencyKey: string;
  scenario: Scenario;
};

// In-memory storage. Everything is lost when the server stops, which is fine for a test double.
export class PaymentStore {
  // Called after every status change, so the server can push a WebSocket event.
  private onStatusChange: (payment: Payment) => void;
  private payments = new Map<string, Payment>();
  private paymentIdByIdempotencyKey = new Map<string, string>();
  private terminalSettings = new Map<string, TerminalSettings>();

  constructor(onStatusChange: (payment: Payment) => void = () => {}) {
    this.onStatusChange = onStatusChange;
  }

  get(paymentId: string): Payment | undefined {
    return this.payments.get(paymentId);
  }

  // Idempotency keys are scoped to a terminal, so two terminals may reuse the same key.
  findByIdempotencyKey(terminalId: string, idempotencyKey: string): Payment | undefined {
    const paymentId = this.paymentIdByIdempotencyKey.get(`${terminalId}:${idempotencyKey}`);
    return paymentId === undefined ? undefined : this.payments.get(paymentId);
  }

  create(input: NewPayment): Payment {
    const now = new Date().toISOString();
    const payment: Payment = {
      paymentId: `pay_${randomUUID()}`,
      ...input,
      status: 'idle',
      declineReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.payments.set(payment.paymentId, payment);
    this.paymentIdByIdempotencyKey.set(`${input.terminalId}:${input.idempotencyKey}`, payment.paymentId);
    return payment;
  }

  // The only place a payment's status changes. Throws InvalidTransitionError for a bad event.
  applyEvent(paymentId: string, event: PaymentEvent): Payment {
    const payment = this.payments.get(paymentId);
    if (payment === undefined) {
      throw new Error(`Unknown payment ${paymentId}`);
    }
    payment.status = transition(payment.status, event);
    payment.updatedAt = new Date().toISOString();
    if (event === 'decline') {
      payment.declineReason = declineReasonFor(payment.scenario) ?? null;
    }
    this.onStatusChange(payment);
    return payment;
  }

  getTerminalSettings(terminalId: string): TerminalSettings {
    return this.terminalSettings.get(terminalId) ?? { scenario: DEFAULT_SCENARIO, delayMs: null };
  }

  setTerminalSettings(terminalId: string, settings: TerminalSettings): void {
    this.terminalSettings.set(terminalId, settings);
  }
}
