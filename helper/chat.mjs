// Ask Claude about this question (#207; DESIGN "The black box", section 8): after answering a quiz question, the student
// chats with Claude about that one question. Claude sees the question, its options and right answer (or the points a
// full short answer makes), the student's answer, the text and readings of the question's source pages, and the chat
// so far. `claude -p` keeps no session, so each turn resends the short transcript.
//
// Everything in the request is untrusted (the student types the turns; the pages are uploads), so all of it goes in the
// DATA block (helper/jobs.mjs buildPrompt), never into the instructions. Sonnet answers (DESIGN "AI", models by
// difficulty). The app keeps the transcript in memory only, and nothing here stores it.
import { buildPrompt, InputError, replyObject, ReplyError } from './jobs.mjs';

/** Ask Claude is one of the hard parts: Sonnet (DESIGN "AI", #151). */
export const CHAT_MODEL = 'claude-sonnet-5-5';

export const CHAT_LIMITS = {
  question: 1_000, // a question's text (src/types/box.ts QuestionBase)
  option: 500, // an option, or a point
  points: 3,
  explanation: 2_000,
  typed: 1_000, // a short answer as typed (ShortAnswer.typed)
  feedback: 400,
  pages: 10, // source pages sent
  pageText: 8_000,
  totalText: 40_000, // the pages' text in all
  turns: 20, // the chat so far, the student's new turn included (10 questions and their replies)
  turnText: 4_000, // a turn (ChatTurn.text)
  reply: 4_000,
};

const fail = (message) => {
  throw new InputError(message);
};

function text(value, name, max, { empty = false } = {}) {
  if (typeof value !== 'string') fail(`${name} must be text.`);
  if (!empty && value.trim() === '') fail(`${name} can’t be empty.`);
  if (value.length > max) fail(`${name} is too long (at most ${max} characters).`);
  return value;
}

function whole(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) fail(`${name} must be a whole number from ${min} to ${max}.`);
  return value;
}

function list(value, name, min, max) {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail(`${name} must be a list of ${min} to ${max}.`);
  return value;
}

/**
 * The request, checked: exactly these fields and no others, so nothing else from the device can ride along.
 * {
 *   question, explanation, form: 'choice', options[4], answer: 0-3, chosen: 0-3          (multiple choice)
 *   question, explanation, form: 'short', points[1-3], typed, mark?, outOf?, feedback?    (a short answer)
 *   sources: [{ page, text }] (0-10, numbered from 1; none once their files are deleted), turns: [{ from: 'student' | 'claude', text }] (ending with the student's)
 * }
 */
export function validateChat(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) fail('The request must be a JSON object.');
  const common = ['question', 'explanation', 'form', 'sources', 'turns', 'model'];
  const own = body.form === 'choice' ? ['options', 'answer', 'chosen'] : body.form === 'short' ? ['points', 'typed', 'mark', 'outOf', 'feedback'] : null;
  if (!own) fail('form must be choice or short.');
  const extra = Object.keys(body).filter((k) => !common.includes(k) && !own.includes(k));
  if (extra.length > 0) fail(`Unexpected field: ${extra[0]}.`);

  const out = {
    question: text(body.question, 'question', CHAT_LIMITS.question),
    explanation: text(body.explanation ?? '', 'explanation', CHAT_LIMITS.explanation, { empty: true }),
    form: body.form,
  };
  if (body.form === 'choice') {
    out.options = list(body.options, 'options', 4, 4).map((o, i) => text(o, `options[${i}]`, CHAT_LIMITS.option));
    out.answer = whole(body.answer, 'answer', 0, 3);
    out.chosen = whole(body.chosen, 'chosen', 0, 3);
  } else {
    out.points = list(body.points, 'points', 1, CHAT_LIMITS.points).map((p, i) => text(p, `points[${i}]`, CHAT_LIMITS.option));
    out.typed = text(body.typed, 'typed', CHAT_LIMITS.typed, { empty: true });
    // Marked at the end of the quiz: before that, no mark yet
    if (body.mark !== undefined || body.outOf !== undefined) {
      out.outOf = whole(body.outOf, 'outOf', 1, CHAT_LIMITS.points);
      out.mark = whole(body.mark, 'mark', 0, out.outOf);
    }
    if (body.feedback !== undefined) out.feedback = text(body.feedback, 'feedback', CHAT_LIMITS.feedback, { empty: true });
  }

  let total = 0;
  const seen = new Set();
  out.sources = list(body.sources, 'sources', 0, CHAT_LIMITS.pages).map((p, i) => {
    if (typeof p !== 'object' || p === null || Array.isArray(p)) fail(`sources[${i}] must be a page.`);
    const page = whole(p.page, `sources[${i}].page`, 1, CHAT_LIMITS.pages);
    if (seen.has(page)) fail(`sources: page ${page} is there twice.`);
    seen.add(page);
    const pageText = text(p.text, `sources[${i}].text`, CHAT_LIMITS.pageText, { empty: true });
    total += pageText.length;
    return { page, text: pageText };
  });
  if (total > CHAT_LIMITS.totalText) fail(`sources: too much text (at most ${CHAT_LIMITS.totalText} characters).`);

  out.turns = list(body.turns, 'turns', 1, CHAT_LIMITS.turns).map((t, i) => {
    if (typeof t !== 'object' || t === null || Array.isArray(t)) fail(`turns[${i}] must be a turn.`);
    if (t.from !== 'student' && t.from !== 'claude') fail(`turns[${i}].from must be student or claude.`);
    return { from: t.from, text: text(t.text, `turns[${i}].text`, CHAT_LIMITS.turnText) };
  });
  out.turns.forEach((t, i) => {
    if (t.from !== (i % 2 === 0 ? 'student' : 'claude')) fail('turns must take turns, starting with the student.');
  });
  if (out.turns.at(-1).from !== 'student') fail('The last turn must be the student’s.');
  return out;
}

export function chatPrompt(input) {
  const choice = input.form === 'choice';
  return buildPrompt(
    [
      'The student has just answered a practice question in a quiz and wants to talk about it. Be their tutor for this one question.',
      choice
        ? 'DATA.question is the question and DATA.options its four options; DATA.answer is the index (from 0) of the right option and DATA.chosen the index of the one the student chose.'
        : 'DATA.question is a short-answer question and DATA.points what a full answer says; DATA.typed is what the student wrote, with DATA.mark out of DATA.outOf and DATA.feedback if it has been marked yet.',
      'DATA.explanation is the explanation the app shows after answering. DATA.sources are the pages of the student\'s course material the question was written from (each page\'s text, with what was read from its pictures); it is empty when those files have been deleted, so then answer from the question and the subject.',
      'DATA.turns is the chat so far, oldest first; the last turn is the student\'s. Reply to it.',
      'Answer in plain words, in a short paragraph or two, as a good tutor would: explain why the right answer is right and, where the student was wrong, what led them astray. Use the source pages, and say when something goes beyond them.',
      'If the student argues that the marked answer is wrong, check it honestly against the source pages and the subject: if they are right, say so plainly.',
      'Stay on this question and its subject. If the student asks for something else, say briefly that this chat is about this question.',
      'Reply with: {"text": string}',
    ].join('\n'),
    input,
  );
}

export function checkChat(reply) {
  const value = replyObject(reply).text;
  if (typeof value !== 'string' || value.trim() === '') throw new ReplyError('Text is missing.');
  return { text: value.trim().slice(0, CHAT_LIMITS.reply) };
}

/** The `chat` job, in the shape of helper/jobs.mjs JOBS, with its own model. */
export const CHAT_JOB = {
  model: CHAT_MODEL,
  validate: validateChat,
  prompt: chatPrompt,
  check: checkChat,
};
