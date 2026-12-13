// Ask Claude about this question (#207, src/ai/ask.ts) against a real in-memory store: what's sent (and only that, and
// only to /ai/chat), multi-turn, the usage kept, the learner model untouched, and refusals before anything is sent.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { openStudyStore, type StudyStore } from '../db/store';
import { fakePdf, testPages } from '../db/test-helpers';
import type { ChoiceQuestion, Course, QuestionChat, ShortQuestion, Topic } from '../types/box';
import { ASK, askClaude, canAsk, chatRequest, chatSources } from './ask';
import { AiError } from './backend';
import { FakeAiBackend } from './fake';
import { HttpAiBackend } from './http';

const topic = (id: string, sources: Topic['sources']): Topic => ({
  id,
  name: `Topic ${id}`,
  summary: `About ${id}.`,
  position: 0,
  positionHint: '',
  difficulty: 0.5,
  sources,
  mergedFrom: [],
  splitFrom: null,
});

let n = 0;
let store: StudyStore;
let course: Course;
let fileId: string;
let choice: ChoiceQuestion;
let short: ShortQuestion;
const empty = (q: { id: string }): QuestionChat => ({ questionId: q.id, turns: [] });
const fixed = () => new Date('2026-12-12T10:00:00Z');

beforeEach(async () => {
  let tick = Date.parse('2026-12-12T09:00:00Z');
  store = await openStudyStore({ name: `ask-${++n}`, deps: { clock: () => new Date((tick += 1_000)) } });
  course = await store.createCourse({ name: 'Chemistry 101' });
  const file = await store.addFile({ courseId: course.id, title: '', fileName: 'Week 1 bonds.pdf', data: fakePdf(), pages: testPages(3, (p) => `Bonds page ${p}: atoms share electrons`) });
  fileId = file.id;
  await store.savePageReading({ fileId, page: 2, fingerprint: { text: 't2', look: 'l2' }, pictureText: 'H-H', figures: [{ label: 'Figure 1', description: 'Two hydrogen atoms sharing a pair.' }], kinds: ['diagram'], decorativeOnly: false, model: 'claude-haiku-5-5' });
  await store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', [{ fileId, page: 1 }, { fileId, page: 2 }])], retired: [], fileIds: [fileId] });
  const added = await store.addQuestions(course.id, [
    { form: 'choice', topicId: 't1', level: 1, question: 'What do atoms share in a covalent bond?', options: ['A pair of electrons', 'Protons', 'Neutrons', 'Nothing'], answer: 0, explanation: 'A pair of electrons.', sources: [{ fileId, page: 2 }, { fileId, page: 1 }], variantOf: null },
    { form: 'short', topicId: 't1', level: 3, question: 'Why do atoms form covalent bonds?', points: ['To fill their outer shells'], explanation: 'Stability.', sources: [{ fileId, page: 1 }], variantOf: null },
    { form: 'choice', topicId: 't1', level: 2, question: 'A question nobody asked about', options: ['w', 'x', 'y', 'z'], answer: 1, explanation: '', sources: [{ fileId, page: 3 }], variantOf: null },
  ]);
  choice = added[0] as ChoiceQuestion;
  short = added[1] as ShortQuestion;
});

describe('what a turn sends', () => {
  it('the question’s source pages, in the order of its sources, numbered from 1, with what their pictures hold', async () => {
    const sources = await chatSources(store, choice);
    expect(sources.map((s) => s.page)).toEqual([1, 2]);
    expect(sources[0]!.text).toContain('Bonds page 2');
    expect(sources[0]!.text).toContain('Two hydrogen atoms sharing a pair.');
    expect(sources[1]!.text).toContain('Bonds page 1');
  });

  it('no pages once their file is deleted: the question can still be talked about', async () => {
    await store.deleteFile(fileId);
    expect(await chatSources(store, choice)).toEqual([]);
  });

  it('exactly the fields DESIGN lists, for a choice and for a short answer marked or not', () => {
    const turns = [{ from: 'student' as const, text: 'Why?', at: 'x' }];
    expect(chatRequest(choice, { form: 'choice', chosen: 1 }, [], turns)).toEqual({
      question: choice.question,
      explanation: choice.explanation,
      sources: [],
      turns: [{ from: 'student', text: 'Why?' }], // never the times
      form: 'choice',
      options: choice.options,
      answer: 0,
      chosen: 1,
    });
    expect(Object.keys(chatRequest(short, { form: 'short', typed: 'protons' }, [], turns)).sort()).toEqual(['explanation', 'form', 'points', 'question', 'sources', 'turns', 'typed']);
    expect(chatRequest(short, { form: 'short', typed: 'protons', mark: 0, outOf: 1, feedback: 'f'.repeat(500) }, [], turns)).toMatchObject({ mark: 0, outOf: 1, feedback: 'f'.repeat(ASK.feedback) });
    expect(() => chatRequest(choice, { form: 'short', typed: 'x' }, [], turns)).toThrow();
    expect(() => chatRequest(short, { form: 'choice', chosen: 0 }, [], turns)).toThrow();
  });
});

describe('a chat', () => {
  it('takes turns, resending the chat so far, and keeps each turn’s usage under the class', async () => {
    const ai = new FakeAiBackend();
    let chat = await askClaude(store, ai, { question: choice, given: { form: 'choice', chosen: 1 }, chat: empty(choice), text: '  Why not protons? ', now: fixed });
    expect(chat.turns.map((t) => [t.from, t.text])).toEqual([
      ['student', 'Why not protons?'],
      ['claude', expect.stringContaining('“A pair of electrons”')],
    ]);
    chat = await askClaude(store, ai, { question: choice, given: { form: 'choice', chosen: 1 }, chat, text: 'And neutrons?', now: fixed });
    expect(chat.turns).toHaveLength(4);
    const second = ai.calls[1]!;
    expect(second.job === 'chat' && second.request.turns.map((t) => t.text)).toEqual(['Why not protons?', chat.turns[1]!.text, 'And neutrons?']);
    const usage = await store.listUsage(course.id);
    expect(usage.map((u) => [u.kind, u.model, u.courseId])).toEqual([
      ['ask', 'claude-sonnet-5-5', course.id],
      ['ask', 'claude-sonnet-5-5', course.id],
    ]);
  });

  it('never changes the learner model: no attempt, no question changed', async () => {
    const before = await store.listQuestions(course.id);
    await askClaude(store, new FakeAiBackend(), { question: short, given: { form: 'short', typed: 'protons' }, chat: empty(short), text: 'What did I miss?' });
    expect(await store.listAttempts(course.id)).toEqual([]);
    expect(await store.listQuestions(course.id)).toEqual(before);
  });

  it('a failed turn leaves the chat as it was, and nothing is kept', async () => {
    const ai = new FakeAiBackend();
    ai.failWith = 'limit';
    await expect(askClaude(store, ai, { question: choice, given: { form: 'choice', chosen: 1 }, chat: empty(choice), text: 'Why?' })).rejects.toMatchObject({ code: 'limit' });
    expect(await store.listUsage()).toEqual([]);
  });

  it('refuses an empty or too long turn, a full chat and another question’s chat, before sending anything', async () => {
    const ai = new FakeAiBackend();
    const ask = (text: string, chat = empty(choice)) => askClaude(store, ai, { question: choice, given: { form: 'choice', chosen: 1 }, chat, text });
    await expect(ask('   ')).rejects.toMatchObject({ code: 'invalid' });
    await expect(ask('x'.repeat(ASK.turnText + 1))).rejects.toMatchObject({ code: 'invalid' });
    const full: QuestionChat = { questionId: choice.id, turns: Array.from({ length: ASK.maxTurns }, (_, i) => ({ from: i % 2 ? 'claude' : 'student', text: 'x', at: 'x' })) };
    expect(canAsk(full)).toBe(false);
    expect(canAsk({ ...full, turns: full.turns.slice(2) })).toBe(true);
    await expect(ask('One more?', full)).rejects.toBeInstanceOf(AiError);
    await expect(ask('Why?', empty(short))).rejects.toThrow(/another question/);
    expect(ai.calls).toEqual([]);
  });
});

describe('privacy (CLAUDE.md "Privacy and security")', () => {
  it('a turn sends one request, only to /ai/chat on this site, with only the listed fields: no class or file names, no other questions', async () => {
    const seen: { url: string; body: string }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      seen.push({ url, body: init.body as string });
      return new Response(JSON.stringify({ text: 'Protons stay in the nucleus.', usage: [{ kind: 'ask', model: 'claude-sonnet-5-5', tokensIn: 900, tokensOut: 60, ms: 3000, calls: 1 }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    const chat = await askClaude(store, new HttpAiBackend('/ai/', fetcher), { question: choice, given: { form: 'choice', chosen: 1 }, chat: empty(choice), text: 'Why not protons?' });
    expect(chat.turns[1]!.text).toBe('Protons stay in the nucleus.');
    expect(seen.map((s) => s.url)).toEqual(['/ai/chat']);
    const body = JSON.parse(seen[0]!.body);
    expect(Object.keys(body).sort()).toEqual(['answer', 'chosen', 'explanation', 'form', 'options', 'question', 'sources', 'turns']);
    for (const secret of ['Chemistry 101', 'Week 1 bonds', 'A question nobody asked about', 'Bonds page 3', course.id, fileId, 't1']) {
      expect(seen[0]!.body).not.toContain(secret);
    }
    expect((await store.listUsage())[0]).toMatchObject({ kind: 'ask', tokensIn: 900, tokensOut: 60 });
  });
});
