import { describe, expect, it } from 'vitest';
import { effectivePlan, exceedsQuota, type SubscriptionStatus } from './billing';

const now = new Date('2026-06-10T12:00:00Z');
const plan = (status: SubscriptionStatus, periodEnd: string) =>
  effectivePlan({ planCode: 'PRO', status, periodEnd: new Date(periodEnd) }, now);

describe('geçerli plan', () => {
  it('süre bitmeden abonelikteki plandır', () => {
    for (const status of ['TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELED'] as const) {
      expect(plan(status, '2026-06-10T12:00:01Z')).toBe('PRO');
    }
  });

  it('deneme ve iptal süre bitince, yenilenen abonelik üç gün sonra Starter olur', () => {
    expect(plan('TRIAL', '2026-06-10T12:00:00Z')).toBe('STARTER');
    expect(plan('CANCELED', '2026-06-10T12:00:00Z')).toBe('STARTER');
    expect(plan('ACTIVE', '2026-06-07T12:00:01Z')).toBe('PRO');
    expect(plan('PAST_DUE', '2026-06-07T12:00:00Z')).toBe('STARTER');
  });
});

it('sınır tam dolana kadar ekleme serbesttir', () => {
  expect(exceedsQuota(4, 1, 5)).toBe(false);
  expect(exceedsQuota(5, 1, 5)).toBe(true);
  expect(exceedsQuota(9, 1, 5)).toBe(true);
});
