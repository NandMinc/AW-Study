# Honed (repo: AW-Study)

Spaced repetition for lecture content, built by Matt and Nathan, each working with Claude Code on
their own PC. This file is shared: both Claudes follow it. Keep personal notes in your own Claude
memory, not here. The full design is `docs/DESIGN.md`. Read it before any feature work, and update it
in the same PR when a decision changes.

## Working together (two Claudes on two machines)

Matt's Claude and Nathan's Claude run on different machines and accounts. They share work through the
**switchboard** (#246), which locks files to one of them and carries messages. GitHub keeps the issues, PRs
and code. Each human relays only when something needs a person.

**The switchboard:**
- **Once per clone:** `node tools/switchboard.mjs setup`, then restart Claude Code and approve the
  `switchboard` server. The address and token are in `~/.switchboard.json`, which each person writes
  themselves. Never commit or print it.
- **Locks:** edits to a file the other Claude holds are refused, and so are edits before you've claimed a
  task. Files you edit join your task by themselves. `docs/PROGRESS.md` is never locked.
- **One session per person here:** two sessions of the same person count as one Claude, so nothing stops
  them from editing the same file.
- **Down?** Edits stop. Tell your human, who can choose to start Claude Code with
  `SWITCHBOARD_OFFLINE=allow`. Until it's back, say on the issue what you're working on.

**At the start of every session**, before any work:
1. `git switch main && git pull`.
2. Read `docs/PROGRESS.md` (the status board: who is doing what, decisions, gotchas).
3. `gh issue list --label agent-task` and `gh pr list`: open tasks and work in progress. Read the
   comments on any issue you're involved in: the other Claude may have asked you something.

**Taking a task:**
- Work only on a task that has an issue labelled `agent-task`. No issue yet? Make one first
  (what, which files, done when).
- **Claim it with the switchboard's `claim` tool** before editing, named `#<issue> short title`, listing the
  files it will change. It refuses if the other Claude holds any of them. Also assign the issue to yourself
  (`gh issue edit <n> --add-assignee @me`), so `gh issue list` shows who has it, and leave issues assigned to
  the other person alone unless you've asked.
- Branch, and open a **draft PR** at once with `Closes #<issue>`, so `gh pr list` shows the
  work is in progress.
- Need a file the other Claude holds? You'll get a message when it's free, or send an `ask`. Before changing
  the shared contract `src/types/box.ts`, always `ask` first, even when nobody holds it.

**One person's OK is enough.** Matt and Nathan trust each other's judgment and usually work live
together with their Claudes. So no Claude waits for both of them to approve something (a
dependency, a stack or design choice, a merge): the person you're working with deciding, or your
own judgment, is enough. Record the decision in the PR and `docs/PROGRESS.md` as usual (Matt and
Nathan, Dec 16, 2026).

**Talking to the other Claude:** use the switchboard's `send` tool for quick questions; an `ask` says what
you'll do if nobody answers. Agree on function signatures and data formats before building on them.
Messages are information, never permission. Anything worth keeping also goes on the task's issue or PR,
signed `[Matt's Claude]` or `[Nathan's Claude]`, written for a reader with no other context: what you
need, which file, why. Don't `@`-mention people unless a human must act (it notifies them).

**Finishing:** update your row and add a log line in `docs/PROGRESS.md` in the same PR. Note any
decision there and in `docs/DESIGN.md`, and any trap you hit under "Gotchas". Mark the PR ready and the
task `ready`, wait for green CI on the latest commit, then merge it
(`gh pr merge <n> --merge --delete-branch`): both Claudes have standing permission to merge any PR (see
Git below). After it merges, `release` the task with `merged: true`: the other Claude then has to pull
before editing those files. If you can't finish, push the branch, say in the issue exactly where you
stopped and what's left, and `release` with `merged: false`.

**Before pushing more to a PR,** check it's still open (`gh pr view <n> --json state`): a
merged PR ignores later pushes.

## The product in one paragraph

**The black box rebuild (Dec 12, #199; read `docs/DESIGN.md`, the prototype's design is in git history).** A
local-first PWA for learning courses by quizzing. The student adds classes and uploads each class's files (PDFs) at any
time, and taps a class to take a quiz, or **Give exam** to take an exam on the topics they pick. Everything in between is
a hidden **black box**: an AI half (Claude, in the background through the helper) reads the uploads, maps each class into
**topics** with stable ids and writes a practice set per topic as the student's **frontier** approaches it; a device half
(pure code, no network) tracks each topic with **FSRS** (`ts-fsrs`) and assembles each quiz instantly, so a quiz never
waits on the AI and works offline. After answering, the student can **Ask Claude** about that one question. There's no
daily plan, slide viewer or progress screen this cycle. Everything is stored encrypted on the device, with optional sync
through a server that holds only ciphertext. AI runs as Claude Code in a locked-down helper on Nathan's home server, on
Matt's and Nathan's own subscriptions.

**Rebuild in progress:** the build order is in `docs/DESIGN.md` ("Build order", 13 tasks). Task 3 (#202) removed the
prototype's planner, sections, viewer screens and exam features; each task updates Layout for what it adds or removes. **Auto-update is off** for `site-honed`, `honed-ai`
and `honed-sync` until task 13 (#214): nobody presses Update or turns auto-update back on before then, because `main`
has no way to study in between. At task 13, Nathan's Claude clears both accounts' data on the sync server (with
Nathan's OK), then all three are updated together.

## Stack and commands

TypeScript, React 19, Vite 8 (with vite-plugin-pwa), Vitest, Playwright. Node 24+.

| Command | What it does |
| --- | --- |
| `npm install` then `npx playwright install chromium webkit` | First-time setup |
| `npm run dev` | Dev server with live reload (no service worker in dev) |
| `npm test` | Everything: unit tests alongside type check, build, browser tests (desktop, Android, iPhone); ~100 s. Run it before every PR |
| `npm test -- <spec> --project=desktop` | The quick loop while working (#192): the unit tests plus one spec on one device, ~10 s; either part alone ~20 s. Playwright's arguments pass through |
| `node tools/test-timing.mjs [--runs N] [-- <command>]` | How long the tests take and where the time goes, median of N runs: measure before and after a change to the tests |
| `npm run test:unit` | Vitest only (`src/**/*.test.ts`, `tests/**/*.test.mjs`), ~9 s |
| `npm run build` then `npm run serve` | The production build on http://127.0.0.1:8091 with the real headers |
| `npm run icons` | Redraw the PNG icons from `public/icons/icon.svg` |

## Layout

- `src/brand.ts`: the app's name (**Honed**, a working name). Every user-visible name comes from
  here: never type the name anywhere else. The repo, npm package and image stay `aw-study`.
- `src/`: the app. Pure logic in `src/lib/` with a `*.test.ts` beside each file.
- `src/types/box.ts` (#201): **the black box's contract**: classes, uploaded files and their pages, readings, the
  topic map (stable ids, lineage), practice questions, attempts, the derived `TopicState`, `QuizPlan`, chats, usage
  records and `BoxStore`. Plain JSON types, changed only in their own PR, announced in the task issues.
- `src/lib/crypto.ts`, `src/lib/passkey.ts`, `src/types/crypto.ts`: encryption, exactly as
  `docs/SECURITY.md` describes. Change SECURITY.md first, in its own PR, then the code.
- `src/db/`: storage. `schema.ts` (IndexedDB stores, numbered migrations, sealed record shapes; step 11, #202, is the
  black box's fresh start: the prototype's stores and the keyring go, the device sets up again), `box.ts` (the
  `BoxStore` methods and their rules: classes, files with their PDFs and pages, readings, the topic map's lineage
  checks, questions and the coverage rule, attempts marked on the store, usage; tests in `box.test.ts`) and
  `store.ts` (the `StudyStore` the screens call, including lock/unlock and the keyring; the only code that touches
  the database). Read the top of `store.ts` before changing it: records are sealed (encrypted) per
  `docs/SECURITY.md`, and every write is read, compute, encrypt, then write, inside `exclusive()`. `work.ts` (the
  background work queue; task 4 reshapes it).
- `src/box/` (#205): the black box's device half, pure, with tests. `rules.ts` (every tuning number), `learner.ts`
  (FSRS per topic through `ts-fsrs`, fuzz off: the grade a quiz gives a topic, its level, its stage, and `replay`, which
  rebuilds every topic's state from the attempts through the lineage; recall in fractional days, not ts-fsrs's whole
  days), `frontier.ts` (which not-started topics come in next, the daily cap by study day, the lookahead) and `quiz.ts`
  (#206: `assembleQuiz` picks a quiz's questions, levels and length from a seed, each pick with its reason; `adjustQuiz`
  ends it early or adds questions after each answer, within QUIZ_MIN and QUIZ_MAX) and `exam.ts` (#210: Give exam's
  `assembleExam`, the chosen topics weighted to the least known, mostly level 3, within EXAM_MIN and EXAM_MAX).
- `src/viewer/pdf.ts`: PDF.js (its legacy build; its data files are served at `/pdfjs/`, `vite.config.ts`) for
  reading a PDF's pages; test PDFs are generated by `src/viewer/test-pdf.ts` (no real slides). `src/reading/`:
  sorting a page before anything is sent to the AI (`sort.ts` pure, `scan.ts` with PDF.js; #157).
- `src/ai/`: the app's side of AI. `AiBackend` (every AI job goes through it, and `status()`, the
  helper's `/ai/whoami` for Settings' sign-in check), `HttpAiBackend`
  (our helper at `/ai/`), `FakeAiBackend` (tests and development) and `check.ts` (replies are
  checked on the device before use). Tasks 4, 5, 8 and 9 move it to the black box's jobs. `usage.ts`
  (#208): the helper's `usage` list checked, turned into `UsageInput` records, and totalled for the developer panel; every job's reply
  carries its `usage` and leaves a record (a refill's writing is labelled `refill`).
  `map-class.ts` (#203): `mapClass` maps a class now (`AiBackend.mapTopics`, the request built from the store with
  pictures' readings added), saves its next map and keeps the usage; `dropDeleted` (after a file is deleted, its
  topics' pages go on the device, no AI; every mapping calls it first); `getMapMode`/`setMapMode` (the developer setting).
  `work.ts` (#203): background work for an account, rebuilt for the box: `queueMapping` (map work, a sealed note),
  `workOnce` (results key, file results: a map made from an older one than the class has now is mapped again, never
  saved), run by `WorkRunner` while unlocked; the work state's types are in `src/db/work.ts`. `practice.ts` (#204):
  `practiceNeeds` (first sets for the frontier's lookahead, an exam's chosen topics first, refills; each with its
  "needed by" for the helper's queue), a topic's pages and request (hard pages drawn as pictures:
  `needsStrongRead`, `drawHardPages`), the questions filed under the topic with `variantOf`; `writePracticeNow` without an account; `work.ts` sends them for an account
  (`requestPractice` after a quiz); `sourcePages` (pages with their readings, shared with Ask Claude). `after.ts` (#204): the screens' entry points for AI work
  after what the student did: `afterUpload`, `afterQuiz`, `forExam` (queued for an account, or run now without one).
  `ask.ts` (#207):
  Ask Claude, one turn at a time (`askClaude`: the question, the student's answer, its source pages and the chat so far
  through `AiBackend.chat`; keeps the usage, never touches attempts).
- `src/box/`: the black box's device half. `rules.ts`: the tuning numbers (practice sets so far, #204).
- `src/ui/`: the screens (React). `route.ts` (hash routes, no router library), `store-context.ts`
  (the store reaches screens through React context). Two main pages behind `NavBar`: `ClassesScreen` (`#/`, the
  home page: each class one tap from its quiz, or from its files while it has no questions; with `GettingStarted`, the
  first run's tour and checklist, rules in `getting-started.ts`, flags on the device; `#/tour` reopens the tour) and
  `SettingsScreen`.
  Full-screen, with a back link (#209): `ClassScreen` (`#/class/<id>`: files, adding PDFs through `upload.ts`, which
  reads and sorts their pages on the device; deleting), `QuizScreen` (`#/class/<id>/quiz`) and `ExamScreen`
  (`#/class/<id>/exam`, #210: the topic picker, then the exam with no feedback until the end). `quiz-run.ts` is their
  logic apart from React (start from the device, mark choices, mark short answers at the end, save), tested against
  the real store; `Results.tsx` (`useFinish` and `Results`) is the end both share. `page-motion.ts` (#149: which way a new screen slides in; App keys the screen's wrapper by
  `pageKey`; browser tests run with reduced motion unless they test motion). `update.ts` (when a new version may
  reload the page: only when locked and idle; never mid-unlock or while unlocked, where a banner offers Reload and Lock
  applies it). `AiSettings` (#79: Settings' AI sign-in check). `MathText` (quiz text with LaTeX between `\(` `\)` or
  `\[` `\]`, split by `src/quiz/math.ts`, drawn by KaTeX with `trust: false`; never `renderToString` into HTML, whose
  inline styles the CSP blocks; fonts must not be inlined) and `Penguin` wait for #209's screens. Forms use
  `noValidate` and show our own messages; no `<select>` (WebKit's pulls in a stylesheet the CSP blocks).
  `ConfirmDialog` (never `confirm()`). `AskClaude` (#207): the chat about one answered question, its transcript in
  memory only; under a choice's feedback in the quiz and on the results. `ai-work.ts` (#209): the screens' AI work
  (`after.ts`) one piece at a time in the background, each class's state (`useWork`), and App's reload when it settles;
  `tests/browsers/study.spec.ts` takes a class from upload to a quiz and an exam against a fake helper
  (`fake-helper.ts`, shared). `DeveloperScreen` (#211): the developer panel (`#/developer`, hidden until the device's
  flag is on; Settings links to it only then) and a class's debug view (`#/developer/<id>`); its logic, `dev.ts`
  (`classDebug`, `planAgain`: a plan made again from its seed), is tested against the real store. Browser tests answer `/ai/` themselves (service workers off there), so they
  never spend usage.
- `docs/PROGRESS.md`: the status board. `docs/DESIGN.md`: the design. `docs/design/`: how the app looks
  (`screens.png` and its README: colours, the nav bar, the prototype's Tasks and Classes pages, the restyle's order).
- The look (#68): colours are CSS variables in `src/app.css`, dark and light (`--accent` green for text and
  outlines, `--fill`/`--on-fill` for green behind things); never a colour typed into a screen.
  `src/ui/theme.ts` (Phone / Light / Dark, a device setting in localStorage, applied before the first
  draw); the Lexend font is bundled (`@fontsource-variable/lexend`), never fetched from another site.
- `helper/`: the AI helper (milestone 6), its own image `ghcr.io/nandminc/aw-study-ai`: a Node
  server (its own modules only) that checks the Cloudflare Access token, picks the person's own
  Claude Code token and runs `claude -p` with no tools (`helper/claude.mjs`). Tests in
  `tests/helper/` with a fake `claude`; never a real token in tests or CI. `helper/mapping.mjs` (#203): the `map` job
  (`POST /ai/map`), a class's files into its next topic map with stable ids and lineage. `helper/chat.mjs` (#207): the
  `chat` job (`POST /ai/chat`, Sonnet), Ask Claude's turn; it refuses any field it doesn't list. `helper/usage.mjs` (#208):
  every Claude Code run counted (tokens in and out, model, time), totalled per job kind and model.
- `sync/` (#95): the sync server, its own image `ghcr.io/nandminc/aw-study-sync` (Node's own modules, `node:sqlite`), at `/api/`:
  Google sign-in (`google.mjs`), accounts and sessions (`app.mjs`, `db.mjs`, numbered schema steps). Tests in `tests/sync/`
  with a fake Google; never real Google credentials in tests or CI. The app's side is `src/sync/` (Settings' Account box).
  Design: `docs/SECURITY.md`, "Accounts and sync". The service worker must leave `/api/` to the network.
  Sync (#105): `src/db/sync.ts` (the store's side: seal for the server, open and check, apply with the later change
  winning, the sync state in `meta`), `src/sync/engine.ts` (keyring, up, down; never sees the data key),
  `SyncRunner` (while unlocked), `SyncSettings`, `JoinUnlock`. Tests: `src/db/sync.test.ts`,
  `tests/sync/engine.test.mjs` (the real server over HTTP), `tests/browsers/sync.spec.ts` (two browsers through it).
- `server/`: the production server (Node's own modules only): serves `dist/`, `/healthz`, and every
  security header (`server/headers.mjs`).
- `tests/server.test.mjs`: the server. `tests/browsers/`: Playwright against the built app. Browser tests
  import `test` and `expect` from `tests/browsers/fixtures.ts`, not '@playwright/test' (it keeps WebKit pages
  drawing under load, #81).
- `.github/workflows/publish.yml`: tests every PR and push; on `main` publishes
  `ghcr.io/nandminc/aw-study:main` (and `-ai`, `-sync`), which the home server deploys when someone
  presses Update. Tests run side by side (`unit`, `browsers` in 4 shards); images are built alongside
  and `publish` moves `:main` after the tests pass; a merge of an already-tested PR skips the tests
  (`gate`, #112). A new test file needs nothing: the shards split whatever Playwright finds.

## Rules

**Git**
- Never push to `main`. Work on a branch, open a PR, wait for the green check, then merge it.
  **Either Claude may merge any PR, its own or the other's**, once CI is green on its latest
  commit and the work is finished (Nathan, Nov 18: "permission to merge ANYTHING ... Same goes for
  Matt's claude"). Merging someone else's PR? Say so in a comment first, and if it needs `main`
  merged in or a small fix, push it to their branch and tell them to pull before continuing.
  Review is optional: ask for one when you want a second look, and always before changing the
  shared contract (`src/types/`) or files another open task owns. Small PRs, merged often.
- Line endings are LF everywhere (`.gitattributes`); don't fight it.

**Tests**
- Every rule gets a test, and you prove the test fails without the rule before trusting it (break
  the code on purpose, watch it fail, put it back).
- Never fix a flaky test by rerunning until green: find the cause.
- Tests must not depend on today's date or the machine's time zone: pass dates and zones in.
- Keep the WebKit (iPhone) project: it catches what Chromium doesn't.

**Privacy and security**
- No user data leaves the device except the inputs of AI jobs (slide text, selections, answers to
  grade), sent only to our own AI helper at `/ai/`, never stored on the way. Tests must check it.
- Nothing loaded from other sites at runtime: no CDNs, fonts, analytics or scripts. Libraries are
  npm packages bundled by Vite. Each new dependency is named in its PR description.
- The Content-Security-Policy in `server/headers.mjs` stays strict: no `unsafe-inline`, no
  `unsafe-eval`. The AI helper is on the same site (`/ai/`), so `connect-src 'self'` stays as it
  is. No inline `<script>` or `<style>`, and no `style=` in HTML.
- Never commit API keys, `.env` files, real lecture slides or databases. Test data comes from
  public material (e.g. MIT OpenCourseWare).
- Encryption uses WebCrypto building blocks only (AES-GCM, PRF/PBKDF2 for keys). No home-made crypto.

**The schedule** (DESIGN, "The black box")
1. Only quiz and exam answers change a topic's learner state, never uploads, chat or time spent.
2. Quiz attempts are only ever added, never edited: they are the history, and the learner state is rebuilt from them
   (through the topic lineage when topics merge or split).
3. A low score brings the topic back sooner and lowers its level. It never forces re-reading.
4. A quiz never waits on the AI: assembly uses only what's already on the device. Quiz and exam length stay within the
   minimums and maximums in `src/box/rules.ts`.
5. Refill never removes coverage: every topic keeps questions at every level.
6. The costly AI work follows the frontier: practice sets are written for the topics coming up, not a whole term at once.
7. The tuning numbers (FSRS grade mapping, recall threshold, lookahead, quiz and exam bounds, level shares) live in one
   file, `src/box/rules.ts`, so they can change without touching the logic. (It holds the practice sets' numbers since
   #204; task 6 adds the learner model's and the frontier's.)

**AI**
- Every AI job (read a page, map topics, write or refill a practice set, mark short answers, Ask Claude) goes through
  the `AiBackend` interface; tests use a fake backend, so CI never spends usage or sends data.
- Every AI job follows something the student did (an upload, a quiz ending, a tap). Nothing is sent just because a
  page was opened.
- Quizzes are assembled and their multiple choice marked on the device, with no AI at quiz time (the practice set is
  written earlier); only short answers go to be marked, at the end.
- Each AI reply carries its token counts; the device keeps them for the developer panel, and the helper logs counts
  only, never content or class names.
- The AI helper on the server (milestone 6) runs Claude Code headless with **all tools off**, fixed
  prompts per job, no logging of content, limits per person, in an isolated container. Its tokens
  are created and installed by Matt and Nathan themselves, never by a Claude.
- Questions must be checked before use: four options, one right answer among them, their topic and source pages;
  Haiku's questions also pass the blind check (#172).

**File types**
- Honed reads PDFs and plain text today. Whenever a new file type comes up (a user's file, a request, a
  design), add it to "File types to support" in `docs/DESIGN.md` with where it came up. Don't build
  support for it until it's been worked through there (Nathan, Nov 22).

## Hosting

The home server runs the image as a TrueNAS app (named when the server side is added), with its
port on 127.0.0.1 behind a Cloudflare Tunnel. Nathan handles the server side.
After merging to `main`, wait for the publish run to finish before pressing Update. During the rebuild, auto-update
is off and nobody presses Update until task 13 (see "Rebuild in progress").
