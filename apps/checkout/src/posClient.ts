// All networking with the pos-sim server lives in this file. The UI never calls fetch or
// WebSocket directly, so component tests can replace this whole module with a mock.
//
// The types below are copied from pos-sim on purpose. Sharing them would need a shared package,
// which is more setup than this small project needs.

// iOS Simulator: http://localhost:4000. Android Emulator: http://10.0.2.2:4000 (see README).
export const POS_URL = process.env.EXPO_PUBLIC_POS_URL ?? 'http://localhost:4000';
export const TERMINAL_ID = process.env.EXPO_PUBLIC_TERMINAL_ID ?? 'terminal-1';

const REQUEST_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 5_000;

export const SCENARIOS = [
  'approved',
  'declined_insufficient_funds',
  'declined_card_error',
  'timeout',
  'disconnect_mid_transaction',
] as const;

export type Scenario = (typeof SCENARIOS)[number];

export type PaymentStatus =
  | 'awaiting_card'
  | 'processing'
  | 'approved'
  | 'declined'
  | 'timed_out'
  | 'canceled';

export type Payment = {
  paymentId: string;
  status: PaymentStatus;
  amountCents: number;
};

export type TerminalEvent = {
  type:
    | 'card_presented'
    | 'processing'
    | 'approved'
    | 'declined'
    | 'timed_out'
    | 'canceled'
    | 'terminal_disconnected';
  paymentId: string;
  status: PaymentStatus;
  at: string;
};

// Thrown when the server answers with an error status (4xx or 5xx).
// A network failure or timeout throws a normal Error instead.
export class PosRequestError extends Error {
  readonly httpStatus: number;
  // Set when the server says which status the payment is in, for example on a 409 from cancel.
  readonly paymentStatus: PaymentStatus | null;

  constructor(httpStatus: number, message: string, paymentStatus: PaymentStatus | null) {
    super(message);
    this.name = 'PosRequestError';
    this.httpStatus = httpStatus;
    this.paymentStatus = paymentStatus;
  }
}

async function request(path: string, init: RequestInit): Promise<Payment> {
  // Without a timeout, a wrong server address can leave the app waiting for a long time.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${POS_URL}${path}`, { ...init, signal: controller.signal });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new PosRequestError(
        response.status,
        body?.message ?? `Request failed with status ${response.status}`,
        body?.status ?? null,
      );
    }
    return body as Payment;
  } finally {
    clearTimeout(timer);
  }
}

export function createPayment(input: {
  amountCents: number;
  idempotencyKey: string;
  scenario: Scenario | null;
}): Promise<Payment> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (input.scenario !== null) {
    headers['x-scenario'] = input.scenario;
  }
  return request(`/terminals/${TERMINAL_ID}/payments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      amountCents: input.amountCents,
      currency: 'USD',
      idempotencyKey: input.idempotencyKey,
    }),
  });
}

export function cancelPayment(paymentId: string): Promise<Payment> {
  return request(`/payments/${paymentId}/cancel`, { method: 'POST' });
}

export type EventStream = {
  close: () => void;
};

// Opens the terminal's WebSocket and resolves once it is open, so the caller can start a payment
// knowing no event will be missed. onClose is only called if the server closes the connection,
// not when the caller calls close().
export function openEventStream(handlers: {
  onEvent: (event: TerminalEvent) => void;
  onClose: () => void;
}): Promise<EventStream> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${POS_URL.replace(/^http/, 'ws')}/terminals/${TERMINAL_ID}/events`);
    let opened = false;

    const timer = setTimeout(() => {
      if (!opened) {
        socket.close();
        reject(new Error('Timed out connecting to the terminal'));
      }
    }, CONNECT_TIMEOUT_MS);

    socket.onopen = () => {
      opened = true;
      clearTimeout(timer);
      resolve({
        close: () => {
          socket.onclose = null;
          socket.onmessage = null;
          socket.close();
        },
      });
    };
    socket.onmessage = (message) => {
      handlers.onEvent(JSON.parse(String(message.data)) as TerminalEvent);
    };
    socket.onclose = () => {
      clearTimeout(timer);
      if (opened) {
        handlers.onClose();
      } else {
        reject(new Error('Could not connect to the terminal'));
      }
    };
  });
}
