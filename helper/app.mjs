// The helper's HTTP API (served at /ai/ behind Cloudflare Access):
//   POST /ai/questions, /ai/written, /ai/grade, /ai/grade-many, /ai/style, /ai/explain, /ai/ask, /ai/read: JSON in,
//        JSON out (helper/jobs.mjs); POST /ai/map: a class's files into topics (helper/mapping.mjs, #203)
//   GET  /ai/signin?then=<path>: where "Sign in for AI" goes; a page linking back into the app
//   GET  /ai/whoami: for setting up (JSON: who you are, whether you're ready, today's count)
//   GET  /healthz: for the container's health check (no sign-in, says nothing)
//   POST /ai/work, GET /ai/work/<id>, POST /ai/work/<id>/now, GET /ai/results, POST /ai/results/confirm:
//        AI work in the background (#166, helper/queue.mjs), when it's switched on
//
// For each request: check it's JSON from our own site, check the Access token and find the person,
// check the input, check their limits, run Claude Code with their own token, check the reply's
// shape (retrying once), and answer with the job's usage counts (#208). Logs are counts and errors only, never content.
import { AccessError } from './access.mjs';
import { ClaudeError, runClaude } from './claude.mjs';
import { InputError, JOBS as QUIZ_JOBS, ReplyError, systemPrompt } from './jobs.mjs';
import { MAP_JOB } from './mapping.mjs';
import { validateWork, WorkError } from './queue.mjs';
import { readPage } from './rounds.mjs';
import { createMeter, JOB_KINDS, metered } from './usage.mjs';

export const MAX_BODY = 512 * 1024;
/** POST /ai/work: a section's pages with their pictures (about 100-300 KB each as PNG, base64url). */
export const MAX_WORK_BODY = 32 * 1024 * 1024;
/** Explain, Ask and Read may carry a picture (a box, or a page drawn at 1,200 px), #175. */
export const MAX_PICTURE_BODY = 8 * 1024 * 1024;
const PICTURE_JOBS = new Set(['explain', 'ask', 'read']);
/** POST /ai/map: a whole class's page text (#203: up to 2,000 pages). */
export const MAX_MAP_BODY = 8 * 1024 * 1024;

/** Every job a POST to /ai/<job> can run. A job may name its own model and time limit (mapping does). */
const JOBS = { ...QUIZ_JOBS, map: MAP_JOB };

/**
 * The models a request may ask for by name (`"model"` in its JSON), to compare them on the same slides.
 * Anything else is refused before Claude Code runs. Without a `model`, the helper's own (HELPER_MODEL).
 */
export const MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'];

/**
 * @param {object} options
 * @param {(headers: object) => Promise<string>} options.checkAccess  the signed-in email, or throws AccessError
 * @param {{ email: string, token: string, label: string }[]} options.people
 * @param {string} options.appOrigin  e.g. https://honed.pacificfish.ca
 * @param {string} options.model  the default
 * @param {string[]} [options.models]  the models a request may choose (MODELS)
 * @param {number} options.dailyLimit  requests per person per day (UTC)
 * @param {number} options.timeoutMs
 * @param {typeof runClaude} [options.run]  (tests)
 * @param {string[]} [options.command]  the claude program (tests use a fake)
 * @param {object} [options.extraEnv]  (tests only)
 * @param {(line: object) => void} [options.log]
 * @param {() => Date} [options.now]
 * @param {ReturnType<import('./queue.mjs').createQueue>} [options.queue]  background work; without it /ai/work answers 501
 */
export function createHelper(options) {
  const { checkAccess, appOrigin, model, dailyLimit, timeoutMs } = options;
  const models = new Set(options.models ?? MODELS);
  const run = options.run ?? runClaude;
  const log = options.log ?? ((line) => console.log(JSON.stringify(line)));
  const now = options.now ?? (() => new Date());
  const people = new Map(options.people.map((p) => [p.email.toLowerCase(), p]));
  const used = new Map(); // label -> { day, count }
  const busy = new Set(); // labels with a request running
  const queue = options.queue ?? null; // background work (./queue.mjs), or null: switched off

  return async function handle(req, res) {
    const started = Date.now();
    const url = new URL(req.url ?? '/', 'http://helper');
    const job = url.pathname.startsWith('/ai/') ? url.pathname.slice(4) : null; // also 'whoami'
    let person = null;
    let attempts = 0;
    let chosen = model;

    const send = (status, body) => {
      const text = JSON.stringify(body);
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(text);
      // Counts and errors only: never the request or the reply
      if (job !== null) log({ at: now().toISOString(), job, person: person?.label ?? null, model: chosen, status, attempts, ms: Date.now() - started });
    };

    if (url.pathname === '/healthz' && req.method === 'GET') return send(200, { ok: true });

    // For setting up: open /ai/whoami in a browser to check the tunnel, Access and your token
    // mapping, without using any AI
    if (url.pathname === '/ai/whoami' && req.method === 'GET') {
      try {
        const email = await checkAccess(req.headers);
        person = people.get(email) ?? null;
        if (!person) return send(403, { email, ready: false, error: 'This account can’t use the AI helper.' });
        const today = used.get(person.label);
        const count = today?.day === now().toISOString().slice(0, 10) ? today.count : 0;
        return send(200, { email, ready: true, usedToday: count, dailyLimit });
      } catch (err) {
        if (err instanceof AccessError) return send(401, { error: err.message });
        return send(503, { error: 'Couldn’t check the sign-in. Try again.' });
      }
    }
    // Where "Sign in for AI" goes: Access signs you in first, then this page links back into the app.
    // An iPhone Home Screen app opens the sign-in in its own window with no Back button (Nov 19: it
    // was left on whoami's JSON), so the page must offer the way back; in a browser tab, you close it.
    if (url.pathname === '/ai/signin' && req.method === 'GET') {
      let status = 200;
      let message;
      try {
        const email = await checkAccess(req.headers);
        person = people.get(email) ?? null;
        if (person) message = `You’re signed in for AI as ${email}.`;
        else [status, message] = [403, `${email} can’t use the AI helper.`];
      } catch (err) {
        if (err instanceof AccessError) [status, message] = [401, 'You’re not signed in. Open this page again to sign in.'];
        else [status, message] = [503, 'Couldn’t check the sign-in. Try again.'];
      }
      return sendPage(res, status, message, returnPath(url.searchParams.get('then')));
    }
    // --- AI work in the background (#166, ./queue.mjs) ---
    // "confirm" is tried before an id, or results/confirm would read as a result called "confirm"
    const workPath = url.pathname.match(/^\/ai\/(work|results)(?:\/(confirm)|\/([\w-]{1,64})(?:\/(now))?)?$/);
    if (workPath) {
      const [, area, confirmPath, id, now_] = workPath;
      if (!queue) return send(501, { error: 'Background AI work isn’t switched on yet.' });
      const write = req.method === 'POST';
      if (!write && req.method !== 'GET') return send(405, { error: 'Use GET or POST.' });
      if (write) {
        const origin = req.headers.origin;
        if (origin !== undefined && origin !== appOrigin) return send(403, { error: 'Wrong site.' });
        if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(415, { error: 'Send JSON.' });
      }
      try {
        const email = await checkAccess(req.headers);
        person = people.get(email) ?? null;
        if (!person) return send(403, { error: 'This account can’t use the AI helper.' });
      } catch (err) {
        if (err instanceof AccessError) return send(401, { error: err.message });
        return send(503, { error: 'Couldn’t check the sign-in. Try again.' });
      }
      let body = null;
      if (write) {
        try {
          body = JSON.parse(await readBody(req, area === 'work' && !id ? MAX_WORK_BODY : MAX_BODY));
        } catch (err) {
          if (err instanceof TooLarge) return send(413, { error: 'The request is too large.' });
          return send(400, { error: 'The request isn’t valid JSON.' });
        }
      }
      try {
        if (area === 'work' && !id && write) return send(202, queue.submit(person.label, validateWork(body)));
        if (area === 'work' && id && !now_ && !write) {
          const state = queue.get(person.label, id);
          return state ? send(200, state) : send(404, { error: 'Unknown work: send it again.', unknown: true });
        }
        if (area === 'work' && id && now_ && write) {
          const state = queue.runNow(person.label, id);
          return state ? send(200, state) : send(404, { error: 'Unknown work: send it again.', unknown: true });
        }
        if (area === 'results' && !id && !confirmPath && !write) {
          const b64 = (bytes) => Buffer.from(bytes).toString('base64url');
          const list = queue.resultsFor(person.label).map((r) => ({ ...r, sealed: { v: 1, epk: b64(r.sealed.epk), iv: b64(r.sealed.iv), ct: b64(r.sealed.ct) } }));
          return send(200, { results: list });
        }
        if (area === 'results' && confirmPath && write) {
          const ids = body?.ids;
          if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((x) => typeof x === 'string' && /^[\w-]{1,64}$/.test(x))) {
            return send(400, { error: 'ids: 1 to 500 result ids.' });
          }
          return send(200, { deleted: queue.confirm(person.label, ids) });
        }
        return send(404, { error: 'Not found.' });
      } catch (err) {
        if (err instanceof WorkError) return send(err.status, { error: err.message });
        throw err;
      }
    }

    if (job === null || !Object.hasOwn(JOBS, job)) return send(404, { error: 'Not found.' });
    if (req.method !== 'POST') return send(405, { error: 'Use POST.' });

    // Only our own site's pages may call (a page elsewhere can't, even with the Access cookie):
    // a JSON content type forces a browser's cross-site preflight, which we never answer.
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== appOrigin) return send(403, { error: 'Wrong site.' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(415, { error: 'Send JSON.' });

    try {
      const email = await checkAccess(req.headers);
      person = people.get(email) ?? null;
      if (!person) return send(403, { error: 'This account can’t use the AI helper.' });
    } catch (err) {
      if (err instanceof AccessError) return send(401, { error: err.message });
      return send(503, { error: 'Couldn’t check the sign-in. Try again.' });
    }

    let body;
    try {
      body = JSON.parse(await readBody(req, job === 'map' ? MAX_MAP_BODY : PICTURE_JOBS.has(job) ? MAX_PICTURE_BODY : MAX_BODY));
    } catch (err) {
      if (err instanceof TooLarge) return send(413, { error: 'The request is too large.' });
      return send(400, { error: 'The request isn’t valid JSON.' });
    }

    // The job's own model if it has one (mapping: Sonnet), else the helper's; a chosen model, from the allowed few only
    if (JOBS[job].model) chosen = JOBS[job].model;
    if (typeof body === 'object' && body !== null && body.model !== undefined) {
      if (typeof body.model !== 'string' || !models.has(body.model)) {
        return send(400, { error: 'model: one of ' + [...models].join(', ') + '.' });
      }
      chosen = body.model;
    }

    let input;
    try {
      input = JOBS[job].validate(body);
    } catch (err) {
      if (err instanceof InputError) return send(400, { error: err.message });
      throw err;
    }

    // Limits: one request at a time per person, and so many a day
    if (busy.has(person.label)) return send(429, { error: 'Your previous AI request is still running.' });
    const day = now().toISOString().slice(0, 10);
    const today = used.get(person.label)?.day === day ? used.get(person.label) : { day, count: 0 };
    if (today.count >= dailyLimit) return send(429, { error: `You’ve used today’s ${dailyLimit} AI requests. More tomorrow.` });
    today.count += 1;
    used.set(person.label, today);
    busy.add(person.label);

    // Every Claude Code run this request makes is counted, and the totals go back with the answer (#208)
    const meter = createMeter();
    const runCounted = metered(run, meter, JOB_KINDS[job] ?? job);
    const usage = () => ({ usage: meter.summary() });
    try {
      // Reading a page now (#175): Haiku, then Sonnet if needed, exactly as the batch reads one
      if (JOBS[job].custom) {
        try {
          const read = await readPage(input, person.token, person.label, { run: runCounted, timeoutMs, command: options.command, extraEnv: options.extraEnv, log });
          attempts = 1;
          return send(200, { ...read, ...usage() });
        } catch (err) {
          if (err instanceof ClaudeError && err.code === 'timeout') return send(504, { error: err.message, ...usage() });
          return send(502, { error: 'The page couldn’t be read. Try again.', ...usage() });
        }
      }
      const prompt = JOBS[job].prompt(input);
      let lastProblem = null;
      while (attempts < 2) {
        attempts += 1;
        try {
          const text = await runCounted({
            prompt,
            system: systemPrompt(),
            token: person.token,
            model: chosen,
            timeoutMs: JOBS[job].timeoutMs ?? timeoutMs,
            command: options.command,
            extraEnv: options.extraEnv,
            // A box's picture for Explain and Ask (#175): sent as an image, never inside the prompt's DATA
            ...(input.image && { image: input.image }),
          });
          const answer = JOBS[job].check(text, input);
          // Say which model answered when one was asked for (comparing); other replies stay as they were
          return send(200, { ...(body.model === undefined ? answer : { ...answer, model: chosen }), ...usage() });
        } catch (err) {
          if (err instanceof ClaudeError && err.code === 'timeout') return send(504, { error: err.message, ...usage() });
          if (!(err instanceof ReplyError || err instanceof ClaudeError)) throw err;
          lastProblem = err;
        }
      }
      return send(502, { error: `The AI’s answer wasn’t usable, twice (${lastProblem?.message}). Try again.`, ...usage() });
    } catch (err) {
      log({ at: now().toISOString(), job, person: person.label, error: err instanceof Error ? err.name : 'unknown' });
      return send(500, { error: 'Something went wrong in the AI helper.' });
    } finally {
      busy.delete(person.label);
    }
  };
}

class TooLarge extends Error {}

/** The body as text; rejects with TooLarge past `max` bytes (after draining a little, so the client hears why). */
/**
 * Where /ai/signin's link goes: a path on this same site (the app's own, e.g. "/#/class/x"), never
 * another site ("//evil.example", "https://…", "/\\evil"), and never back into /ai/. Anything else is "/".
 */
export function returnPath(then) {
  if (typeof then !== 'string' || then.length > 300) return '/';
  if (!/^\/(?![/\\])[A-Za-z0-9\-._~/?#=&%+:@!$'()*,;]*$/.test(then)) return '/';
  if (then.startsWith('/ai/') || then === '/ai') return '/';
  return then;
}

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A plain page with no script or style of its own, so its CSP can forbid everything. */
function sendPage(res, status, message, back) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>AI sign-in</title>
</head>
<body>
<p>${escapeHtml(message)}</p>
<p><a href="${escapeHtml(back)}">Back to the app</a></p>
<p>If this opened in a new tab, you can close it.</p>
</body>
</html>
`;
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
  });
  res.end(html);
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= max) chunks.push(chunk);
      else if (size > max * 4) req.destroy(); // still sending far too much: hang up
    });
    req.on('end', () => (size > max ? reject(new TooLarge()) : resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
    req.on('close', () => size > max && reject(new TooLarge()));
  });
}

/** The people and their tokens, from PERSON_1_EMAIL / PERSON_1_TOKEN, PERSON_2_..., in the environment. */
export function peopleFromEnv(env) {
  const people = [];
  for (let n = 1; n <= 20; n++) {
    const email = env[`PERSON_${n}_EMAIL`];
    const token = env[`PERSON_${n}_TOKEN`];
    if (!email && !token) continue;
    if (!email || !token) throw new Error(`PERSON_${n}_EMAIL and PERSON_${n}_TOKEN must both be set.`);
    people.push({ email: email.trim().toLowerCase(), token: token.trim(), label: `person${n}` });
  }
  return people;
}
