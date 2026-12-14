// How long each step of the fake terminal takes, in milliseconds.
// Tests set every delay to 0 so they never wait on real time.
export type StepDelays = {
  cardPresentedMs: number; // awaiting_card -> processing
  processingMs: number; // processing -> approved or declined
  timeoutMs: number; // processing -> timed_out (timeout scenario only)
};

export type ServerConfig = {
  delays: StepDelays;
  logger: boolean;
};

export const DEFAULT_CONFIG: ServerConfig = {
  delays: { cardPresentedMs: 500, processingMs: 1000, timeoutMs: 3000 },
  logger: true,
};
