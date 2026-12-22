import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, Sparkles } from 'lucide-react';
import { Button } from '../ui/Button';
import type { Objective } from '../../types';
import {
  captureGoal,
  routeRequest,
  type NavigatorRoute,
  type NavigatorSuggestion,
} from './navigator';
import './goal-navigator.css';

/** "What do you want to work out?" — one box for any request. The answer names the right tool,
 * specialist or area for this person's goal; the route behind it is never their concern. */
export function GoalNavigator({
  goal,
  onPickTool,
  onGoalCaptured,
  onGoalMatched,
  placeholder = 'e.g. Will we run out of cash before June? · My team is overloaded · Which market first?',
}: {
  goal: Objective | null;
  onPickTool: (code: string) => void;
  onGoalCaptured: (goalId: string) => Promise<void> | void;
  onGoalMatched?: (goalId: string) => void;
  placeholder?: string;
}) {
  const [message, setMessage] = useState('');
  const [route, setRoute] = useState<NavigatorRoute | null>(null);
  const [asked, setAsked] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function ask() {
    const text = message.trim();
    if (!text || busy) return;
    setBusy(true);
    setError('');
    try {
      const next = await routeRequest(text, goal?.id);
      setRoute(next);
      setAsked(text);
      // The request was clearly about another of their goals: switch to it, no re-entry needed.
      if (next.goal?.matchedBy === 'message' && next.goal.id !== goal?.id)
        onGoalMatched?.(next.goal.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveGoal() {
    setBusy(true);
    setError('');
    try {
      const created = await captureGoal(asked);
      await onGoalCaptured(created.id);
      setRoute(await routeRequest(asked, created.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="goal-navigator" aria-label="Ask for the right tool">
      <form
        className="goal-navigator-ask"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <label htmlFor="goal-navigator-input">
          <Sparkles size={14} aria-hidden="true" /> What do you want to work out?
        </label>
        <div className="goal-navigator-row">
          <input
            id="goal-navigator-input"
            value={message}
            maxLength={2000}
            placeholder={placeholder}
            onChange={(e) => setMessage(e.target.value)}
          />
          <Button type="submit" disabled={busy || !message.trim()}>
            {busy ? 'Thinking…' : 'Guide me'}
          </Button>
        </div>
      </form>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {route && (
        <div className="goal-navigator-answer" aria-live="polite">
          <p className="goal-navigator-reply">{route.reply}</p>
          {route.captureGoal && (
            <div className="goal-navigator-capture">
              <span>
                Save <strong>“{route.captureGoal.title}”</strong> as a goal so every tool works from
                it.
              </span>
              <Button variant="secondary" disabled={busy} onClick={() => void saveGoal()}>
                Save as my goal
              </Button>
            </div>
          )}
          <SuggestionList suggestions={route.suggestions} message={asked} onPickTool={onPickTool} />
        </div>
      )}
    </section>
  );
}

/** Tailored next moves. Tools open here, prefilled; specialists open the Companion with the
 * request already written; areas open where that work is done. */
export function SuggestionList({
  suggestions,
  message,
  onPickTool,
}: {
  suggestions: NavigatorSuggestion[];
  message: string;
  onPickTool: (code: string) => void;
}) {
  const navigate = useNavigate();
  if (!suggestions.length) return null;
  return (
    <ul className="goal-navigator-suggestions">
      {suggestions.map((s) => {
        const open = () => {
          if (s.kind === 'tool') {
            if (s.accessible) onPickTool(s.code);
            else navigate('/os/pricing');
          } else if (s.kind === 'specialist')
            navigate(
              `/os/companion/chat?agent=${encodeURIComponent(s.id)}&ask=${encodeURIComponent(message)}`,
            );
          else navigate(s.href);
        };
        return (
          <li key={`${s.kind}:${s.id}`}>
            <button type="button" className="goal-navigator-card" onClick={open}>
              <span className="goal-navigator-card-title">
                {s.kind === 'tool' && !s.accessible && <Lock size={12} aria-hidden="true" />}
                {s.title}
                <ArrowRight size={13} aria-hidden="true" />
              </span>
              <span className="goal-navigator-card-why">{s.why}</span>
              {s.kind === 'tool' && (
                <span className="goal-navigator-card-meta">
                  {s.accessible
                    ? `${s.pointsCost} points when it completes`
                    : 'Not in your plan yet: see options'}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
