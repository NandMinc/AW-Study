// Ask Claude about this question (#207; DESIGN "The black box", section 8): a chat about one question, opened by the
// student after answering it. Task 10 (#209) places it in the quiz, below an answered question; until then nothing
// shows it.
//
// The transcript is this component's state only: closing the quiz (unmounting this) drops it, and cancels a turn on its
// way (DESIGN's default; saving chats is an open question). It never changes the learner model (src/ai/ask.ts).
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ASK, askClaude, canAsk, chatSources, type GivenAnswer } from '../ai/ask';
import { AiError, type SlideText } from '../ai/backend';
import { signInUrl } from '../ai/http';
import type { PracticeQuestion, QuestionChat } from '../types/box';
import { useAi } from './ai-context';
import { MathText } from './MathText';
import { useStore } from './store-context';
import { messageOf } from './useLoad';

export function AskClaude({ question, given }: { question: PracticeQuestion; given: GivenAnswer }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="ask-open" onClick={() => setOpen(true)}>
        Ask Claude about this question
      </button>
    );
  }
  return <AskChat question={question} given={given} onClose={() => setOpen(false)} />;
}

function AskChat({ question, given, onClose }: { question: PracticeQuestion; given: GivenAnswer; onClose: () => void }) {
  const store = useStore();
  const ai = useAi();
  const [chat, setChat] = useState<QuestionChat>({ questionId: question.id, turns: [] });
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<{ message: string; signIn: boolean } | null>(null);
  const sources = useRef<SlideText[] | null>(null); // read once per chat
  const pending = useRef<AbortController | null>(null);

  // Closing the chat or the quiz cancels a turn still on its way
  useEffect(() => () => pending.current?.abort(), []);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (sending) return;
    if (!draft.trim()) return setProblem({ message: 'Write a question for Claude first.', signIn: false });
    const controller = new AbortController();
    pending.current = controller;
    setSending(true);
    setProblem(null);
    try {
      sources.current ??= await chatSources(store, question);
      const next = await askClaude(store, ai, { question, given, chat, text: draft, sources: sources.current, signal: controller.signal });
      if (controller.signal.aborted) return;
      setChat(next);
      setDraft('');
    } catch (err) {
      if (controller.signal.aborted) return;
      const signedOut = err instanceof AiError && err.code === 'signed-out';
      setProblem({ message: signedOut ? 'You’re not signed in for AI.' : messageOf(err), signIn: signedOut });
    } finally {
      if (!controller.signal.aborted) setSending(false);
    }
  };

  // Ctrl+Enter (Cmd+Enter on a Mac) sends; Enter alone is a new line
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send();
  };

  const room = canAsk(chat);
  return (
    <section className="ask-claude stack" aria-label="Ask Claude">
      <div className="row">
        <h3 className="ask-title">Ask Claude</h3>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {chat.turns.length > 0 && (
        <ol className="chat" aria-label="Chat">
          {chat.turns.map((turn, i) => (
            <li key={i} className={`chat-turn ${turn.from}`}>
              <span className="chat-who">{turn.from === 'student' ? 'You' : 'Claude'}</span>
              <p>
                <MathText text={turn.text} />
              </p>
            </li>
          ))}
        </ol>
      )}
      <p className="muted small" aria-live="polite">
        {sending ? 'Claude is thinking…' : chat.turns.length === 0 ? 'Claude sees this question, your answer and the pages it came from.' : ''}
      </p>
      {problem && (
        <p className="error" role="alert">
          {problem.message}{' '}
          {problem.signIn && (
            <a href={signInUrl()} target="_blank" rel="noopener">
              Sign in for AI
            </a>
          )}
        </p>
      )}
      {room ? (
        <form className="stack" noValidate onSubmit={(e) => void send(e)} aria-label="Ask Claude a question">
          <label>
            {chat.turns.length === 0 ? 'Your question' : 'Ask more'}
            <textarea value={draft} maxLength={ASK.turnText} rows={3} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} autoFocus />
          </label>
          <div className="row">
            <button type="submit" className="primary" disabled={sending}>
              {sending ? 'Sending…' : 'Send'}
            </button>
          </div>
        </form>
      ) : (
        <p className="muted small">This chat is as long as it can get.</p>
      )}
    </section>
  );
}
