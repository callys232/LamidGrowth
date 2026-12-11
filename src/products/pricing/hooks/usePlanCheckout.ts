import { useEffect, useState } from 'react';
import { api } from '../../../api';

export type PlanId = 'free' | 'personal' | 'professional' | 'team' | 'enterprise';
export type PlanInterval = 'monthly' | 'annual';

/** One entry of GET /api/plans (publicPlans in src/app/plans.mjs). */
export type PublicPlan = {
  id: PlanId;
  name: string;
  summary: string;
  seats: string[];
  members: { min?: number; max: number };
  perPerson: boolean;
  byQuote: boolean;
  selfServe: boolean;
  monthlyMinor: number | null;
  annualMinor: number | null;
  monthlyPoints: number | null;
  currency: string;
};

/** GET /api/plan (planView in src/app/plans.mjs) — the workspace's plan in force now. */
export type CurrentPlan = {
  plan: PlanId;
  name: string;
  status: string;
  interval: PlanInterval | null;
  people: number | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  seats: string[];
};

const PLAN_IDS: readonly string[] = ['free', 'personal', 'professional', 'team', 'enterprise'];
export const isPlanId = (value: string | null): value is PlanId =>
  value !== null && PLAN_IDS.includes(value);

/** Loads the plan list and this workspace's plan, and starts a Paystack checkout for a
 * self-serve plan. `available` is false where the server has no plan routes (the demo sandbox),
 * so the page can leave the plan panel out instead of showing an error. */
export function usePlanCheckout() {
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [current, setCurrent] = useState<CurrentPlan | null>(null);
  const [available, setAvailable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api<{ plans: PublicPlan[] }>('/plans', undefined, 'GET'),
      api<CurrentPlan>('/plan', undefined, 'GET'),
    ])
      .then(([list, mine]) => {
        if (cancelled) return;
        setPlans(list.plans);
        setCurrent(mine);
      })
      .catch(() => {
        if (!cancelled) setAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function checkout(plan: PlanId, interval: PlanInterval, people?: number) {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ authorizationUrl: string }>('/plan/checkout', {
        plan,
        interval,
        ...(people ? { people } : {}),
      });
      window.location.href = result.authorizationUrl;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return { plans, current, available, busy, error, checkout };
}
