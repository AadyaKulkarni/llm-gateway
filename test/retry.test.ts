import { describe, expect, it } from 'vitest';
import { backoffDelayMs, sleep } from '@/gateway/retry';

describe('backoffDelayMs', () => {
  const options = { baseDelayMs: 100, maxDelayMs: 1000 };

  it('grows exponentially up to the cap at the top of the jitter range', () => {
    const top = { ...options, random: () => 0.999999 };

    expect(backoffDelayMs(1, top)).toBe(99);
    expect(backoffDelayMs(2, top)).toBe(199);
    expect(backoffDelayMs(3, top)).toBe(399);
    expect(backoffDelayMs(10, top)).toBe(999);
  });

  it('returns zero when jitter is at its lower bound', () => {
    expect(backoffDelayMs(4, { ...options, random: () => 0 })).toBe(0);
  });
});

describe('sleep', () => {
  it('rejects immediately when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort(new Error('cancelled'));

    await expect(sleep(1000, controller.signal)).rejects.toThrow('cancelled');
  });

  it('rejects when aborted while waiting', async () => {
    const controller = new AbortController();
    const pending = sleep(1000, controller.signal);
    controller.abort(new Error('client left'));

    await expect(pending).rejects.toThrow('client left');
  });
});
