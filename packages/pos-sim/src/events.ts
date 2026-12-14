import type { PaymentStatus } from './stateMachine.ts';

export type TerminalEventType =
  | 'card_presented'
  | 'processing'
  | 'approved'
  | 'declined'
  | 'timed_out'
  | 'canceled'
  | 'terminal_disconnected';

export type TerminalEvent = {
  type: TerminalEventType;
  paymentId: string;
  status: PaymentStatus;
  at: string; // ISO 8601 timestamp
};

// Close code sent when the fake terminal drops the connection.
// 4000 to 4999 are free for applications to use.
export const TERMINAL_DISCONNECTED_CLOSE_CODE = 4000;

// Only the two methods we need, so this file does not depend on a WebSocket library.
export type EventSocket = {
  send(data: string): void;
  close(code?: number, reason?: string): void;
};

// Keeps track of which sockets are listening to which terminal, and sends events to them.
export class EventHub {
  private socketsByTerminal = new Map<string, Set<EventSocket>>();

  subscribe(terminalId: string, socket: EventSocket): void {
    let sockets = this.socketsByTerminal.get(terminalId);
    if (sockets === undefined) {
      sockets = new Set();
      this.socketsByTerminal.set(terminalId, sockets);
    }
    sockets.add(socket);
  }

  unsubscribe(terminalId: string, socket: EventSocket): void {
    const sockets = this.socketsByTerminal.get(terminalId);
    if (sockets === undefined) return;
    sockets.delete(socket);
    if (sockets.size === 0) this.socketsByTerminal.delete(terminalId);
  }

  publish(terminalId: string, event: TerminalEvent): void {
    const message = JSON.stringify(event);
    for (const socket of this.socketsByTerminal.get(terminalId) ?? []) {
      socket.send(message);
    }
  }

  // Simulates the terminal dropping off the network: every listener of this terminal is closed.
  disconnectAll(terminalId: string): void {
    for (const socket of this.socketsByTerminal.get(terminalId) ?? []) {
      socket.close(TERMINAL_DISCONNECTED_CLOSE_CODE, 'terminal_disconnected');
    }
    this.socketsByTerminal.delete(terminalId);
  }
}

// Which event to send after a payment moves into a status. awaiting_card and idle send nothing.
export function eventTypeForStatus(status: PaymentStatus): TerminalEventType | undefined {
  switch (status) {
    case 'processing':
    case 'approved':
    case 'declined':
    case 'timed_out':
    case 'canceled':
      return status;
    default:
      return undefined;
  }
}
