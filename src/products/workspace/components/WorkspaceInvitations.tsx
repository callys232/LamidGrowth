import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api';
import { Button } from '../../../shared/ui/Button';

type Invitation = {
  workspaceId: string;
  workspaceName: string;
  ownerName: string;
  role: string;
};

/** Invitations to join someone else's workspace. Nobody is added to a workspace without saying
 * yes here — until then the invitation grants no access at all. */
export function WorkspaceInvitations({ onJoined }: { onJoined: () => Promise<void> | void }) {
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api<Invitation[]>('/workspace/invitations', undefined, 'GET')
      .then(setInvitations)
      .catch(() => setInvitations([]));
  }, []);
  useEffect(load, [load]);

  async function respond(workspaceId: string, decision: 'accept' | 'decline') {
    setBusy(true);
    setError('');
    try {
      await api(`/workspace/invitations/${workspaceId}/${decision}`, {});
      load();
      if (decision === 'accept') await onJoined();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!invitations.length) return null;
  return (
    <div className="workspace-invitations" role="region" aria-label="Workspace invitations">
      {invitations.map((invitation) => (
        <div key={invitation.workspaceId} className="workspace-invitation">
          <p>
            <strong>{invitation.ownerName}</strong> invited you to join{' '}
            <strong>{invitation.workspaceName}</strong>.
          </p>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void respond(invitation.workspaceId, 'accept')}
          >
            Join
          </Button>{' '}
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void respond(invitation.workspaceId, 'decline')}
          >
            Decline
          </Button>
        </div>
      ))}
      {error && <p className="activity-feed-error">{error}</p>}
    </div>
  );
}
