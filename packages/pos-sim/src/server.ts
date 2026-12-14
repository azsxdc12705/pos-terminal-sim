import Fastify, { type FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import { z } from 'zod';
import type { ServerConfig, StepDelays } from './config.ts';
import { EventHub, eventTypeForStatus } from './events.ts';
import { scenarioSchema } from './scenarios.ts';
import { runPayment } from './simulator.ts';
import { InvalidTransitionError } from './stateMachine.ts';
import { PaymentStore } from './store.ts';

const createPaymentBody = z.object({
  amountCents: z.number().int().positive(),
  currency: z.literal('USD'),
  idempotencyKey: z.string().min(1).max(255),
});

const setScenarioBody = z.object({
  scenario: scenarioSchema,
  delayMs: z.number().int().min(0).max(600_000).optional(),
});

type TerminalParams = { Params: { terminalId: string } };
type PaymentParams = { Params: { paymentId: string } };

function validationError(error: z.ZodError) {
  return {
    error: 'validation_error',
    message: 'Request is invalid',
    details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  };
}

export type PosServer = {
  app: FastifyInstance;
  // Test helper: resolves when the fake terminal has finished its steps for this payment.
  waitForPaymentRun: (paymentId: string) => Promise<void>;
};

export function buildServer(config: ServerConfig): PosServer {
  const app = Fastify({ logger: config.logger });
  const hub = new EventHub();
  // Every status change becomes a WebSocket event for that payment's terminal.
  const store = new PaymentStore((payment) => {
    const type = eventTypeForStatus(payment.status);
    if (type === undefined) return;
    hub.publish(payment.terminalId, {
      type,
      paymentId: payment.paymentId,
      status: payment.status,
      at: payment.updatedAt,
    });
  });
  const runs = new Map<string, Promise<void>>();
  const shutdown = new AbortController();

  app.addHook('onClose', async () => {
    shutdown.abort();
  });

  function delaysFor(terminalId: string): StepDelays {
    const { delayMs } = store.getTerminalSettings(terminalId);
    if (delayMs === null) return config.delays;
    return { cardPresentedMs: delayMs, processingMs: delayMs, timeoutMs: delayMs };
  }

  app.post<TerminalParams>('/terminals/:terminalId/payments', async (request, reply) => {
    const { terminalId } = request.params;

    const body = createPaymentBody.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send(validationError(body.error));
    }

    // Optional per-request override, so a test can pick the outcome without the control endpoint.
    let scenario = store.getTerminalSettings(terminalId).scenario;
    const header = request.headers['x-scenario'];
    if (header !== undefined) {
      const parsed = scenarioSchema.safeParse(header);
      if (!parsed.success) {
        return reply.code(400).send(validationError(parsed.error));
      }
      scenario = parsed.data;
    }

    // Same idempotency key again: return the payment we already have, do not charge twice.
    const existing = store.findByIdempotencyKey(terminalId, body.data.idempotencyKey);
    if (existing !== undefined) {
      return reply.code(200).send(existing);
    }

    const payment = store.create({ terminalId, ...body.data, scenario });
    store.applyEvent(payment.paymentId, 'start');

    const run = runPayment({
      store,
      hub,
      paymentId: payment.paymentId,
      delays: delaysFor(terminalId),
      signal: shutdown.signal,
    }).catch(
      (error: unknown) => {
        app.log.error({ err: error, paymentId: payment.paymentId }, 'payment run failed');
      },
    );
    runs.set(payment.paymentId, run);

    return reply.code(202).send(payment);
  });

  app.get<PaymentParams>('/payments/:paymentId', async (request, reply) => {
    const payment = store.get(request.params.paymentId);
    if (payment === undefined) {
      return reply.code(404).send({ error: 'payment_not_found', message: 'No payment with this id' });
    }
    return payment;
  });

  app.post<PaymentParams>('/payments/:paymentId/cancel', async (request, reply) => {
    const payment = store.get(request.params.paymentId);
    if (payment === undefined) {
      return reply.code(404).send({ error: 'payment_not_found', message: 'No payment with this id' });
    }
    try {
      return store.applyEvent(payment.paymentId, 'cancel');
    } catch (error) {
      if (error instanceof InvalidTransitionError) {
        return reply.code(409).send({
          error: 'invalid_transition',
          message: `Payment is already ${payment.status} and cannot be canceled`,
          status: payment.status,
        });
      }
      throw error;
    }
  });

  // Test control endpoint: choose what this terminal does with its next payments.
  app.post<TerminalParams>('/__control/terminals/:terminalId/scenario', async (request, reply) => {
    const body = setScenarioBody.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send(validationError(body.error));
    }
    const { terminalId } = request.params;
    const settings = { scenario: body.data.scenario, delayMs: body.data.delayMs ?? null };
    store.setTerminalSettings(terminalId, settings);
    return { terminalId, ...settings };
  });

  // WebSocket routes must be added after the plugin is loaded, so they live inside register().
  app.register(websocket);
  app.register(async (instance) => {
    instance.get<TerminalParams>('/terminals/:terminalId/events', { websocket: true }, (socket, request) => {
      const { terminalId } = request.params;
      hub.subscribe(terminalId, socket);
      socket.on('close', () => hub.unsubscribe(terminalId, socket));
    });
  });

  return {
    app,
    waitForPaymentRun: async (paymentId) => {
      await runs.get(paymentId);
    },
  };
}
