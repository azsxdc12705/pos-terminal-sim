import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { ACTION_FAILED_DETAIL, CheckoutScreen } from '../src/CheckoutScreen';
import {
  cancelPayment,
  createPayment,
  openEventStream,
  PosRequestError,
  type PaymentStatus,
  type TerminalEvent,
} from '../src/posClient';

// Replace the network functions with mocks. Everything else (types, SCENARIOS, PosRequestError) stays real.
jest.mock('../src/posClient', () => ({
  ...jest.requireActual('../src/posClient'),
  createPayment: jest.fn(),
  cancelPayment: jest.fn(),
  openEventStream: jest.fn(),
}));

const mockCreatePayment = jest.mocked(createPayment);
const mockCancelPayment = jest.mocked(cancelPayment);
const mockOpenEventStream = jest.mocked(openEventStream);

type StreamHandlers = Parameters<typeof openEventStream>[0];

// A fake terminal: the test decides which events arrive and when the connection drops.
function fakeTerminal() {
  let handlers: StreamHandlers | null = null;
  const close = jest.fn();
  mockOpenEventStream.mockImplementation(async (h) => {
    handlers = h;
    return { close };
  });
  return {
    close,
    async send(type: TerminalEvent['type'], status: PaymentStatus, paymentId = 'pay_1') {
      await act(async () => handlers?.onEvent({ type, status, paymentId, at: new Date().toISOString() }));
    },
    async dropConnection() {
      await act(async () => handlers?.onClose());
    },
  };
}

function payment(paymentId: string, status: PaymentStatus) {
  return { paymentId, status, amountCents: 1250 };
}

const statusText = () => screen.getByTestId('status-text');

async function expectStatus(text: string) {
  await waitFor(() => expect(statusText()).toHaveTextContent(text));
}

async function typeAmount(text: string) {
  await fireEvent.changeText(screen.getByTestId('amount-input'), text);
}

async function payAndWaitForCard(amount = '12.50') {
  await typeAmount(amount);
  await fireEvent.press(screen.getByTestId('pay-button'));
  await expectStatus('Waiting for card');
}

beforeEach(() => {
  jest.resetAllMocks();
  mockCreatePayment.mockResolvedValue(payment('pay_1', 'awaiting_card'));
});

describe('Pay button', () => {
  it('is disabled when the amount is empty', async () => {
    await render(<CheckoutScreen />);
    expect(screen.getByTestId('pay-button')).toBeDisabled();
  });

  it.each(['0', '0.00', '-5', '12.345', 'abc', '1,000', '100000'])('is disabled for %j', async (amount) => {
    await render(<CheckoutScreen />);
    await typeAmount(amount);
    expect(screen.getByTestId('pay-button')).toBeDisabled();
  });

  it('is enabled for a valid amount and shows it', async () => {
    await render(<CheckoutScreen />);
    await typeAmount('12.50');
    expect(screen.getByTestId('pay-button')).toBeEnabled();
    expect(screen.getByTestId('pay-button')).toHaveTextContent('Pay $12.50');
  });

  it('sends the amount in cents with a new idempotency key', async () => {
    fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard('12.50');
    expect(mockCreatePayment).toHaveBeenCalledWith({
      amountCents: 1250,
      idempotencyKey: expect.any(String),
      scenario: null,
    });
  });

  it('is disabled while a payment is in progress', async () => {
    fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    expect(screen.getByTestId('pay-button')).toBeDisabled();
  });
});

describe('status text', () => {
  it('follows the events to Payment approved', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    expect(statusText()).toHaveTextContent('Ready');

    await payAndWaitForCard();
    await terminal.send('card_presented', 'awaiting_card');
    await terminal.send('processing', 'processing');
    expect(statusText()).toHaveTextContent('Processing payment');
    await terminal.send('approved', 'approved');

    expect(statusText()).toHaveTextContent('Payment approved');
    expect(terminal.close).toHaveBeenCalled(); // stops listening after the result
  });

  it('shows Payment declined with a message', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await terminal.send('declined', 'declined');

    expect(statusText()).toHaveTextContent('Payment declined');
    expect(screen.getByTestId('status-detail')).toHaveTextContent(/Ask for another card/);
  });

  it('shows Payment timed out with a message', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await terminal.send('timed_out', 'timed_out');

    expect(statusText()).toHaveTextContent('Payment timed out');
    expect(screen.getByTestId('status-detail')).toHaveTextContent(/did not respond in time/);
  });

  it('ignores events for another payment on the same terminal', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await terminal.send('approved', 'approved', 'pay_someone_else');

    expect(statusText()).toHaveTextContent('Waiting for card');
  });

  it('shows Payment not started when the server cannot be reached', async () => {
    fakeTerminal();
    mockCreatePayment.mockRejectedValue(new TypeError('Network request failed'));
    await render(<CheckoutScreen />);
    await typeAmount('12.50');
    await fireEvent.press(screen.getByTestId('pay-button'));

    await expectStatus('Payment not started');
    expect(screen.getByTestId('status-detail')).toHaveTextContent(/Could not reach the payment server/);
  });
});

describe('Cancel button', () => {
  it('is visible only while the payment is in progress', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    expect(screen.queryByTestId('cancel-button')).not.toBeOnTheScreen();

    await payAndWaitForCard();
    expect(screen.getByTestId('cancel-button')).toBeOnTheScreen();

    await terminal.send('processing', 'processing');
    expect(screen.getByTestId('cancel-button')).toBeOnTheScreen();

    await terminal.send('approved', 'approved');
    expect(screen.queryByTestId('cancel-button')).not.toBeOnTheScreen();
  });

  it('cancels the payment', async () => {
    fakeTerminal();
    mockCancelPayment.mockResolvedValue(payment('pay_1', 'canceled'));
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await fireEvent.press(screen.getByTestId('cancel-button'));

    await expectStatus('Payment canceled');
    expect(mockCancelPayment).toHaveBeenCalledWith('pay_1');
  });

  it('shows the real result when the payment finished before the cancel arrived (409)', async () => {
    fakeTerminal();
    mockCancelPayment.mockRejectedValue(new PosRequestError(409, 'already approved', 'approved'));
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await fireEvent.press(screen.getByTestId('cancel-button'));

    await expectStatus('Payment approved');
  });

  it('keeps the payment and shows a message when the server cannot be reached', async () => {
    fakeTerminal();
    mockCancelPayment.mockRejectedValue(new TypeError('Network request failed'));
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await fireEvent.press(screen.getByTestId('cancel-button'));

    await waitFor(() => expect(screen.getByTestId('status-detail')).toHaveTextContent(ACTION_FAILED_DETAIL));
    expect(statusText()).toHaveTextContent('Waiting for card');
    expect(screen.getByTestId('cancel-button')).toBeOnTheScreen();
  });
});

describe('Retry button', () => {
  it('is hidden before a failure and after an approval', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    expect(screen.queryByTestId('retry-button')).not.toBeOnTheScreen();

    await payAndWaitForCard();
    expect(screen.queryByTestId('retry-button')).not.toBeOnTheScreen();

    await terminal.send('approved', 'approved');
    expect(screen.queryByTestId('retry-button')).not.toBeOnTheScreen();
  });

  it('after a decline, starts a new payment with the same amount and a new key', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await terminal.send('declined', 'declined');

    mockCreatePayment.mockResolvedValue(payment('pay_2', 'awaiting_card'));
    await fireEvent.press(screen.getByTestId('retry-button'));
    await expectStatus('Waiting for card');

    expect(mockCreatePayment).toHaveBeenCalledTimes(2);
    const [first, second] = mockCreatePayment.mock.calls.map(([input]) => input);
    expect(second?.amountCents).toBe(first?.amountCents);
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });

  it('after a timeout, starts a new payment', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await terminal.send('timed_out', 'timed_out');

    await fireEvent.press(screen.getByTestId('retry-button'));
    await waitFor(() => expect(mockCreatePayment).toHaveBeenCalledTimes(2));
  });

  it('after a failed start, sends the same idempotency key again', async () => {
    fakeTerminal();
    mockCreatePayment.mockRejectedValueOnce(new TypeError('Network request failed'));
    await render(<CheckoutScreen />);
    await typeAmount('12.50');
    await fireEvent.press(screen.getByTestId('pay-button'));
    await expectStatus('Payment not started');

    await fireEvent.press(screen.getByTestId('retry-button'));
    await expectStatus('Waiting for card');

    const [first, second] = mockCreatePayment.mock.calls.map(([input]) => input);
    expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
  });
});

describe('lost connection', () => {
  async function payThenLoseConnection() {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await terminal.send('processing', 'processing');
    await terminal.dropConnection();
    return terminal;
  }

  it('shows Connection lost, blocks Pay, and offers Retry and Cancel', async () => {
    await payThenLoseConnection();

    expect(statusText()).toHaveTextContent('Connection lost');
    expect(screen.getByTestId('status-detail')).toHaveTextContent(/not confirmed/);
    expect(screen.getByTestId('pay-button')).toBeDisabled();
    expect(screen.getByTestId('retry-button')).toBeOnTheScreen();
    expect(screen.getByTestId('cancel-button')).toBeOnTheScreen();
  });

  it('treats a terminal_disconnected event the same way', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await terminal.send('terminal_disconnected', 'processing');

    expect(statusText()).toHaveTextContent('Connection lost');
  });

  it('Retry cancels the unconfirmed payment before starting a new one', async () => {
    await payThenLoseConnection();
    mockCancelPayment.mockResolvedValue(payment('pay_1', 'canceled'));
    mockCreatePayment.mockResolvedValue(payment('pay_2', 'awaiting_card'));

    await fireEvent.press(screen.getByTestId('retry-button'));
    await expectStatus('Waiting for card');

    expect(mockCancelPayment).toHaveBeenCalledWith('pay_1');
    const cancelOrder = mockCancelPayment.mock.invocationCallOrder[0] ?? 0;
    const secondCreateOrder = mockCreatePayment.mock.invocationCallOrder[1] ?? 0;
    expect(cancelOrder).toBeLessThan(secondCreateOrder);

    const [first, second] = mockCreatePayment.mock.calls.map(([input]) => input);
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });

  it('Retry shows the result instead of charging again when the payment had already gone through', async () => {
    await payThenLoseConnection();
    mockCancelPayment.mockRejectedValue(new PosRequestError(409, 'already approved', 'approved'));

    await fireEvent.press(screen.getByTestId('retry-button'));

    await expectStatus('Payment approved');
    expect(mockCreatePayment).toHaveBeenCalledTimes(1);
  });

  it('Retry keeps the payment unconfirmed when the server cannot be reached', async () => {
    await payThenLoseConnection();
    mockCancelPayment.mockRejectedValue(new TypeError('Network request failed'));

    await fireEvent.press(screen.getByTestId('retry-button'));

    await waitFor(() => expect(screen.getByTestId('status-detail')).toHaveTextContent(ACTION_FAILED_DETAIL));
    expect(statusText()).toHaveTextContent('Connection lost');
    expect(mockCreatePayment).toHaveBeenCalledTimes(1);
  });
});

describe('keyboard', () => {
  // The screen keeps the keyboard open after a button tap (keyboardShouldPersistTaps="handled").
  // Starting a payment must close it, or it can hide the lower part of the screen.
  it('closes when Pay is tapped', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    expect(dismiss).toHaveBeenCalledTimes(1);
    dismiss.mockRestore();
  });

  it('closes when Retry is tapped', async () => {
    const terminal = fakeTerminal();
    await render(<CheckoutScreen />);
    await payAndWaitForCard();
    await terminal.send('declined', 'declined');

    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await fireEvent.press(screen.getByTestId('retry-button'));
    await expectStatus('Waiting for card');
    expect(dismiss).toHaveBeenCalledTimes(1);
    dismiss.mockRestore();
  });
});

describe('dev-only scenario picker', () => {
  it('is shown in development', async () => {
    await render(<CheckoutScreen />);
    expect(screen.getByTestId('scenario-picker')).toBeOnTheScreen();
  });

  it('sends the chosen scenario with the payment', async () => {
    fakeTerminal();
    await render(<CheckoutScreen />);
    await fireEvent.press(screen.getByTestId('scenario-option-declined_card_error'));
    await payAndWaitForCard();

    expect(mockCreatePayment).toHaveBeenCalledWith(expect.objectContaining({ scenario: 'declined_card_error' }));
  });
});
