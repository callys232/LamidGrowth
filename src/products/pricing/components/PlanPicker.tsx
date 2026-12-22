import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../../shared/ui/Button';
import { Field } from '../../../shared/ui/Field';
import { SkeletonList } from '../../../shared/ui/Skeleton';
import { StatusPill } from '../../../shared/workspace/StatusPill';
import {
  isPlanId,
  usePlanCheckout,
  type PlanId,
  type PlanInterval,
} from '../hooks/usePlanCheckout';

const money = (minor: number, currency: string) =>
  `${currency === 'USD' ? '$' : `${currency} `}${(minor / 100).toLocaleString(undefined, {
    minimumFractionDigits: minor % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;

/** "Your plan" card: the plan in force, and checkout for the self-serve plans. `requested` is
 * the plan a visitor picked on the public /pricing page (carried through signup as ?plan=), so
 * they land here with it already chosen. The server re-quotes the price at checkout. */
export function PlanPicker({ requested }: { requested: string | null }) {
  const { plans, current, available, busy, error, checkout } = usePlanCheckout();
  const ref = useRef<HTMLElement>(null);
  const [choice, setChoice] = useState<PlanId | null>(null);
  const [interval, setInterval] = useState<PlanInterval>('monthly');
  const [people, setPeople] = useState(3);

  const selfServe = useMemo(() => plans.filter((p) => p.selfServe), [plans]);
  const selected = selfServe.find((p) => p.id === choice) ?? null;

  useEffect(() => {
    if (!plans.length || choice) return;
    const wanted = isPlanId(requested) && selfServe.some((p) => p.id === requested);
    setChoice(wanted ? (requested as PlanId) : (selfServe[0]?.id ?? null));
    if (wanted) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [plans, requested, choice, selfServe]);

  useEffect(() => {
    if (selected?.perPerson && selected.members.min)
      setPeople((n) => Math.min(selected.members.max, Math.max(selected.members.min!, n)));
  }, [selected]);

  if (!available) return null;

  const unit = selected
    ? interval === 'annual'
      ? selected.annualMinor
      : selected.monthlyMinor
    : null;
  const count = selected?.perPerson ? people : 1;
  const total = unit !== null ? unit * count : null;
  const onPlan = current && selected && current.plan === selected.id && current.status !== 'free';

  return (
    <section ref={ref} className="panel settings-card" id="plan" aria-labelledby="plan-title">
      <h3 id="plan-title">Your plan</h3>
      {!current ? (
        <SkeletonList rows={3} />
      ) : (
        <>
          <p>
            This workspace is on <strong>{current.name}</strong>{' '}
            <StatusPill status={current.status} />
            {current.periodEnd && (
              <>
                {' '}
                · {current.cancelAtPeriodEnd ? 'ends' : 'renews'}{' '}
                {new Date(current.periodEnd).toLocaleDateString()}
              </>
            )}
            . Engines open by seat: {current.seats.join(', ') || 'none'}.
          </p>
          {current.plan === 'enterprise' ? (
            <p>
              Enterprise is managed by agreement. <Link to="/contact">Talk to our team</Link> to
              change it.
            </p>
          ) : (
            <>
              <div role="radiogroup" aria-label="Choose a plan" className="plan-picker-options">
                {selfServe.map((plan) => (
                  <label key={plan.id} className="plan-picker-option">
                    <input
                      type="radio"
                      name="plan"
                      value={plan.id}
                      checked={choice === plan.id}
                      onChange={() => setChoice(plan.id)}
                    />
                    <span>
                      <strong>{plan.name}</strong>
                      {plan.monthlyMinor !== null && (
                        <>
                          {' '}
                          · {money(plan.monthlyMinor, plan.currency)}
                          {plan.perPerson ? ' per person' : ''} a month
                        </>
                      )}
                      <br />
                      <small>{plan.summary}</small>
                    </span>
                  </label>
                ))}
              </div>
              <div className="plan-picker-controls">
                <Field label="Billing">
                  <select
                    value={interval}
                    onChange={(e) => setInterval(e.target.value as PlanInterval)}
                  >
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual (2 months free)</option>
                  </select>
                </Field>
                {selected?.perPerson && (
                  <Field label="People">
                    <input
                      type="number"
                      min={selected.members.min}
                      max={selected.members.max}
                      value={people}
                      onChange={(e) => setPeople(Number(e.target.value))}
                    />
                  </Field>
                )}
                <Button
                  disabled={busy || !selected || Boolean(onPlan)}
                  onClick={() =>
                    selected &&
                    void checkout(selected.id, interval, selected.perPerson ? people : undefined)
                  }
                >
                  {onPlan
                    ? `You are on ${selected!.name}`
                    : selected && total !== null
                      ? `Continue to payment · ${money(total, selected.currency)}${
                          interval === 'annual' ? ' a year' : ' a month'
                        }`
                      : 'Choose a plan'}
                </Button>
              </div>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <p>
                <small>
                  Paid by card through Paystack and renewed automatically until you cancel. The
                  server confirms the final price before you pay.{' '}
                  <Link to="/pricing#plans">Compare plans</Link> ·{' '}
                  <Link to="/support">Get help</Link>
                </small>
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
