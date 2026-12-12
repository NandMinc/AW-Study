// The AI parts of Settings (restyle step 4, docs/design "Settings"): whether you're signed in for AI
// (checked only when you ask: the helper's /ai/whoami, which uses no AI and sends nothing of yours) and
// a Sign in for AI link. Compare models (built on sections) went with the black box rebuild (#202).
import { useState } from 'react';
import { AiError, type AiStatus } from '../ai/backend';
import { signInUrl } from '../ai/http';
import { useAi } from './ai-context';
import { messageOf } from './useLoad';

export function AiSettings() {
  return <AiSignIn />;
}

type Check = { state: 'checking' } | { state: 'in'; status: AiStatus } | { state: 'problem'; message: string; signIn: boolean };

function AiSignIn() {
  const ai = useAi();
  const [check, setCheck] = useState<Check | null>(null);
  const run = async () => {
    setCheck({ state: 'checking' });
    try {
      setCheck({ state: 'in', status: await ai.status() });
    } catch (err) {
      const signedOut = err instanceof AiError && err.code === 'signed-out';
      setCheck({ state: 'problem', message: signedOut ? 'You’re not signed in for AI.' : messageOf(err), signIn: signedOut });
    }
  };
  return (
    <>
      <h3 id="ai-title">AI</h3>
      <div className="stack" aria-labelledby="ai-title" role="group">
        <p className="muted small">
          Making quiz questions, Explain this and Ask about this use AI, through our own helper. Quizzes themselves don’t.
        </p>
        {check?.state === 'in' && (
          <p role="status" data-testid="ai-status">
            Signed in for AI as {check.status.email}. {check.status.usedToday} of {check.status.dailyLimit} AI requests used today.
          </p>
        )}
        {check?.state === 'problem' && (
          <p className={check.signIn ? '' : 'error'} role="status" data-testid="ai-status">
            {check.message}
          </p>
        )}
        <div className="row">
          <button type="button" onClick={() => void run()} disabled={check?.state === 'checking'}>
            {check?.state === 'checking' ? 'Checking…' : 'Check AI sign-in'}
          </button>
          <a className="button" href={signInUrl()} target="_blank" rel="noopener">
            Sign in for AI
          </a>
        </div>
      </div>
    </>
  );
}

