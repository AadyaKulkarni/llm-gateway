import { describe, expect, it } from 'vitest';
import { CircuitBreaker } from '@/gateway/circuit-breaker';

function makeBreaker(clock: { now: number }, failureThreshold = 3) {
  return new CircuitBreaker('p', { failureThreshold, resetTimeoutMs: 100, now: () => clock.now });
}

describe('CircuitBreaker', () => {
  it('stays closed below the failure threshold', () => {
    const clock = { now: 0 };
    const breaker = makeBreaker(clock);

    breaker.recordFailure();
    breaker.recordFailure();

    expect(breaker.currentState).toBe('closed');
    expect(breaker.tryAcquire()).toBe(true);
  });

  it('opens after consecutive failures and rejects requests', () => {
    const clock = { now: 0 };
    const breaker = makeBreaker(clock);

    for (let i = 0; i < 3; i++) breaker.recordFailure();

    expect(breaker.currentState).toBe('open');
    expect(breaker.tryAcquire()).toBe(false);
  });

  it('resets the failure count after a success', () => {
    const clock = { now: 0 };
    const breaker = makeBreaker(clock);

    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordSuccess();
    breaker.recordFailure();
    breaker.recordFailure();

    expect(breaker.currentState).toBe('closed');
  });

  it('allows exactly one probe after the reset timeout', () => {
    const clock = { now: 0 };
    const breaker = makeBreaker(clock);
    for (let i = 0; i < 3; i++) breaker.recordFailure();

    clock.now = 100;

    expect(breaker.tryAcquire()).toBe(true);
    expect(breaker.currentState).toBe('half_open');
    expect(breaker.tryAcquire()).toBe(false);
  });

  it('closes when the probe succeeds', () => {
    const clock = { now: 0 };
    const breaker = makeBreaker(clock);
    for (let i = 0; i < 3; i++) breaker.recordFailure();
    clock.now = 100;
    breaker.tryAcquire();

    breaker.recordSuccess();

    expect(breaker.currentState).toBe('closed');
    expect(breaker.tryAcquire()).toBe(true);
  });

  it('reopens when the probe fails', () => {
    const clock = { now: 0 };
    const breaker = makeBreaker(clock);
    for (let i = 0; i < 3; i++) breaker.recordFailure();
    clock.now = 100;
    breaker.tryAcquire();

    breaker.recordFailure();

    expect(breaker.currentState).toBe('open');
    clock.now = 150;
    expect(breaker.tryAcquire()).toBe(false);
  });

  it('frees the probe slot when an attempt is released without a verdict', () => {
    const clock = { now: 0 };
    const breaker = makeBreaker(clock);
    for (let i = 0; i < 3; i++) breaker.recordFailure();
    clock.now = 100;
    breaker.tryAcquire();

    breaker.release();

    expect(breaker.tryAcquire()).toBe(true);
  });
});
