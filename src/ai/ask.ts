// Ask Claude about this question (#207; docs/DESIGN.md "The black box", section 8). After answering a question, the
// student can chat with Claude about it. Each turn sends the question as stored, the student's answer, the text and
// readings of the question's source pages, and the chat so far (`claude -p` keeps no session) to the helper's chat job,
// through AiBackend.chat.
//
// It never changes the learner model: nothing here records an answer or touches an attempt. The only thing stored is
// each turn's usage record (#208). The transcript lives in memory (the AskClaude component's state) and is dropped when
// the quiz closes (DESIGN's default; saving chats is an open question).
import type { BoxStore, ChatTurn, ChoiceAnswer, PracticeQuestion, QuestionChat, ShortAnswer } from '../types/box';
import { AiError, type AiBackend, type ChatRequest, type SlideText } from './backend';
import { sourcePages } from './practice';
import { usageRecords } from './usage';

/** The helper's chat limits (helper/chat.mjs CHAT_LIMITS). */
export const ASK = {
  maxPages: 10,
  pageText: 8_000,
  totalText: 40_000,
  /** Turns in one chat, both sides: 10 of the student's questions and Claude's replies. */
  maxTurns: 20,
  turnText: 4_000,
  typed: 1_000,
  feedback: 400,
};

/** The student's answer as the quiz has it: an option chosen, or a short answer typed (and marked, once the quiz ends). */
export type GivenAnswer = Pick<ChoiceAnswer, 'form' | 'chosen'> | (Pick<ShortAnswer, 'form' | 'typed'> & Partial<Pick<ShortAnswer, 'mark' | 'outOf' | 'feedback'>>);

/** The question's source pages as they're sent: text with readings, numbered from 1 in the order of its sources. */
export async function chatSources(store: BoxStore, question: PracticeQuestion): Promise<SlideText[]> {
  const pages = await sourcePages(store, question.sources.slice(0, ASK.maxPages), ASK);
  return pages.map((p, i) => ({ page: i + 1, text: p.text }));
}

/** The chat job's request: exactly what DESIGN lists, nothing else from the device. */
export function chatRequest(question: PracticeQuestion, given: GivenAnswer, sources: SlideText[], turns: Pick<ChatTurn, 'from' | 'text'>[]): ChatRequest {
  const common = { question: question.question, explanation: question.explanation, sources, turns: turns.map(({ from, text }) => ({ from, text })) };
  if (question.form === 'choice') {
    if (given.form !== 'choice') throw new Error('A multiple-choice question needs the option chosen.');
    return { ...common, form: 'choice', options: question.options, answer: question.answer, chosen: given.chosen };
  }
  if (given.form !== 'short') throw new Error('A short-answer question needs the answer typed.');
  const marked = given.mark !== undefined && given.outOf !== undefined ? { mark: given.mark, outOf: given.outOf } : {};
  return {
    ...common,
    form: 'short',
    points: question.points,
    typed: given.typed.slice(0, ASK.typed),
    ...marked,
    ...(given.feedback !== undefined && { feedback: given.feedback.slice(0, ASK.feedback) }),
  };
}

/** Whether the student can still add a turn to this chat. */
export function canAsk(chat: QuestionChat): boolean {
  return chat.turns.length + 2 <= ASK.maxTurns;
}

/**
 * One turn: the student's text sent with the chat so far; resolves to the chat with their turn and Claude's reply added,
 * and keeps the turn's usage record. Fails as the AI fails (AiError), with the chat as it was: the caller keeps the
 * student's text to send again. `sources` saves reading the pages again on later turns (chatSources).
 */
export async function askClaude(
  store: BoxStore,
  ai: AiBackend,
  input: { question: PracticeQuestion; given: GivenAnswer; chat: QuestionChat; text: string; sources?: SlideText[]; now?: () => Date; signal?: AbortSignal },
): Promise<QuestionChat> {
  const { question, given, chat } = input;
  if (chat.questionId !== question.id) throw new Error('This chat is about another question.');
  const text = input.text.trim();
  if (text === '') throw new AiError('invalid', 'Write a question for Claude first.');
  if (text.length > ASK.turnText) throw new AiError('invalid', `That’s too long: at most ${ASK.turnText.toLocaleString('en')} characters.`);
  if (!canAsk(chat)) throw new AiError('limit', 'This chat is as long as it can get.');
  const now = input.now ?? (() => new Date());

  const asked: ChatTurn = { from: 'student', text, at: now().toISOString() };
  const sources = input.sources ?? (await chatSources(store, question));
  const reply = await ai.chat(chatRequest(question, given, sources, [...chat.turns, asked]), input.signal);
  const at = now().toISOString();
  for (const record of usageRecords(reply.usage, { courseId: question.courseId, at })) await store.recordUsage(record);
  return { questionId: chat.questionId, turns: [...chat.turns, asked, { from: 'claude', text: reply.text, at }] };
}
