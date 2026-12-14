import { z } from 'zod';

// What the fake terminal should do with the next payment.
export const SCENARIOS = [
  'approved',
  'declined_insufficient_funds',
  'declined_card_error',
  'timeout',
  'disconnect_mid_transaction',
] as const;

export type Scenario = (typeof SCENARIOS)[number];

export const scenarioSchema = z.enum(SCENARIOS);

export const DEFAULT_SCENARIO: Scenario = 'approved';

export type DeclineReason = 'insufficient_funds' | 'card_error';

export function declineReasonFor(scenario: Scenario): DeclineReason | undefined {
  if (scenario === 'declined_insufficient_funds') return 'insufficient_funds';
  if (scenario === 'declined_card_error') return 'card_error';
  return undefined;
}
