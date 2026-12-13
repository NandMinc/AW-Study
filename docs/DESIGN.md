# Honed: Design

Dec 12, 2026 · Matt and Nathan, with Claude. Rewritten for the **black box rebuild** (#199), agreed by Matt and
Nathan on Dec 12; Matt settled the follow-up questions the same day. The prototype's lecture-and-planner design
(Nov 18-28) is in git history, and so is the flashcard design before it. **This file is the one to keep current**:
update it in the same PR as any decision that changes it.

## Summary

Honed helps a student learn their courses by quizzing them. The student adds their classes and uploads the class's
files (slides, handouts, past exams) whenever they like, and takes a quiz whenever they like. Everything in between is
a hidden **black box**: it reads the uploads, maps them into topics, keeps a growing set of practice questions, tracks
how well the student knows each topic, and builds each quiz for them.

It's a web app (installable on a phone or computer) that keeps everything encrypted on the student's own device, with
optional sync between devices, and uses Claude (on Matt's and Nathan's own subscriptions) for the AI.

Code: [github.com/NandMinc/AW-Study](https://github.com/NandMinc/AW-Study).

**What changed (Dec 12):** the prototype (Nov 17-28) was built around lectures: a daily study plan, sections of
slides read in a built-in viewer, then a quiz. Using it showed the plan and the slide reading were work the student
didn't want to do. The rebuild keeps the foundations (encryption, sync, the AI helper, reading pictures, question
levels) and replaces the study-plan side with the box.

| | Prototype (Nov 2026) | Black box (this cycle) |
| --- | --- | --- |
| Core unit | Section: one lecture's slide range | Topic: found by Claude across all of a class's uploads |
| What the student does | Daily Tasks checklist, read slides in the viewer, then quiz | Open a class, take a quiz or give themselves an exam |
| When they study | Daily, within a minutes budget | Whenever they want; no daily plan |
| Questions | Bank per section, written in the background | Practice set per topic, written as the student reaches the topic, refilled |
| What's due | A score table set the next date | FSRS per topic: the chance they'd recall it now |
| Quiz length | Set by the planner from the last score | Decided by the box, and can change during the quiz |
| Help with a question | Explain this / Ask about this in the slide viewer | Ask Claude about a question, from inside the quiz |
| Slides | Shown in the built-in PDF viewer | Uploaded and read, not shown |
| Exams | Dates, pull-forward, exam practice, a style guide | A Give exam button: topics the student picks, weighted to their weak spots |

## Decisions

| Topic | Decision |
| --- | --- |
| The rebuild (Dec 12, Matt and Nathan) | The student sees classes, uploads, quizzes, Give exam and a chat about one question. Everything else is the box. |
| Fresh start (Dec 12, Matt) | No migration. A new store, the sync server wiped (keyrings included), old backups refused. Matt and Nathan re-upload. |
| Learner model (Dec 12, Matt) | FSRS per topic, with `ts-fsrs` (MIT, used here before in #5): a new dependency, agreed. |
| Exams (Dec 12, Matt) | Rebuilt as one Give exam button on the learner model, with the student choosing the topics. No dates this cycle. |
| Background work (Dec 12, Matt) | Led by the frontier: cheap reads for everything at upload, the costly work only for the topics coming up. Refills wait while offline. |
| Usage log (Dec 12, Matt) | Token counts per AI job, totalled on the device; the helper still logs counts only. |
| Where data lives | On each device, encrypted. Optional sync through Nathan's server, which holds only ciphertext (`docs/SECURITY.md`). |
| AI | Matt's and Nathan's Claude subscriptions, through Claude Code in a locked-down helper on Nathan's home server. Not for other users. |
| Files | PDF only this cycle (open question: file types). |

**Still standing:** TypeScript, React and Vite; IndexedDB storage encrypted as in `docs/SECURITY.md`; accounts, sync,
remember this device and Google unlock; the AI helper, its queue and the results keys; the name Honed (working);
hosting at honed.pacificfish.ca; both Claudes coordinating through `agent-task` issues.

## What the student sees

Five things: their classes, uploading files, quizzes, a Give exam button, and a chat with Claude about one question.
There are no progress screens, stats or schedules this cycle; feedback on progress comes in a later cycle, once Matt and
Nathan have a feel for the new flow.

1. **Setup.** As before: a passphrase or passkey, a recovery key, and optional Google sign-in and sync. The first-run
   tour and the Getting started checklist (#136) are rewritten for the new flow.
2. **Home: the class list.** Each class is one tap away from its quiz. A class with no questions yet says it's still
   being prepared, or asks for an upload.
3. **Add a class.** The minimum is a name (open question: class setup fields).
4. **Upload.** Add files to a class at any time: one lecture, or a whole term at once. Uploads happen in the background,
   with a quiet indicator while Claude is still reading them.
5. **Quiz.** Tap a class and the quiz starts instantly, built from that class's practice set. Multiple choice is marked
   on the spot; short answers are marked by the AI at the end (`grade-many`). The student can stop at any time, and
   every answer given still counts.
6. **Give exam.** A button on each class. The student picks what it covers (all topics, or any set, listed by name in
   course order) and starts it: an exam-style quiz with no feedback until the end, weighted towards the topics they
   know least (The black box, section 7).
7. **Ask Claude about this question.** After answering, the student can open a chat about that one question. Claude
   sees the question, the correct answer, the student's answer and the source material it came from. This replaces
   Explain this, Ask about this and the slide viewer.

The look stays: the colours and themes, Lexend, the nav bar's style, the animations (#143-#153) and the bug button (#141).

## The black box

The box has two halves. The **AI half** runs in the background after uploads: it reads pictures, maps topics, writes
practice sets and refills them. The **device half** is pure, tested code with no network: it tracks what the student
knows and assembles each quiz and exam. **A quiz never waits on the AI**: it starts instantly, works offline and costs
no usage.

```mermaid
flowchart TB
    subgraph student["What the student sees"]
        upload["Upload files"]
        quiz["Quiz or exam"]
        ask["Ask Claude"]
    end
    subgraph ai["AI half: background, through the helper"]
        map["Topic map<br/>per class, stable ids"]
        sets["Practice sets<br/>per topic, refilled"]
    end
    subgraph device["Device half: no network, no usage"]
        model["Learner model<br/>FSRS per topic + the frontier"]
        assembly["Assembly<br/>picks questions and length"]
    end
    upload -->|"new upload"| map
    map --> sets
    sets -->|"questions"| assembly
    model --> assembly
    assembly -->|"builds"| quiz
    quiz -->|"answers"| model
    quiz -->|"after answering"| ask
    quiz -->|"finished: refill"| sets
```

The AI is used at exactly four moments, each following something the student did:

- after an upload: to read picture pages cheaply and update the topic map;
- as the frontier approaches a topic, or its questions run low: to write or refill its practice set;
- at the end of a quiz or exam: to mark short answers;
- when the student asks Claude about a question.

### 1. Topic map (AI, per class)

After each upload, Claude reads the new material and updates the class's topic map. Picture pages are included
(section 5 says which reads happen when).

Each topic has a stable id; a name and a short summary; a **course position** (where it falls in the term, from file
names such as "Week 4" or "Lecture 7", the order inside each file, and upload order as a tie-break); a difficulty
estimate; **source refs** (the file and pages it came from); and its **lineage** (the ids it was merged from, or the id
it was split from). Results come back sealed to the account's results key, like all background results.

Two update modes, switchable in the developer panel:

- **Full re-map:** Claude re-reads all of the class's material on every upload. It costs more and should be more accurate.
- **Incremental:** Claude reads only the new upload, with the existing map as context, and adds topics or merges them.

Topic ids must stay stable across both modes, because the student's progress hangs on them: Claude is given the
existing map and told to reuse ids for the same topics. When ids do change, the lineage keeps every answer attached:

- **Merge:** the merged topic records both source ids; its state is the weaker of the two sources' states.
- **Split:** each new topic records the id it came from and starts with a copy of that topic's state.
- **Drop (#218):** a topic retired with nothing in its place: its pages all left the class's files (a deleted file),
  or a full re-map found it matched nothing. Its answers stop counting.
- **Old ids are never reused.** Attempts keep the ids they were answered under, and the lineage resolves them to
  today's topics.
- **Drop** (#203): a topic left with no pages in the class's files (its file was deleted), or one a full re-map finds
  no longer matches anything, is retired with no replacement; its old answers stop counting.

How the job works (#203, `helper/mapping.mjs`): Claude sees files as F1, F2… and topics as T1, T2…, never real ids, and
names new topics N1, N2…; the helper translates the reply back and gives new topics their UUIDs, so the device gets a
map it can check and save. **Incremental** adds and merges only (it doesn't see an existing topic's pages, so it can't
split one); **full** may also rename, split and drop. An existing topic the reply leaves out stays where it was, so a
forgetful reply never loses progress. A whole class goes in one request: each page's text is cut to an equal share of a
300,000-character budget (200 to 1,500 characters a page), enough to tell topics apart. Mapping is one **Sonnet**
request per upload (it decides lineage). With an account it runs in the background as **map work** on the helper's
queue (`kind: "map"` on `POST /ai/work`), sealed like every background result, counted against its own daily limit
(30 a person, `HELPER_DAILY_MAPS`) rather than pages; without one, the app asks `POST /ai/map` while it's open. The
upload's picture pages are read first as **quick** reading work (`reading: "quick"`: Haiku only); a later full reading
of the same page (near the frontier) asks Sonnet when Haiku's reading says it needs it. In the app (`src/ai/map-class.ts`)
each page's text goes with what its pictures hold added; the mode is **incremental** unless the developer setting
switches full re-map on, and the first mapping of a class sends every file either way. A request's cost is kept even
when the store refuses the map it brought. In the background (`src/ai/work.ts`) a class has at most one mapping on its
way; its sealed note records the map version it started from, and a result made from an older map than the class has
now is mapped again from what's there, never saved (it would undo the newer map).

### 2. Practice sets (AI, per topic)

Each topic gets questions at the three levels (#117): **1 recognise**, **2 apply**, **3 exam-style**. Most are multiple
choice, plus some short answers (two sentences at most, 1-3 points, marked by the AI). The rules from the prototype
stay: questions stand on their own (#115: never "in this diagram"; worked problems where the subject allows), Haiku
writes the easy part and Sonnet the hard part, and every Haiku question gets the **blind check** (Haiku answers it
without the key; a miss means Sonnet rewrites it, #172).

- Each question stores its topic id, level, form and source refs (Ask Claude needs the source refs).
- A topic's first questions are written when the frontier comes within the **lookahead** of it (section 5), not when
  the topic first appears. The target count per topic and level is a tuning number.
- **Refill:** when a topic's unseen questions at a level drop below a threshold, a background job writes more.
  Variants are fine: new numbers on a maths problem, a different scenario, reworded options (`variantOf`).
- Refill is triggered by finishing a quiz, so it follows a student action. Offline, the request waits on the device and
  goes when it's back online; the quiz never waits for it.
- **Refill never cuts coverage.** Every topic keeps questions at every level. An old question is retired only once a
  replacement for the same topic and level exists.

How it's built (#204, `src/ai/practice.ts`, numbers in `src/box/rules.ts`): a first set is 4, 4 and 3 multiple choice at
levels 1-3 and 1 short answer; a level with fewer than 3 unseen questions gets back to its starting count as variants of
the questions seen (`variantOf`, paired oldest first). Nothing is retired yet, so coverage only grows. Until the frontier
(#205), the lookahead is the first 3 topics by course position the student hasn't answered anything on, so sets are
written only as far ahead as the student has got. A topic's pages go numbered 1, 2, 3… (they can come from several
files) as ordinary page work through the helper's reading, questions, blind-check and rewrite rounds; the sealed note
keeps the page references. An upload (through its new map) or a quiz marks the class pending, and the next round sends
what it needs, so offline it simply waits; a set coming back is never a reason to send another (a short set waits for
the student's next quiz). Without an account, `writePracticeNow` writes them while the app is open.
A topic's **hard pages** are read well first: a picture page not read yet, or one Haiku read that holds hard content
(chemistry, graphs, maths, circuits), goes as a picture with only its own text, for the helper's reading round (Haiku,
then Sonnet for hard content; a page Haiku read at upload costs one Sonnet read). The new reading is kept, so each page is
read well once. Without an account, the same pages go through `readPage` first. A page that can't be drawn (its PDF
isn't on this device) goes with what was read before.

### 3. Learner model (device)

Each topic's memory strength is tracked with **FSRS** (`ts-fsrs`). FSRS models how memory fades and gives each topic a
**recall probability right now**: exactly what assembly needs to rank weakest first and decide what's due, and it learns
from each student's own history instead of a hand-made score table.

- **One review per topic per quiz.** Each quiz or exam that asks about a topic counts as one FSRS review on the day it
  ends. Its grade comes from that topic's answers, weighted by level: all right is *Good* (*Easy* when right at a level
  above the topic's current one), mostly right is *Hard*, mostly wrong is *Again*.
- **Level beside FSRS:** the level the topic has reached, which a run of right answers raises and a wrong one lowers.
  Together with recall it gives the topic's stage (new, learning, known), which sets the levels its questions are asked at.
- Also kept: when the topic was introduced, when it was last seen, how many attempts it has had.
- **As built (#205):** "mostly right" is at least 60% by weight. The level rises after 3 right answers in a row at or
  above it and falls one for a wrong answer at or below it (one level a quiz at most). A probe all right at first contact
  is graded Easy and starts at level 2 (the fast-track). Stages: new until the second quiz unless fast-tracked; known at
  level 3 with recall of at least 0.85; learning otherwise. In a merge, "weaker" means lower recall at that moment, then
  lower level; a topic merged into one that already has a state counts that state too; a dropped topic's answers
  count for nothing. Recall is FSRS-6's curve in fractional days. Every number is in `src/box/rules.ts`.
- **Only quiz and exam answers change it.** Chat, uploads and time spent elsewhere never do.
- **Quiz attempts are append-only: they are the history.** Replaying them through FSRS (with its random fuzz off),
  resolved through the topic lineage, rebuilds every topic's state exactly. The state is never stored as the truth.

### 4. The frontier: a whole term uploaded at once

If a student uploads the whole semester on day one, upload date says nothing about what's new to them, so **"new" means
newly introduced to the student, not newly uploaded** (proposal; open question: the frontier).

- Every topic is either *not started* or *active*. The box brings not-started topics in by course position, a few at a
  time. That line is the frontier.
- The frontier moves forward when the student is coping: new topics come in only while the active ones are above a
  **recall threshold**, and a **daily cap** stops a whole term arriving in one session.
- The first contact with a topic is a **probe**: one or two level-1 questions. Right first time: the topic is
  fast-tracked, so a student who has already had the lecture moves through quickly. Wrong: it's new learning, and Ask
  Claude does the teaching.
- Lecture-by-lecture uploads are the same case; the frontier just reaches the end of the material sooner.
- **As built (#205):** "coping" is the active topics' average recall at or above 0.8; at most 2 new topics a quiz and
  4 a study day (days start at 4 a.m. in the student's time zone); a probe is 2 level-1 questions; the lookahead is the
  next 3 not-started topics, those coming in now included.
- **Risk:** a student can be quizzed on material their class hasn't covered yet. Fast-tracking limits the damage when
  they're ahead (open question: a hint for where the class is).

### 5. What drives the background work

The frontier, not the upload, decides when the costly AI work happens, so a whole term uploaded at once doesn't buy a
whole term of Sonnet at once. The pipeline from #151-#177 stays (sorting on the device, the helper's queue, simulated
batches, the daily page limit, results sealed to the account); what changes is what it's fed and when.

- **At upload (cheap, everything):** pages are sorted on the device (`src/reading/scan.ts`: text, pictures, blank, and
  exact fingerprints so a page is never read twice). Text pages go as text; each picture page gets **one Haiku read**,
  enough for the topic map to know what it holds. Then the topic map is updated.
- **Near the frontier (costly, a few topics at a time):** when the frontier comes within the **lookahead** of a topic
  (a tuning number in topics, say the next 3), the box sends its practice-set job: Sonnet re-reads the topic's hard pages
  (the hard kinds from the model test: chemistry, graphs, maths, circuits), then the questions are written and checked.
- **Give exam on topics past the frontier** uses whatever questions they have; a topic with none yet is written as a
  priority job, and the exam starts once it's back, or without that topic if the student doesn't want to wait.
- **"Needed by"** (the queue's deadline, which the planner used to set) now comes from the frontier: the next topics in
  line are needed soonest, the rest can wait for a cheaper batch.
- Background work needs an account (results come back through the server). Without one, jobs run straight away while
  the app is open, as before.
- **As built (#209, step 3):** the screens call `src/ai/after.ts` through `src/ui/ai-work.ts`, which runs the work one
  piece at a time in the background (no screen waits) and keeps each class's latest state: adding files or deleting one
  maps the class and writes the sets it needs; saving a quiz or exam writes refills and the next first sets; Give exam's
  **Write questions for the topics without any** asks for those first. When the work settles the screens load again
  (without remounting, so what they're saying stays). A failure shows on the class with **Try again** (and Sign in for
  AI when that's why); a class left preparing with nothing running (the app was closed mid-work, without an account)
  offers **Start it again**. Nothing starts on opening a screen.

### 6. Quiz assembly (device)

Runs on the device, instantly, from the practice set and the learner model.

- **Mix:** reviews that are due (lowest recall first), weak topics, new topics from the frontier (probes first), and an
  occasional check on a known topic, with each question's level set by its topic's stage. A known topic's quiz keeps
  one exam-style anchor question (#123), so easy questions alone can't keep it known.
- **Length, decided by the box**, from past scores and how the current quiz is going, how many topics are due, how hard
  the material is, the date and time, and upcoming tests (a hook that does nothing this cycle). **It can change during
  the quiz:** the box may finish early or add questions, between a minimum and a maximum.
- **Every tuning number** lives in `src/box/rules.ts` (which replaces `src/plan/rules.ts`).
- **Deterministic:** the same inputs and seed give the same quiz, so it can be tested; it records why each question was
  picked, and why the quiz ended or grew, for the debug view.
- **Scores are weighted by level** (#117): a question counts its level, 1, 2 or 3; a short answer counts mark ÷ points.
- **As built (#206):** topics are served in this order: due (FSRS's due date passed; lowest recall first), weak (their
  last quiz under 60% by weight), the frontier's probes (asked whole), new topics on their second contact, then one known
  topic not due (seen longest ago) as a check; one question per topic a round, at most 4 each. When that's still short,
  the other active topics fill in as checks. A question's level is drawn one below, at or one above its topic's level,
  in its stage's shares; the nearest level stands in when a topic has none at the one drawn (never for a probe). Unseen
  questions come first, then those asked longest ago. Questions of a split topic wait for new ones. The length starts at
  8, +1 per due topic, -2 after recent scores averaging 85% or more, +3 under 60%, -2 for hard material (difficulty 0.7
  or more), -3 from 10 p.m. to 4 a.m., within 5-25. During the quiz, it ends once 60% of the plan is answered with 90% so
  far, and at the last question under 60% it adds 3 more, on the topics missed a level lower; short answers count for
  neither until they're marked. Every number is in `src/box/rules.ts`.

### 7. Give exam (device, AI only to mark)

Rebuilt from scratch on the learner model: one button, no dates or scheduling this cycle.

- **The student chooses the coverage:** all of the class's topics, or any set, shown by name in course order. It's their
  choice alone; nothing is read into it from notes or files.
- **Weighted by the learner model:** questions are shared out across the chosen topics, more for lower recall and lower
  level, so the exam spends its time where the student is weakest. Every chosen topic gets at least one question.
- **Exam style:** mostly level 3, short answers at each topic's usual share, no feedback until the end, then the short
  answers marked by the AI as in a quiz.
- **Length:** longer than a quiz, chosen by the box within its own bounds (open question: exam length).
- **Counts like a quiz:** each chosen topic gets one FSRS review from its exam answers; the attempt records that it was
  an exam. The same assembly code runs it with an exam profile, so it's deterministic and explains its picks too.
- **As built (#210):** `src/box/exam.ts`. Every chosen topic gets one question; each further question goes to the topic
  with the most weight per question it already has, weight 1 + 2 × (1 − recall) + (3 − level) ÷ 2 (a topic not started
  counts as recall 0), while it has questions left. It aims for 3 a topic within 15-40, so at most 40 topics can be
  chosen. Levels 1, 2, 3 in 10/20/70%, the nearest standing in; short answers come up as often as the topic's level-3
  questions are short. A topic with no questions yet can't be ticked; the picker's **Write questions for the topics
  without any** writes them first (`forExam`, #209 step 3) and the picker fills in when they're back. The student can
  start without them meanwhile.

### 8. Ask Claude about this question (AI)

Opened by the student after answering a question, so it follows a student action. It goes through `AiBackend` and the
helper with the per-person limits, like every AI job.

- **Inputs:** the question, its options, the correct answer, the student's answer, and the text (with readings) of the
  source pages in the question's refs.
- **Multi-turn:** the helper runs `claude -p`, so each turn resends the short transcript.
- **It never changes the learner model.** Transcripts are dropped when the quiz closes (open question: saving chats).
- **Built (#207):** the helper's `chat` job (`helper/chat.mjs`, Sonnet) takes exactly those fields and refuses any other,
  so nothing else from the device can ride along; the device's side is `src/ai/ask.ts` and the chat `src/ui/AskClaude.tsx`
  (placed by #209: under a multiple-choice answer's feedback, and on the results under each short answer's mark and each
  choice to look at again). At most 10 source pages (40,000 characters of text) and 20 turns (10 questions from
  the student); a question whose files were all deleted is still talked about, with no pages. Each turn counts as one
  request against the daily limit and keeps a usage record (kind `ask`). It replaces the prototype's `explain` and `ask`
  jobs, which are gone from the helper and `AiBackend`.

## Classes, files and topics

| Thing | What it holds |
| --- | --- |
| Class | Name (open question: term dates) |
| File | An upload: the PDF itself (encrypted), its title, page count, each page's text, its sort (text, pictures, blank) and fingerprint |
| Page reading | What Claude read on a picture page: text in pictures written out, diagrams described (#168) |
| Topic map | The class's topics: id, name, summary, course position, difficulty, source refs, lineage; retired ids kept |
| Practice question | Topic, level, form, text, options and answer or points, explanation, source refs, `variantOf` |
| Quiz attempt | Quiz or exam, when, each answer with its question, topic and level, the score |
| Usage record | One AI job: kind, model, mode, tokens in and out, duration, class |

The topic state (FSRS card, level, stage) and every quiz plan are **worked out on the device each time**, never stored.

## AI

The AI runs as **Claude Code on Nathan's home server**, in a locked-down helper (`helper/`), each request on the
subscription of whoever made it. It's for Matt and Nathan only; other users would need an API account.

| Job | When | Input | Output |
| --- | --- | --- | --- |
| Read a page | At upload, for picture pages (Haiku); near the frontier, hard pages again (Sonnet) | The page as an image (about 1,200 px) and its text | The text in its pictures, its diagrams described, its kinds |
| Map topics | After an upload | The new file's text and readings (or the whole class's), the existing map | The updated topic map, with lineage |
| Write a practice set | As the frontier approaches a topic, and to refill | The topic's summary, source text and readings, its existing questions | Questions at each level, checked blind |
| Mark short answers | At the end of a quiz or exam | The questions, their points, the answers, the source text | A mark and a line of feedback each, all or nothing |
| Ask Claude | When the student opens the chat | One question and its answers, the source text, the chat so far | A reply |

**How a request travels:** the app sends it to `/ai/` on the same site; a Cloudflare Access application (Google
sign-in, Matt and Nathan only) guards that path; the tunnel takes it to the helper, which knows who's asking from Access
and picks **their** Claude Code token, builds a **fixed prompt** for the job, runs `claude -p`, checks the answer's
shape, retries once if not, and returns it (or, for background work, queues it and seals the result to the account).

**Locked down** (Claude Code can run commands, and uploads are untrusted input): all of Claude Code's tools are off; the
helper's container has no access to the server's pools or other apps, a read-only filesystem, an unprivileged user and
a memory limit; nothing is kept (no content logged, no session history); limits per person (requests and pages a day,
request size, a time limit); the sign-in tokens are created and installed by Matt and Nathan, never by a Claude.

**In the app**, every AI job goes through one `AiBackend` interface; tests use a fake, so CI never spends usage or sends
data. Each AI reply carries its token counts, and the device keeps a **usage record** per job for the developer panel.
How they're counted (#208): every Claude Code run, an unusable answer asked for again included (it cost tokens), totalled
per job kind and model, so a page Haiku read and Sonnet read again is two entries; they come back as `usage` beside the
answer (a failure's too) and inside each sealed background result, and the device stores one record per entry.

**Models by difficulty** (#151, Nathan): Haiku 5.5 first, Sonnet 5.5 for the hard part (hard pages, level 3, short
answers, failed blind checks, marking and Ask Claude). The helper chooses the model, never the student. Measured costs
are in "Reference: models and costs" below.

## Data and privacy

Everything stays on the device, encrypted with a key only the student can unlock (`docs/SECURITY.md`); only the kinds of
records change in this rebuild.

- **Storage:** IndexedDB, each record's private part encrypted (AES-GCM) under the data key, unlocked by a passphrase,
  passkey, recovery key or (opt-in) Google unlock. Uploaded PDFs are stored encrypted as their own records.
- **What stays readable on disk** (for the indexes): ids, which class a record belongs to, and times. `docs/SECURITY.md`
  gets the new stores' table with the contracts (task 2), before they're built.
- **Sync** (opt-in, #93-#108): the server holds ciphertext it can't open; files go up once and come down on demand.
- **What leaves the device:** only AI job inputs (page text and pictures, the topic map, questions and answers,
  the chat), through the helper to Anthropic, never stored on the way. Background results come back sealed to the
  account's results key (#161). Bug reports (#141) are the one other path, opt-in and visible.

## Developer panel

The point of the box is that students can't see inside it. Matt and Nathan need to, so this cycle ships a hidden
**Developer** section in Settings, shown only when a dev flag is on (a local setting, or limited to their accounts).
Nothing in it loads from outside the app.

- **Toggles:** topic map mode (full re-map or incremental), and re-run topic mapping for one class, to compare the modes
  on the same material.
- **Usage:** totals per class and per mode from the device's usage records (kind, model, mode, tokens in and out,
  duration), so it's clear whether full re-map is worth the cost. The helper's own log still holds counts only, never
  content or class names.
- **Debug view:** per class, the topic map in course order with its lineage, the frontier and the lookahead, each topic's
  recall, level and next due, and question counts per level; per quiz or exam, the plan, the reason for each pick, and
  why it ended or grew.
- **Quality check:** flag a bad question (a wrong key, a duplicate, off-topic) from the debug view.
- **As built (#211):** `#/developer` turns the panel on for the device (a local flag, `honed.dev.panel`); only then does
  Settings link to it. It holds the map mode, the usage totals (everything, mapping by mode, by job, model and class)
  and the classes. `#/developer/<id>` is a class's debug view: the map's version and mode, the frontier (why, average
  recall, introducing, lookahead), each topic in course order with its lineage, stage, level, recall, next due and
  askable questions per level, the retired topics, every question with Flag buttons (and Unflag), and each quiz or
  exam. A plan isn't stored, so opening an attempt makes it again from its seed with the questions and attempts there
  were when it started (and, for a quiz, each answer's adjustment) against the current map; if that differs from what
  was asked (the map changed, a question was flagged), it says by how many questions. **Map again** maps every file in
  the chosen mode, then writes the sets the class needs, now, even with an account.

## Architecture

The app does the work on the device; Nathan's server serves the app, relays sync it can't read, and passes AI jobs on.

```mermaid
flowchart LR
    subgraph device["The student's device: the installed app"]
        screens["Classes, upload, quiz, exam, chat"]
        box["The box's device half<br/>learner model, assembly"]
        storage["Encrypted storage<br/>IndexedDB"]
    end
    cf["Cloudflare<br/>tunnel + Access"]
    subgraph server["Nathan's home server"]
        site["site-honed<br/>the app's files and headers"]
        sync["honed-sync<br/>accounts, sealed changes, files"]
        helper["honed-ai<br/>Claude Code, tools off,<br/>queue, sealed results"]
    end
    anthropic["Anthropic<br/>Haiku, Sonnet"]
    site -->|"app files"| device
    device <-->|"ciphertext"| cf
    device <-->|"AI job inputs"| cf
    cf <--> sync
    cf <--> helper
    helper <--> anthropic
```

TypeScript, React 19, Vite 8 (PWA), Vitest and Playwright; the three server apps use Node's own modules only. Each
merge to `main` publishes three images; Matt or Nathan presses Update on the home server (or auto-update deploys
them; it's off for all three during the rebuild, #214).

## What happens to what's already built

| Built | What happens |
| --- | --- |
| Crypto core, keyring, lock and unlock, passkeys, recovery key (#15-#17) | **Keep** |
| Backup and restore (#18) | **Keep**, with a new format version; restore refuses the old one with a plain message |
| Accounts, sync, remember this device, Google unlock (#93-#110, #197) | **Keep**; the server's data (keyrings included) is wiped at deploy |
| The encrypted store's machinery (`src/db/store.ts`, `schema.ts`, `sync.ts`) | **Keep the machinery, new records**: a new database (name or version) with the new stores, no migration |
| Picture reading: sorting and fingerprints (`src/reading/scan.ts`, `sort.ts`), the helper's queue, rounds and sealing, results keys (#151-#175) | **Keep**, fed by uploads and the frontier instead of covered sections |
| Question levels, short answers, `grade-many`, weighted scores, the blind check (#117-#124, #172) | **Keep**, per topic |
| AI helper, `AiBackend`, the fake, `MathText` (#27, #34, #53) | **Keep**; jobs change as in "AI" (new: map topics, practice sets, Ask Claude) |
| Look: colours, themes, Lexend, nav bar, animations, bug button (#68, #141-#153) | **Keep** |
| The planner, Tasks, Play, daily minutes, study sessions (`src/plan/`, #47, #77) | **Remove** |
| Sections, lectures, slide ranges, "What was covered?", the after-class popup (#26, #129) | **Remove** |
| The slide viewer screens, highlights and notes, Explain and Ask (`SlideViewer`, `AnnotatedViewer`, #25, #56, #175) | **Remove**; PDF.js (legacy build) stays for reading uploads (`src/viewer/pdf.ts`) |
| Exam dates, pulling forward, exam practice, the Exam style part and guide (#86, #87, #117-#122) | **Remove**; exams return as Give exam |
| The quiz-waiting message, bank jobs, `src/quiz/` bank and pick | **Replace** with `src/box/` and the new screens |
| Getting started and the tour (#136) | **Rewrite** for the new flow |
| Compare models (#51, #79) | **Remove** with the old screens; the developer panel covers testing |

Removing comes after the new contracts merge (task 3). **Auto-update is off** for the three Honed apps and nobody
presses **Update** until task 13 (#214), so the live site keeps the old build until the new one has had its real-phone
week. At task 13, Nathan's Claude clears both accounts' data on the sync server (with Nathan's OK), then all three apps
are updated together.

## Build order

13 tasks, each its own `agent-task` issue. After tasks 1 and 2 the work splits into an **AI track** (4, 5, 8, 9) and a
**device track** (6, 7, 11), one per Claude.

| # | Task | Track | After | Done when |
| --- | --- | --- | --- | --- |
| 1 | This design PR: DESIGN.md, SECURITY.md's AI paths, CLAUDE.md; close #189 and #190 | Both | none | Merged, with Matt and Nathan's answers recorded below |
| 2 | Contracts: the new, changed and removed types in `src/types/`, and SECURITY.md's table for the new stores | Either | 1 | Merged and announced in the task issues |
| 3 | Fresh-start store and removals: the new database; delete the viewer screens, Tasks, Play, the planner, the after-class popup and the old exam features; restore refuses old backups | Either | 2 | Builds and loads empty; old data cleared; an old backup refused with a message; no dead routes |
| 4 | Topic mapping: Haiku reads at upload, both modes, stable ids, merge and split lineage | AI | 2 | The fake and the real helper both return a sealed topic map; the mode toggle works; tests cover id stability and lineage |
| 5 | Practice sets: written as the frontier approaches (Sonnet re-reads of hard pages), refills with variants, the coverage rule, the offline queue | AI | 4 | Topics in the lookahead have questions at every level; refill runs after a quiz, waits offline, never drops coverage |
| 6 | Learner model (`ts-fsrs` per topic) and the frontier in `src/box/` | Device | 2 | Pure tests cover the grade mapping, probe, fast-track, frontier pace, lineage and rebuilding from attempts |
| 7 | Quiz assembly and length | Device | 6 | Deterministic with a seed; ends or grows within bounds; a reason per pick |
| 8 | Ask Claude about this question: the helper job and the chat | AI | 5 | Multi-turn through `AiBackend`; limits apply; the fake covers CI |
| 9 | Usage counts: the helper returns tokens with each reply; usage records on the device | AI | 4 | Every AI job leaves a record; the helper's log still holds counts only |
| 10 | New screens: home class list, upload, quiz, the rewritten tour and Getting started | Either | 3, 7 | A student can add a class, upload and take an instant quiz on all three browser projects |
| 11 | Give exam: the exam profile, the topic picker, results | Device | 7, 10 | A student picks topics and takes an exam weighted to their weakest; every chosen topic asked; one FSRS review each |
| 12 | Developer panel: toggles, usage totals, debug view, flagging questions | Either | 4, 7, 9 | Token totals per mode visible; a quiz or exam plan can be inspected |
| 13 | Real phones (an iPhone and an Android phone), then deploy | Matt and Nathan | 10-12 | Both have used it for a week on real course material |

Build tasks 4 and 5 against the fake first (most of the usage goes there), then run them for real on one small class
before a whole term.

## Reference: models and costs

Measured for the prototype on Nov 26 (#151, #155). The per-page numbers still hold for reading pictures and writing
questions; the monthly totals assumed the prototype's flow (questions per section), so read them as a scale, not a
forecast. The usage records (task 9) replace them with real numbers.

**Cost per student per month** (estimates, about ±50%; Nov 26 API prices per million tokens in/out: Haiku 5.5 $0.10/$0.50,
Sonnet 5.5 $2/$10, Opus 5.5 $4/$20).

*Assumed student:* 4 classes × 2.5 lectures a week × 30 slides ≈ 1,300 slide pages a month, plus ~400 pages of readings,
outlines and past exams; ~1,000 of the 1,700 pages have pictures. ~260 question-writing requests (5 slides, ~25 questions
each), ~100 Explain/Ask. *Measured on the two files:* a page image costs ~1,200-1,400 tokens at a readable size (images
cost by size, not content), a page's text 270-820 (the textbook) or ~300 (the handout). A picture page's reading costs
about 1.7¢ on Opus, 0.9¢ on Sonnet, 0.04¢ on Haiku.

| Setup | Reading pictures | Writing questions | Marking, Explain, Ask | **A month** |
| --- | --- | --- | --- | --- |
| Opus 5.5 everywhere (the helper's default today) | ~$17 | ~$30 | ~$2.50 | **~$50** |
| Sonnet 5.5 everywhere | ~$8.60 | ~$15 | ~$1.50 | **~$25** |
| **This design** (Haiku first; Sonnet for ~25% of reading, hard pages, level 3 and failed checks) | ~$2.60 (~$1.30 batched) | ~$7.50 (~$4 batched) | ~$1.50 | **~$7-12** |
| Haiku everywhere (for comparison) | ~$0.45 | ~$0.75 | ~$0.15 | **~$1.50** |

A heavy STEM student who adds every textbook chapter is about twice these. **Reading pictures is the small part:** in this
design it adds roughly 10-25% to the bill; which model writes the questions is the big lever (40× between Haiku and Opus).
The ~40% of questions written by Sonnet and the 1-in-4 pages read by Sonnet are guesses: log token counts from the start
and replace them with real numbers. **The model test (below) measured reading at about 3× this table's figure.**

**Model test results** (#155, Nov 26). `tools/read-pages/` draws chosen PDF pages (PDF.js in Chromium, 1,200 px on the long
edge), sends each to each model with the reading prompt (`tools/read-pages/reading.mjs`) through `claude -p` locked down as
the helper runs it, and saves the answers side by side with their token counts and the API price Claude Code reports.
The files and answers stay outside the repo (other people's material). Run on 4 pages of the fallacies handout (2 with
boxes of text as pictures, 2 with no text at all) and 8 pages of the chemistry textbook (51-58).

- **`claude -p` takes a page image with every tool off** (stream-json input). The helper can read pictures on our
  subscriptions; no need to move to the API first.
- **Pictures of text: Haiku is enough.** All three models wrote out the handout's boxes word for word.
- **Chemistry: Sonnet is needed, Opus isn't.** Haiku got the curved-arrow mechanisms right but called dimethyl
  sulfoxide's CH3 groups CH2 (once, hedged) and described a table only in general. Sonnet and Opus were both exact, every
  table entry included; Sonnet costs about 60% of Opus.
- **Route by kind of content, not by the model saying it's unsure.** Asked to flag "content where a misreading is likely",
  every model flagged nearly every chemistry page, so the flag meant "chemistry", not "I misread". The prompt now lists
  the page's `kinds`, keeps `unsure` for a part that truly couldn't be read, and `needsStrongerModel` sends hard kinds on.
  With that: handout 0 of 4 pages to Sonnet, textbook 8 of 8.
- **Two prompt fixes the test found:** a box that only holds text isn't a figure (Opus listed each box twice), and
  "describe, don't solve" (Opus named which fallacy each exercise shows, which would give quiz answers away).

| Per page (measured) | Tokens in | Tokens out (Haiku's include its thinking) | Price (Claude Code's report) |
| --- | --- | --- | --- |
| Handout, Haiku | ~2,950 | ~920 | $0.001 |
| Handout, Sonnet | ~2,950 | ~390 | $0.013 |
| Textbook, Haiku | ~3,800 | ~2,350 | $0.0018 |
| Textbook, Sonnet | ~3,800 | ~1,400 | $0.026 |
| Textbook, Opus | ~3,600 | ~820 | $0.040 |

A page image at 1,200 px costs about **1,950 tokens** (the formula estimate was ~1,300); the prompt about 750, and the page's
own text the rest. Prices include Claude Code writing each request to a one-hour cache (each run is fresh), so the API
with batches will be cheaper. **Reading, a month, for the example student:** if 3 in 10 picture pages are hard, about $9
($4.50 batched); a student whose courses are mostly chemistry-like, about $20-28 ($10-14 batched). Hard pages are read by
Haiku first and then Sonnet: a quick Haiku "kinds only" pass would save about 0.15¢ per hard page, too little for now.

**Graphs** (6 pages of an open statistics textbook, Nov 26: three tables drawn with lines, three pages of bar charts and
histograms). A simple bar chart was read exactly by all three models, Haiku included. Comparing two histograms' shapes,
Haiku got the point (heavy against light tails) but was loose on detail ("slightly lower" for bars at about 60% of the
peak); Sonnet gave every bar's height, matching the page; Opus was close. So graphs stay a hard kind: quiz questions ask
about values. Per page: Haiku ~0.1¢, Sonnet ~1.5¢, Opus ~3¢.
**These graphs aren't pictures:** they're drawn with lines (vector paths), with no image in the PDF at all, and so are
the tables. So sorting pages on the device (build step 2) must look at what's drawn, not only at images: count drawing
and measure the area it covers outside the text. Tables drawn with lines whose words are real text need nothing read
(Sonnet answered "nothing to add" for one); if the sorting sends them anyway, Haiku handles them for 0.1¢.

## Open questions

Matt and Nathan answer these on the design PR (#200) or later; each has a default the build assumes until then. Tick
one once they agree, and write the answer under it.

- [ ] **The frontier.** Accept section 4 of The black box? Default: yes.
- [ ] **Where the class is.** One optional hint, such as "we're up to Week 6", so the frontier doesn't run ahead of
  lectures? It adds a control to the box. Default: no this cycle; watch whether probes are enough.
- [ ] **Class setup fields.** Name only, or also term dates (which would let the box pace the frontier across the
  term)? Default: name only.
- [ ] **Quiz length bounds.** The minimum and maximum, and whether the box can extend a quiz or only end it early.
  Default: 5 to 25 questions; it can do both.
- [ ] **Exam length bounds.** For Give exam, and whether the student can pick a length. Default: 15 to 40, chosen by the box.
- [ ] **New topics per day.** The frontier's daily cap. Default: a tuning number, tuned by hand during the real-phone week.
- [ ] **Lookahead.** How many not-started topics ahead of the frontier get their practice sets written. Default: the next 3.
- [ ] **Refill threshold.** Unseen questions per topic and level before a refill. Default: below 3.
- [ ] **Saving chats.** Keep Ask Claude transcripts, encrypted, to reopen later? Default: drop them when the quiz closes.
- [ ] **File types.** PDF only this cycle, or others too? New types go on "File types to support" first. Default: PDF only.
- [ ] **Usage budget.** A per-person daily cap for topic mapping and practice sets, on our own subscriptions. Default:
  the helper's current limits; read the usage log after a week.
- [ ] **Tuning, carried over:** the level shares per stage, questions per topic and level, the FSRS grade mapping, the
  recall threshold. Default: the numbers in `src/box/rules.ts`, tuned during the real-phone week.
- [x] **Anthropic's terms:** running Claude Code headless on the server for our own studying, each on our own
  subscription.
    - Nathan checked (Nov 18): allowed for each person's own use, with the official Claude Code CLI, as long as nobody
      else can run Claude on that login (Access and the helper make sure of that).
- [x] **Who sets up the helper's tokens:** each of us runs `claude setup-token` and puts the token on the server.
    - Done that way (Nov 18): the tokens live in a file on the server that Nathan made, outside every Claude's folders.

## File types to support

**This cycle uploads are PDF only** (open question: file types). The "Today" column below describes the prototype:
the plain text and Markdown rows were class materials, which the rebuild folds into ordinary uploads.

Today Honed reads PDFs (slides and class materials) and plain text files (class materials). Many more should work
eventually (Nathan, Nov 22). **Whenever a new file type comes up, add it here** with where it came up; solutions are
worked through later, one type at a time.

**Starting list (Nathan and Matt, Nov 26, #145).** Neither complete nor all required, just where to start. It sorts
files into two groups:

- **Main information:** what you study from, such as class notes, slides, practice midterms and practice tests.
- **Supplemental information:** what backs it up, such as screenshots and example code.

Where supplemental files live in the app (an ordinary upload to the class, or attached to a topic?) and whether
the AI reads them is not decided yet.

| Type | Group | Where it came up | Today | Notes and open questions |
| --- | --- | --- | --- | --- |
| PDF, `.pdf` | Main | Slides (milestone 4), class materials (#122) | **Works** for slides and class materials | |
| Plain text, `.txt` | Main | Class materials (#122) | **Works** for class materials, not slides | |
| Markdown, `.md` | Main | Class materials (#122); the Nov 26 list | Class materials take it, read as plain text | Show it formatted (headings, lists) or keep it plain? |
| Word, `.docx` | Main | Course outlines and syllabi as class materials (#117); the Nov 26 list | No | Only the text is needed for the style guide; class notes might need a readable page view |
| PowerPoint, `.pptx` | Main | Slides (Nov 18), since exporting some decks to PDF mangles them; the Nov 26 list | No | Needs a faithful view if slides are ever shown again (the prototype's DESIGN, in git history, weighed options under "The slide viewer"); for reading, its text and pictures are enough. **Reading it (Dec 13, Matt: listed, not built until the prototype works):** the AI can't take a `.pptx` (and the helper's tools are off), so sending the file means converting it on the server (e.g. LibreOffice in the helper: a bigger image, the raw file leaving the device). Cheaper: a `.pptx` is a zip of XML, so slide text comes out on the device with no AI, and each slide's embedded pictures go to Haiku like picture pages; a slide's layout (arrows between boxes) is lost, since the device can't draw the slide. Having the AI read every page instead (all file types) was weighed: ~70% more reading tokens, about the same money on Haiku, a slower first quiz, and every page leaving the device (a SECURITY.md change); sending files with every job would multiply question-writing input 4-5x. Kept on the device for now (#235). **Animations?** (builds that reveal a slide step by step): show them, or only the finished slide? |
| Google Slides | Main | The Nov 26 list | No | Not a file: a link to a Google file. Ask for a download (`.pptx` or `.pdf`), or read it through Google's API with the student's sign-in (sends nothing new to our server, but needs a Google permission beyond sign-in)? **Animations?** as for `.pptx` |
| Google Docs | Main | The Nov 26 list | No | Not a file, as Google Slides: a download (`.docx`, `.pdf`, `.txt`) or Google's API |
| JPEG, `.jpg` / `.jpeg` | Supplemental | Screenshots (the Nov 26 list) | No | Phone photos of a whiteboard too? The AI can read images, but each one sent costs more than text |
| PNG, `.png` | Supplemental | Screenshots (the Nov 26 list) | No | As `.jpg` |
| SVG, `.svg` | Supplemental | The Nov 26 list | No | An SVG can carry scripts: only ever show it as a picture (`<img>`), never put it into the page |
| Code: `.java`, `.py`, `.js`, ... | Supplemental | Example code (the Nov 26 list) | No | Text, so reading is easy; open: highlighting, which languages, line numbers in questions ("what does line 12 print?") |

## Future ideas

- **Progress for the student:** what they know, what's coming, streaks (after the first cycle, once the flow is felt).
- **Exams with dates:** a run-up before an exam (the "upcoming tests" input is the hook), and practice exams in the style
  of the past exams uploaded.
- **Real notifications** (push), and a reminder after a class.
- **Faithful PowerPoint and other file types** (File types to support).
- **Leaderboards** (needs accounts and a server).
- **Flashcards** as a side feature.
