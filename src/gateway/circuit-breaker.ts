export type BreakerState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerOptions {
  /** Consecutive failures that open the circuit. */
  failureThreshold: number;
  /** How long the circuit stays open before one probe request is allowed. */
  resetTimeoutMs: number;
  /** Injectable clock, so tests and simulations control time. */
  now?: () => number;
}

/**
 * Stops sending traffic to a provider that keeps failing, so requests fail over
 * immediately instead of waiting on a timeout each time.
 *
 * closed --(N consecutive failures)--> open --(reset timeout)--> half_open
 * half_open --(probe succeeds)--> closed
 * half_open --(probe fails)--> open
 */
export class CircuitBreaker {
  private state: BreakerState = 'closed';
  private consecutiveFailures = 0;
  private openedAt = 0;
  private probeInFlight = false;
  private readonly now: () => number;

  constructor(
    readonly name: string,
    private readonly options: CircuitBreakerOptions,
  ) {
    this.now = options.now ?? Date.now;
  }

  get currentState(): BreakerState {
    return this.state;
  }

  /** Returns true if a request may be sent to this provider right now. */
  tryAcquire(): boolean {
    if (this.state === 'closed') return true;

    if (this.state === 'open') {
      if (this.now() - this.openedAt < this.options.resetTimeoutMs) return false;
      this.state = 'half_open';
      this.probeInFlight = false;
    }

    // half_open: allow exactly one probe at a time.
    if (this.probeInFlight) return false;
    this.probeInFlight = true;
    return true;
  }

  recordSuccess(): void {
    this.state = 'closed';
    this.consecutiveFailures = 0;
    this.probeInFlight = false;
  }

  recordFailure(): void {
    this.probeInFlight = false;
    if (this.state === 'half_open') {
      this.open();
      return;
    }
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.options.failureThreshold) this.open();
  }

  /** Ends an attempt without a verdict, such as when the client disconnects. */
  release(): void {
    this.probeInFlight = false;
  }

  private open(): void {
    this.state = 'open';
    this.openedAt = this.now();
    this.consecutiveFailures = 0;
    this.probeInFlight = false;
  }
}
