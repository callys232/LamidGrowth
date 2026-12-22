import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Cpu, Lock } from 'lucide-react';
import { api } from '../../../api';
import { Button } from '../../../shared/ui/Button';
import { Empty } from '../../../shared/ui/Empty';
import { SkeletonList } from '../../../shared/ui/Skeleton';
import { PageHeader } from '../../../shared/workspace/ui/PageHeader';
import type { Kpi } from '../../workspace/overview/overviewModel';
import { readDemoSession } from '../../workspace/sandbox/demoSession';
import { useEngineCatalog, type EngineSummary } from '../hooks/useEngineCatalog';
import { useEngineRun } from '../hooks/useEngineRun';
import { AREAS, areaOf, ToolCatalog } from '../components/ToolCatalog';
import { AssessmentForm } from '../components/AssessmentForm';
import { FinancialForm } from '../components/FinancialForm';
import { TimeseriesForm } from '../components/TimeseriesForm';
import { NarrativeForm } from '../components/NarrativeForm';
import { RosterForm } from '../components/RosterForm';
import { ScenarioSimpleForm } from '../components/ScenarioSimpleForm';
import { DecisionQualityForm } from '../components/DecisionQualityForm';
import { GrowthPathwaysForm } from '../components/GrowthPathwaysForm';
import { BenchStrengthForm } from '../components/BenchStrengthForm';
import { ScenarioDecisionForm } from '../components/ScenarioDecisionForm';
import { RoadmapForm } from '../components/RoadmapForm';
import { OptimisationForm } from '../components/OptimisationForm';
import { SelectorForm } from '../components/SelectorForm';
import { ConflictForm } from '../components/ConflictForm';
import { SchemaForm } from '../components/SchemaForm';
import { AnchoredForm } from '../components/AnchoredForm';
import { EngineResultView } from '../components/EngineResultView';
import { EngineScope } from '../components/EngineScope';
import { useWorkspace } from '../../workspace/components/WorkspaceShell';
import { useActiveGoal, STAGE_LABEL } from '../../../shared/workspace/useActiveGoal';
import { GoalBar } from '../../../shared/workspace/GoalBar';
import { GoalNavigator } from '../../../shared/workspace/GoalNavigator';
import { confirmAdvance, type GoalAdvance } from '../../../shared/workspace/navigator';
import type { Objective } from '../../../types';
import './engines-page.css';

/** /os/engines — the standards-based tool catalog, with tools built on recognised methods
 * (see server: src/app/toolCatalog/*, src/app/engines.mjs). Every run charges points and returns
 * deterministic arithmetic — no tool on this page produces a number a model invented. */
type Coverage = {
  totalEntries: number;
  validation: {
    implemented: number;
    calculationTested: number;
    methodReviewed: number;
    taskEvaluated: number;
    operationallyTested: number;
  };
  byArchetype: Record<string, number>;
};

export function EnginesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { catalog, error } = useEngineCatalog();
  const selected = useMemo(() => {
    // ?tool= is the old parameter name; links already shared with it keep working.
    const code = searchParams.get('engine') ?? searchParams.get('tool');
    return catalog?.engines.find((engine) => engine.code === code) ?? null;
  }, [catalog, searchParams]);
  const { state, refresh, notify } = useWorkspace();
  const { goal, goals, setGoal } = useActiveGoal(state.workspace.id, state.objectives);
  const [goalRefresh, setGoalRefresh] = useState(0);
  const run = useEngineRun(selected?.code ?? null, false, goal?.id);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  useEffect(() => {
    api<Coverage>('/engines/catalog/coverage', undefined, 'GET')
      .then(setCoverage)
      .catch(() => {});
  }, []);
  // Opening a tool is a navigation: linkable, and the back button returns to the catalog.
  const open = (engine: EngineSummary | null) => {
    const next = new URLSearchParams(searchParams);
    next.delete('tool');
    if (engine) next.set('engine', engine.code);
    else next.delete('engine');
    setSearchParams(next);
    window.scrollTo({ top: 0 });
  };
  /** Opens a tool by code, from a goal suggestion on this page. */
  const pickTool = (code: string) => {
    const engine = catalog?.engines.find((e) => e.code === code);
    if (!engine) notify('That tool is not included in your plan yet.');
    else open(engine);
  };
  const goalBar = (
    <GoalBar goal={goal} goals={goals} onChange={setGoal} refreshKey={goalRefresh} />
  );

  const locked = catalog?.locked ?? [];
  const total = catalog?.engines.length ?? 0;
  const kpis: Kpi[] = [
    {
      domain: 'intelligence',
      label: 'Engines available',
      value: String(total),
      hint: catalog?.locked?.length
        ? `${catalog.locked.length} more with another seat`
        : 'All included in your plan',
      to: '/os/engines',
    },
    {
      domain: 'intelligence',
      label: 'Subject areas',
      value: String(AREAS.filter((a) => catalog?.engines.some((e) => e.area === a.name)).length),
      hint: 'Strategy to finance',
      to: '/os/engines',
    },
    {
      domain: 'money',
      label: 'Figures hand-checked',
      value: coverage ? String(coverage.validation.calculationTested) : '—',
      hint: 'Results matched to worked answers',
      to: '/os/engines',
    },
    {
      domain: 'work',
      label: 'Methods reviewed',
      value: coverage ? String(coverage.validation.methodReviewed) : '—',
      hint: 'Independently reviewed so far',
      to: '/os/engines',
    },
  ];

  if (selected) {
    const meta = areaOf(selected.area);
    const Icon = meta?.icon ?? Cpu;
    return (
      <div
        className="ws-page ws-workbench"
        data-domain={meta?.tone ?? 'intelligence'}
        data-scroll-feedback="off"
      >
        <button type="button" className="ws-back" onClick={() => open(null)}>
          <ArrowLeft size={15} aria-hidden="true" /> All engines
        </button>
        <header className="ws-workbench-head">
          <span className="ws-tool-icon ws-workbench-icon" aria-hidden="true">
            <Icon size={22} />
          </span>
          <div>
            <span className="ws-workbench-eyebrow">
              {selected.area ?? selected.homeEngine} ·{' '}
              {readDemoSession()
                ? 'Demo run — no account points charged'
                : `${selected.pointsCost} points per run`}
            </span>
            <h1>{selected.engineName}</h1>
            <p>{selected.standard ?? selected.seriesName}</p>
          </div>
        </header>
        {goalBar}
        <section className="ws-panel ws-workbench-panel">
          <EngineDetailPanel
            key={selected.code}
            engine={selected}
            run={run}
            goal={goal}
            onGoalMoved={(message) => {
              setGoalRefresh((n) => n + 1);
              notify(message);
            }}
          />
        </section>
      </div>
    );
  }

  return (
    <div className="ws-page" data-domain="intelligence" data-scroll-feedback="off">
      <PageHeader
        eyebrow="INTELLIGENCE · ENGINES"
        title="Engines"
        description="The decision and analysis engines open to your workspace, and what each one calculates."
        kpis={catalog ? kpis : []}
        loadingKpis={catalog ? 0 : 4}
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {goalBar}
      <GoalNavigator
        goal={goal}
        onPickTool={pickTool}
        onGoalMatched={setGoal}
        onGoalCaptured={async (goalId) => {
          await refresh();
          setGoal(goalId);
          notify('Goal saved. Every tool will now work from it.');
        }}
      />

      <ToolCatalog
        engines={catalog?.engines ?? null}
        onOpen={open}
        idPrefix="engines"
        showCounts
      />

      {catalog && locked.length > 0 && (
        <section className="ws-tool-group ws-tool-locked" aria-label="Locked for your plan">
          <header>
            <h2>Locked for your plan</h2>
            <span>
              Included with another seat — unlock it without a full tier upgrade.{' '}
              <Link to="/os/pricing">See seats and bundles</Link>
            </span>
          </header>
          <div className="ws-tool-grid">
            {locked.map((engine) => (
              <div className="ws-tool" data-locked key={engine.code}>
                <span className="ws-tool-top">
                  <span className="ws-tool-icon" aria-hidden="true">
                    <Lock size={15} />
                  </span>
                  <span className="ws-tool-area">{engine.area ?? engine.homeEngine}</span>
                </span>
                <strong>{engine.engineName}</strong>
                <span className="ws-tool-method">Requires the {engine.homeEngine} seat</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function EngineDetailPanel({
  engine,
  run,
  goal,
  onGoalMoved,
}: {
  engine: EngineSummary;
  run: ReturnType<typeof useEngineRun>;
  goal: Objective | null;
  onGoalMoved: (message: string) => void;
}) {
  const { manifest, running, result, error, run: submit, reset, prefill, prefillReady } = run;

  return (
    <div className="engines-detail-inner">
      <h3>{engine.engineName}</h3>
      <p className="engines-detail-purpose">{manifest?.purpose ?? engine.purpose}</p>
      <EngineScope
        computes={manifest?.computes ?? engine.computes}
        limits={manifest?.limits ?? engine.limits}
      />
      {manifest?.driverContext && <p className="engines-detail-driver">{manifest.driverContext}</p>}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {readDemoSession() && (
        <p>
          Try any tool included in your selected demo tier. Inputs are sent to the server to
          calculate your result; no account points are charged.
        </p>
      )}
      {goal && !result && (
        <p className="engines-goal-note">
          Running for <strong>{goal.title}</strong>
          {prefill?.filled.length
            ? ` — filled in from ${prefill.filled.join(' and ')}. Check it and add your figures.`
            : '.'}
        </p>
      )}
      {!manifest || !prefillReady ? (
        <SkeletonList rows={3} />
      ) : result ? (
        <>
          {result.goalAdvance && result.runId && (
            <GoalMove
              advance={result.goalAdvance}
              runId={result.runId}
              goalTitle={goal?.title}
              onMoved={onGoalMoved}
            />
          )}
          <EngineResultView
            pointsCharged={result.pointsCharged}
            balance={result.balance}
            nextSteps={result.nextSteps}
            result={result.result}
            inputSnapshot={result.inputSnapshot}
          />
          <Button variant="secondary" onClick={reset}>
            Adjust and run again
          </Button>
        </>
      ) : (
        <EngineForm
          key={`${manifest.code}:${prefill?.source ?? 'blank'}`}
          manifest={manifest}
          submitting={running}
          onSubmit={submit}
          prefill={prefill?.input ?? null}
        />
      )}
    </div>
  );
}

/** Exported for reuse by the public /demo page (see products/website/pages/demo/DemoToolsPage.tsx)
 * — same 14-kind form-selection logic for both the authenticated and no-signup-required paths. */
export function EngineForm({
  manifest,
  submitting,
  onSubmit,
  prefill = null,
}: {
  manifest: NonNullable<ReturnType<typeof useEngineRun>['manifest']>;
  submitting: boolean;
  onSubmit: (input: Record<string, unknown>) => void;
  /** Starting values already known for the active goal (see useEngineRun). */
  prefill?: Record<string, unknown> | null;
}) {
  switch (manifest.inputs.kind) {
    case 'schema': {
      const spec = manifest.inputs as Extract<typeof manifest.inputs, { kind: 'schema' }>;
      return (
        <SchemaForm
          key={manifest.code}
          toolKey={manifest.code}
          fields={spec.fields}
          tables={spec.tables}
          example={manifest.example}
          prefill={prefill}
          onSubmit={onSubmit}
          submitting={submitting}
        />
      );
    }
    case 'anchored': {
      const spec = manifest.inputs as Extract<typeof manifest.inputs, { kind: 'anchored' }>;
      return (
        <AnchoredForm
          key={manifest.code}
          toolKey={manifest.code}
          sections={spec.sections}
          levels={spec.levels}
          evidence={spec.evidence}
          example={manifest.example}
          prefill={prefill}
          onSubmit={onSubmit}
          submitting={submitting}
        />
      );
    }
    case 'assessment':
      return (
        <AssessmentForm
          dimensionLabels={manifest.dimensionLabels}
          onSubmit={onSubmit}
          submitting={submitting}
        />
      );
    case 'financial': {
      const spec = manifest.inputs as { periodLabel: string; periods: number };
      return (
        <FinancialForm
          periodLabel={spec.periodLabel}
          periods={spec.periods}
          onSubmit={onSubmit}
          submitting={submitting}
          prefill={prefill}
        />
      );
    }
    case 'timeseries': {
      const spec = manifest.inputs as {
        periodLabel: string;
        periods: number;
        metrics: import('../hooks/useEngineRun').SeriesMetric[];
      };
      return (
        <TimeseriesForm
          periodLabel={spec.periodLabel}
          periods={spec.periods}
          metrics={spec.metrics}
          onSubmit={onSubmit}
          submitting={submitting}
        />
      );
    }
    case 'narrative':
      return <NarrativeForm onSubmit={onSubmit} submitting={submitting} />;
    case 'roster':
      return <RosterForm onSubmit={onSubmit} submitting={submitting} />;
    case 'scenario':
      return <ScenarioSimpleForm onSubmit={onSubmit} submitting={submitting} />;
    case 'decision-quality':
      return manifest.decisionQuality ? (
        <DecisionQualityForm
          requirements={manifest.decisionQuality.requirements}
          questions={manifest.decisionQuality.questions}
          onSubmit={onSubmit}
          submitting={submitting}
          prefill={prefill}
        />
      ) : (
        <SkeletonList rows={3} />
      );
    case 'growth-pathways':
      return <GrowthPathwaysForm onSubmit={onSubmit} submitting={submitting} prefill={prefill} />;
    case 'bench-strength':
      return <BenchStrengthForm onSubmit={onSubmit} submitting={submitting} prefill={prefill} />;
    case 'scenario-decision':
      return <ScenarioDecisionForm onSubmit={onSubmit} submitting={submitting} prefill={prefill} />;
    case 'roadmap':
      return <RoadmapForm onSubmit={onSubmit} submitting={submitting} prefill={prefill} />;
    case 'optimisation':
      return <OptimisationForm onSubmit={onSubmit} submitting={submitting} prefill={prefill} />;
    case 'selection':
      return <SelectorForm onSubmit={onSubmit} submitting={submitting} prefill={prefill} />;
    case 'conflict':
      return <ConflictForm onSubmit={onSubmit} submitting={submitting} prefill={prefill} />;
    default:
      return (
        <Empty title="Form coming soon">
          This diagnostic type is computed and ready on the server, but its input form hasn't
          shipped to this page yet.
        </Empty>
      );
  }
}

/** What a completed run did for the goal: moved it on (AI rules "allow"), or proposes the move
 * for the person to confirm (AI rules "ask"). */
function GoalMove({
  advance,
  runId,
  goalTitle,
  onMoved,
}: {
  advance: GoalAdvance;
  runId: string;
  goalTitle?: string;
  onMoved: (message: string) => void;
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'dismissed'>(
    advance.applied ? 'done' : 'idle',
  );
  const [error, setError] = useState('');
  const to = STAGE_LABEL[advance.to] ?? advance.to;
  const name = goalTitle ? `“${goalTitle}”` : 'This goal';
  useEffect(() => {
    if (advance.applied) onMoved(`${name} moved to ${to}.`);
    // Announce an automatic move once, when the result arrives.
  }, [advance]);
  if (state === 'dismissed') return null;
  return (
    <div className="engines-goal-move" role="status">
      {state === 'done' ? (
        <p>
          {name} is now <strong>{to}</strong>. {advance.reason}
        </p>
      ) : (
        <>
          <p>
            {advance.reason} Move {name} to <strong>{to}</strong>?
          </p>
          <div className="engines-goal-move-actions">
            <Button
              disabled={state === 'busy'}
              onClick={async () => {
                setState('busy');
                setError('');
                try {
                  await confirmAdvance(advance, runId);
                  setState('done');
                  onMoved(`${name} moved to ${to}.`);
                } catch (e) {
                  setError((e as Error).message);
                  setState('idle');
                }
              }}
            >
              Yes, move it
            </Button>
            <Button variant="ghost" onClick={() => setState('dismissed')}>
              Not yet
            </Button>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
