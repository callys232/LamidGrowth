import { Button } from '../../../shared/ui/Button';
import { Field } from '../../../shared/ui/Field';
import type { useIntelligencePage } from '../hooks/useIntelligencePage';

export function IntelligencePolicySlide({
  settings,
  policy,
  state,
  configure,
  busy,
  specialists,
}: Pick<
  ReturnType<typeof useIntelligencePage>,
  'settings' | 'policy' | 'state' | 'configure' | 'busy' | 'specialists'
>) {
  return (
    <>
      {settings && policy && state.permissions.includes('workspace:manage') && (
        <section className="panel settings-card ai-rules-card">
          <h2>Your AI rules</h2>
          <form key={policy.version} onSubmit={configure}>
            <label className="checkbox-field">
              <input
                name="enabled"
                type="checkbox"
                defaultChecked={policy.enabled}
                disabled={!policy.configured || !policy.accountEligible}
              />
              Allow external AI in this workspace
            </label>
            <Field label="Daily AI request limit">
              <input
                name="dailyLimit"
                type="number"
                min={1}
                max={100}
                required
                defaultValue={policy.dailyLimit}
              />
            </Field>
            <Field label="Maximum points per AI or specialist request">
              <input
                name="maxPointsPerRequest"
                type="number"
                min={0}
                max={10000}
                required
                defaultValue={policy.rules.maxPointsPerRequest}
              />
            </Field>
            <fieldset>
              <legend>Allowed features</legend>
              {(
                [
                  ['pathways', 'Suggest goal pathways'],
                  ['reviews', 'Review goals'],
                  ['specialists', 'Use Companion specialists'],
                  ['documents', 'Draft documents'],
                  ['deliverableReviews', 'Review deliverables'],
                  ['workflowCommands', 'Control workflows through Companion'],
                  ['briefings', 'Prepare dashboard briefings'],
                  ['goalPlans', 'Plan goals with AI'],
                  ['agentSessions', 'Run multi-step AI sessions'],
                  ['learnFromOutcomes', 'Learn from what worked to rank suggestions and plans'],
                  ['humanHandoffs', 'Create requests for human expert review'],
                ] as const
              ).map(([key, label]) => (
                <label className="checkbox-field" key={key}>
                  <input name={key} type="checkbox" defaultChecked={policy.rules[key]} />
                  {label}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>Companion specialists</legend>
              <Field label="When the Companion picks a paid specialist">
                <select name="specialistRuns" defaultValue={policy.rules.specialistRuns}>
                  <option value="ask">Show me which one and its price first</option>
                  <option value="allow">Run it straight away</option>
                </select>
              </Field>
              {specialists.length > 0 && <p>Specialists this workspace may use:</p>}
              {specialists.map((s) => (
                <label className="checkbox-field" key={s.id}>
                  <input
                    name="enabledSpecialists"
                    value={s.id}
                    type="checkbox"
                    defaultChecked={!policy.rules.blockedSpecialists.includes(s.id)}
                  />
                  {s.name}
                  {s.pointsCost > 0 ? ` · ${s.pointsCost} points` : ' · free'}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>Multi-step AI sessions</legend>
              <Field label="Most steps a session may take">
                <input
                  name="maxSessionSteps"
                  type="number"
                  min={1}
                  max={6}
                  required
                  defaultValue={policy.rules.maxSessionSteps}
                />
              </Field>
              {(
                [
                  ['lookups', 'Look up your saved records and goal status (free)'],
                  ['toolRuns', 'Run catalog tools (charges points)'],
                  ['consults', 'Consult specialists (charges points)'],
                ] as const
              ).map(([key, label]) => (
                <Field key={key} label={label}>
                  <select name={`sessions.${key}`} defaultValue={policy.rules.sessions[key]}>
                    <option value="block">Never</option>
                    <option value="ask">Ask me before each one</option>
                    <option value="allow">Allow within the session's budget</option>
                  </select>
                </Field>
              ))}
              <p>
                With “Ask me”, a session pauses at that step until you approve, decline or stop it.
                Sessions never change your goals, actions or workflows, and never spend more than
                the budget you give them.
              </p>
            </fieldset>
            <fieldset>
              <legend>Data AI may read</legend>
              {(
                [
                  ['objective', 'Goals and their context'],
                  ['action', 'Actions'],
                  ['knowledge', 'Knowledge'],
                  ['progress', 'Progress evidence'],
                  ['review', 'Reflections'],
                  ['notification', 'Notifications'],
                  ['job', 'Jobs'],
                  ['proposal', 'Proposals'],
                  ['submission', 'Deliverable submissions'],
                  ['kpi', 'KPIs'],
                  ['opportunity', 'Opportunities'],
                  ['experiment', 'Experiments'],
                  ['tool_result', 'Engine results'],
                ] as const
              ).map(([key, label]) => (
                <label className="checkbox-field" key={key}>
                  <input
                    name="allowedSources"
                    value={key}
                    type="checkbox"
                    defaultChecked={policy.rules.allowedSources.includes(key)}
                  />
                  {label}
                </label>
              ))}
              <p>
                Your request text is also sent when you consent. Excluding a data type prevents
                automatic sharing; avoid copying excluded data into your request.
              </p>
            </fieldset>
            <fieldset>
              <legend>Changes automated workflows may make</legend>
              {(
                [
                  ['action.prepare', 'Create actions'],
                  ['progress.snapshot', 'Record progress'],
                  ['review.reminder', 'Create reminders'],
                  ['capability.run', 'Run engines (charges points)'],
                ] as const
              ).map(([key, label]) => (
                <Field key={key} label={label}>
                  <select name={key} defaultValue={policy.rules.changes[key]}>
                    <option value="block">Never allow</option>
                    <option value="ask">Ask before each change</option>
                    <option value="allow">Allow in workflows I authorize</option>
                  </select>
                </Field>
              ))}
              <p>
                Allow applies only to the steps and inputs in a workflow you explicitly start, until
                its expiry. Changing these rules takes effect before the next step. Goal edits,
                deletion, dates, and budgets are controlled directly by people.
              </p>
            </fieldset>
            <fieldset>
              <legend>Moving goals forward</legend>
              <Field label="When a tool result shows a goal can move to its next stage">
                <select name="goal.advance" defaultValue={policy.rules.changes['goal.advance']}>
                  <option value="block">Never move my goals</option>
                  <option value="ask">Ask me after each result</option>
                  <option value="allow">Move them automatically</option>
                </select>
              </Field>
              <p>
                This covers results from any tool, specialist or workflow run for a goal. Moves are
                one stage at a time, logged, and never make a goal active, achieved or abandoned:
                those stay your decision.
              </p>
            </fieldset>
            <Field label="Planning preferences for AI">
              <textarea
                name="instructions"
                rows={4}
                maxLength={2000}
                defaultValue={policy.rules.instructions}
                placeholder="For example: favour low-cost experiments and ask when a constraint is unclear."
              />
            </Field>
            <p>
              These preferences guide suggestions. The permissions above are enforced by the server
              and cannot be changed by an AI response.
            </p>
            <p>
              Requests, including failed attempts, count toward this limit. Each request still
              requires the sender's consent. Disabling external AI prevents new requests and
              discards responses from requests still in progress.
            </p>
            <Button type="submit" disabled={busy}>
              Save AI rules
            </Button>
          </form>
        </section>
      )}
    </>
  );
}
