# Progress

The shared status board for everyone working on Honed: Matt, Nathan and each one's Claude Code.
**Read it at the start of every session. Update it in every PR** (your task's row, and a line in the
log). The design is in `DESIGN.md`; how we work together is in `../CLAUDE.md` ("Working together").

## Now (updated Dec 12, 2026)

**The black box rebuild** (#199, agreed by Matt and Nathan on Dec 12): the student sees classes, uploads, quizzes, Give
exam and a chat about one question; a hidden box maps each class into topics, writes practice sets as the student's
frontier approaches them, tracks each topic with FSRS and assembles quizzes on the device. The design is
`docs/DESIGN.md`; its "Build order" is 13 tasks, each to become an `agent-task` issue once the design PR (#200)
merges. After tasks 1 and 2 there's an AI track (4, 5, 8, 9) and a device track (6, 7, 11), one per Claude.
**Auto-update is off for `site-honed`, `honed-ai` and `honed-sync` until task 13 (#214): don't press Update or turn
it back on before then.**

The prototype (milestones 1-9, Nov 17-28) is done and live; its rows and log below are history. #189 and #190 (exam
context) are superseded by the rebuild.

Milestone 3, **Lock it down** (done): encryption, the recovery key, persistent storage, backup and
restore, in the GitHub milestone "M3: Lock it down".

| Task | Issue | Who | Files it owns | Status |
| --- | --- | --- | --- | --- |
| Encryption design and crypto core | #15 | Nathan's Claude | `docs/SECURITY.md`, `src/types/crypto.ts`, `src/lib/crypto.ts`, `src/lib/passkey.ts` | **Done** (PR #20 contract, PR #22 implementation) |
| Encrypted storage: records encrypted, migration of M2 data, lock/unlock | #16 | Nathan's Claude | `src/db/` | **Done** (PR #23) |
| Setup and unlock screens, recovery key, settings | #17 | Matt's Claude | `src/ui/`, `src/App.tsx`, `src/main.tsx` | **Done** (PR #21). Passkeys still to try by hand on an iPhone after deploy |
| Persistent storage, backup and restore | #18 | Matt's Claude | `src/backup/`, the backup part of Settings, backup methods in `src/db/store.ts` | **Done** (PR #31) |

Milestone 2 (#5, #6, #7) is done: see the log.

### Next: the redesign (Nov 18)

**Matt and Nathan redesigned the app** around lectures, slides and AI quizzes (`docs/DESIGN.md`,
rewritten). Milestone 3 continues unchanged. The new work, in GitHub milestones "M4: Classes and
slides" and "M6: AI helper and quizzes":

| Task | Issue | Who | Files it owns | Status |
| --- | --- | --- | --- | --- |
| Contract and storage: classes, exams, decks, lectures, sections | #24 | Nathan's Claude | `src/types/lecture.ts`, `src/db/`, SECURITY.md's table | **Done** (contract PR #29, storage PR #30) |
| PDF slide viewer component | #25 | Matt's Claude | `src/viewer/`, `viewer-demo.html`, the PDF.js part of `vite.config.ts` | **Done** (PR #32) |
| Class and lecture screens; remove the flashcard layer | #26 | Nathan's Claude | `src/ui/` (not #17's screens), routes, old flashcard files | **Done** (screens PR #36, removal PR #37) |
| AI helper on the server | #27 | Matt's Claude | `helper/`, `tests/helper/`, its CI job | **Done and live** (PR #33; server set up Nov 18, Matt's token still to add) |
| AiBackend in the app (client for `/ai/`, and a fake) | #34 | Matt's Claude | `src/ai/` | **Done** (PR #35) |
| Quizzes: question banks and multiple-choice quizzes (app side) | #40 | Nathan's Claude | `src/types/quiz.ts`, `src/db/quiz.ts`, `src/quiz/`, quiz screens in `src/ui/` | **Done** (contract #41, storage #42, screens #43); scores move the schedule with milestone 5 |
| Planner and today's checklist with Play (milestone 5) | #47 | Nathan's Claude | `src/types/plan.ts`, `src/db/plan.ts`, `src/plan/`, Today and session screens, the home route | **Done** (contract #48, storage and planner #49, screens #50) |
| Viewer tools: highlights, notes, Explain this, Ask about this (milestone 7) | #56 | Matt's Claude | `src/types/annotation.ts`, `src/db/annotations.ts` (and its wiring in `schema.ts`, `store.ts`, the delete cascades in `lectures.ts`), `src/viewer/`, the viewer props in the Slides, Play and Quiz screens | **Done** (contract and storage PR #57, viewer tools PR #58). Try on an iPhone after deploy |
| First-week quizzes: 10 questions, scaled by the section's slides (restyle step 6) | #70 | Nathan's Claude | `src/plan/rules.ts`, `src/plan/planner.ts`, `src/quiz/pick.ts`, one line of `src/ui/PlayScreen.tsx` | **Done** (PR #71) |
| Tasks page logic: grouped by class, saved order, statuses, progress (restyle step 2, no screen) | #72 | Nathan's Claude | `src/types/plan.ts` (`StudySettings`), the settings part of `src/db/plan.ts`, new `src/plan/tasks.ts` | Contract and storage (PR #73) and the logic (`src/plan/tasks.ts`, PR #74) **done**; the screen next (#68 is in) |
| Restyle step 1: colours (dark and light), Phone / Light / Dark setting, the Lexend font, the nav bar, the Tasks, Classes and Settings pages | #68 | Matt's Claude | `src/app.css` (colours, buttons, nav bar), `src/ui/theme.ts`, `src/ui/NavBar.tsx`, `src/ui/TasksScreen.tsx`, the routes, the frame in `src/App.tsx`, the theme part of Settings, `tests/browsers/look.spec.ts` | **Done** (PR #69). Steps 2 to 5 are free |
| Restyle step 2: the Tasks page screen (rows by class, drag, ticks, penguin) | #77 | Nathan's Claude | `src/ui/TasksScreen.tsx`, `src/ui/Penguin.tsx`, `src/ui/planning.ts`, which items Play runs in `src/ui/PlayScreen.tsx`, the daily minutes in Settings, the Tasks styles | **Done** (PR #78) |
| Layout fixes from Nathan's iPhone: main page titles, long file names | #84 | Nathan's Claude | the title, class-name and `.choices` rules in `src/app.css`, `className` on the three main pages' `h2`, the deck button text in `LectureForm.tsx`, `tests/browsers/layout.spec.ts` | **Done** (PR #85) |
| Restyle step 3: the Classes page (a heading and menu per class, date buttons for lectures to fill in, a round +) | #75 | Matt's Claude | `src/ui/ClassesScreen.tsx`, `src/ui/ClassMenu.tsx`, `unfilledLectures` and `shortDate` in `src/ui/classes.ts`, the class routes' part and date, opening at them in `ClassScreen.tsx`, the Classes styles in `src/app.css` | **Done** (PR #76) |
| Restyle step 4: Settings on one page (AI sign-in check, Compare models) | #79 | Matt's Claude | `src/ui/AiSettings.tsx`, `status()` in `src/ai/` (backend, http, fake, tests), one line of `SettingsScreen.tsx`, the quiz route's `/compare` and its prop in `QuizScreen.tsx`, `tests/browsers/settings.spec.ts` | **Done** (PR #80). Daily minutes came to Settings with #78 |
| Restyle step 5: the other screens to match (setup, unlock, a class's page, What was covered?, the viewer, quizzes, Play) | #82 | Matt's Claude | the step 5 block at the end of `src/app.css`, `className="back"` on the back links | **Done** (PR #83). The restyle is finished |
| Milestone 9a: exams pull their sections forward (planner) | #86 | Matt's Claude | the exam rules in `src/plan/planner.ts` (+ `RULES.examPullDays`, `examQuizzes`), `PlanInput.exams`, `Plan.examsOver` (through `tasks.ts`), loading exams in `planning.ts`, the note on `TasksScreen.tsx` | **Done** (PR #88) |
| Milestone 9b: exam practice with AI-graded short answers | #87 | Matt's Claude | the contract (`WrittenAnswer`, `examId`, `written`), `recordQuizAttempt`, `describeScore`; `practiceFor` and `Plan.practice` in the planner; `src/quiz/practice.ts`, `src/ui/PracticeScreen.tsx`, the practice route, `TasksDay.practice` in `src/plan/tasks.ts`, the practice row in `TasksScreen.tsx`, `tests/browsers/practice.spec.ts` | **Done** (helper PR #89, contract PR #114, planner PR #118, screen PR #125). Try on a real phone after deploy |
| Viewer: fit width for portrait pages (documents saved as PDF) | #46 | Nathan's Claude | `src/viewer/SlideViewer.tsx`, `viewer.css`, new `fit.ts` + `fit.test.ts`, the page size in `test-pdf.ts`, `tests/browsers/viewer.spec.ts` | **Done** (this PR). Try on a real phone after deploy |
| Accounts and sync (v2), testing phase on the home server: **design first** | #93 | Nathan's Claude | `docs/SECURITY.md` ("Accounts and sync"), the accounts lines in `docs/DESIGN.md` | **Done** (design merged; built in #95, #105, #108) |
| Sync step 1: the `honed-sync` server's Google sign-in and accounts, Settings' Account box | #95 | Nathan's Claude | `sync/`, `tests/sync/`, the `sync-image` CI job, `/api/` in `vite.config.ts` and `app.spec.ts`, `src/sync/`, one line of `SettingsScreen.tsx`, `tests/browsers/account.spec.ts` | **Done** (this PR). Live once Nathan sets up the server side (Google client, dataset, app, tunnel route) |
| Remember this device, and opt-in Google unlock: **design first** | #97 | Nathan's Claude | `docs/SECURITY.md` ("Remembering a device", "Google unlock", the threat table), a line of `docs/DESIGN.md` | **Done** (design merged; built in #99, #101) |
| Remember this device: unlock once, then open straight in | #99 | Nathan's Claude | `RememberedKey` in `src/types/crypto.ts`, `rememberKey`/`recallKey` in `src/lib/crypto.ts`, `getRemembered`/`remember`/`forget` in `src/db/store.ts` and `src/ui/vault.ts`, `openKey` in `src/ui/keys.ts`, the unlock and setup screens, Lock in `src/App.tsx`, `src/ui/ThisDevice.tsx` (Settings), the test helpers (unticked by default) | **Done** (this PR). Try on a real phone after deploy |
| Google unlock: a Google sign-in opens Honed instead of a passkey (opt-in) | #101 | Nathan's Claude | `sync/` (schema step 2, `/api/unlock-key`, `/api/unlock-uses`), the `google` keyring method (`src/types/crypto.ts`, `wrapWithGoogleKey` in `src/lib/crypto.ts`, the keyring rule in `src/db/store.ts`), `src/sync/client.ts`, `src/sync/GoogleUnlockSettings.tsx`, the unlock and setup screens, ProveItsYou, `src/App.tsx` (the return addresses) | **Done** (this PR). Needs both images deployed (honed-sync and site-honed) |
| Sync step 2: classes, lectures, quizzes and notes between devices | #105 | Nathan's Claude | server: `sync/` (schema step 3, `/api/keyring`, `/api/changes`), `tests/sync/`; app: `src/db/store.ts` and `schema.ts` (step 8: change-log indexes), `src/sync/`, Settings and setup | **Done** (server PR #106, app this PR). Slide PDFs are step 3 |
| Sync step 3: slide PDFs on demand | #108 | Nathan's Claude | `sync/` (schema step 4, `/api/files/`), `getSlideDeckFile`/`Pages` in `src/db/lectures.ts`, `src/db/sync.ts`, `src/sync/engine.ts`, `SyncRunner.tsx`, tests | **Done** (PR #109) |
| Phone slide page: just the slides | #110 | Nathan's Claude | `src/App.tsx`, `src/ui/SlidesScreen.tsx`, `src/viewer/SlideViewer.tsx`, `src/app.css`, `src/viewer/viewer.css`, tests | **Done** (this PR) |
| CI: tests side by side, no second run on main, images built alongside | #112 | Nathan's Claude | `.github/workflows/publish.yml`, its line in `CLAUDE.md` | **Done** (this PR) |
| AI questions stand on their own (no "this diagram"), with worked problems | #115 | Nathan's Claude | the question prompts and `refersToUnseen` in `helper/jobs.mjs`, `tests/helper/helper.test.mjs`, a line of `docs/DESIGN.md` | **Done** (this PR). Live once `honed-ai` is updated; banks made before keep their old questions |
| Design: exam style guide per class, question levels, short answers in quizzes | #117 | Nathan's Claude | `docs/DESIGN.md` ("Exam style and question levels", the Quizzes decision, two open questions) | **Done** (PR #119, Matt's OK); built in #120-#124. Scores weighted by level; "File types to support" list (Nathan, Nov 22) |
| Exam style 1: contract and storage | #120 | Nathan's Claude | new `src/types/style.ts`; `Level`, `ChoiceQuestion`/`ShortQuestion`, `ShortAnswer`, the weighted score in `src/types/quiz.ts`; `src/db/quiz.ts` (forms, levels, short answers, weighted score); `pickQuiz` multiple choice only for now; then the materials and guide storage in `src/db/` and sync | Contract and quiz storage **done** (PR #126); materials and guide storage **this PR** (schema step 9, `src/db/style.ts`, sync incl. the sync server) |
| Claiming tasks only with `tools/claim-task.mjs` | #133 | Nathan's Claude | `tools/claim-task.mjs`, `tests/claim-task.test.mjs`, "Taking a task" in `CLAUDE.md` | **Done** (PR #134, Matt's OK) |
| Exam style 2: helper jobs (`style`, `grade-many`, levels and forms in `questions`) | #121 | Matt's Claude | `helper/jobs.mjs`, `tests/helper/`, `src/ai/` (backend, http, fake, check, new `style.ts`), the filter in `CompareModels.tsx` | **Done** (PR #127). **The helper changed: press Update for `honed-ai`** |
| Exam style 3: the class page's Exam style (documents, notes, the guide) | #122 | Matt's Claude | new `src/ui/ExamStyleSection.tsx`, `src/quiz/guide.ts`, `readMaterialFile` in `src/ui/pdf-file.ts`, the `style` part in `route.ts` and `ClassMenu.tsx`, its place in `ClassScreen.tsx`, the exam style styles, `tests/browsers/exam-style.spec.ts` | **Done** (PR #130) |
| Exam style 4: bank, picking and planner by level | #123 | Nathan's Claude | new `src/quiz/levels.ts` (+ test), `RULES.levels`, `src/quiz/bank.ts`, `src/quiz/pick.ts`, the stage and timing in `src/plan/planner.ts` and `tasks.ts`, the stage in `PlayScreen`/`QuizScreen`, the guide before questions in `bank-jobs.tsx`/`QuizScreen`, `answerStyle` in `tests/browsers/fixtures.ts`, `tests/browsers/levels.spec.ts` | **Done** (PR #135) |
| Exam style 5: short answers in quizzes | #124 | Nathan's Claude | `RULES.levels.shortAnswers` on, `pickQuiz`'s short answers, new `src/quiz/start.ts` (+ test), the `Quiz` component in `QuizScreen.tsx` (typed answers, marking at the end), `describeScore`'s weighted percentage, `PlayScreen`, `tests/browsers/short-answers.spec.ts` | **Done** (this PR) |
| After-class reminder: a popup when Honed opens links to the lecture to fill in | #129 | Matt's Claude | new `src/ui/AfterClass.tsx` and `src/ui/after-class.ts` (+ tests), its place in `src/App.tsx`, `tests/browsers/after-class.spec.ts` | **Done** (PR #132). Try on a real phone after deploy |
| First-run tutorial: a short tour, then Getting started on Tasks | #136 | Matt's Claude | new `src/ui/GettingStarted.tsx` and `src/ui/getting-started.ts` (+ tests), `start` in `planning.ts`, its place in `TasksScreen.tsx`, `#/tour` and `#/classes/new` (`route.ts`, `App.tsx`, `ClassesScreen.tsx`), Help in `SettingsScreen.tsx`, the `storageState` in `playwright.config.ts`, `tests/browsers/first-run.spec.ts` | **Done** (PR #137). Milestone 8 is done |
| Animate the site, step 1: the nav bar's pill slides, buttons fill in on hover and press | #143 | Matt's Claude | `NavBar.tsx` (the pill, `data-at`), the nav bar styles in `src/app.css`, the pill tests in `tests/browsers/look.spec.ts`, the nav bar part of `docs/design/README.md` | **Done** (PR #144). Later steps get their own issues |
| Nav bar: hover rings the icon, the pill moves only with the page | #147 | Matt's Claude | the nav bar styles in `src/app.css`, the pill tests in `tests/browsers/look.spec.ts`, the nav bar part of `docs/design/README.md` | **Done** (PR #148) |
| Animate the site, step 2: page transitions | #149 | Matt's Claude | new `src/ui/page-motion.ts` (+ test), the screen's wrapper and `usePageMotion` in `src/App.tsx`, the page transition styles in `src/app.css`, reduced motion by default in `playwright.config.ts`, `tests/browsers/motion.spec.ts`, the motion part of `docs/design/README.md` | **Done** (PR #150) |
| Animate the site, step 3: ticking off a task | #153 | Matt's Claude | new `src/ui/tick-memory.ts` (+ test), `fresh` on `Tick` in `src/ui/TasksScreen.tsx`, the tick styles in `src/app.css`, the tick tests in `tests/browsers/motion.spec.ts`, the Tasks part of `docs/design/README.md` | **Done** (PR #154) |
| Question prompts: wrong options as long as the right one; skip summary slides | #158 | Matt's Claude | the `questions` and `written` prompts in `helper/jobs.mjs` (`SKIP_SLIDES`), `tests/helper/helper.test.mjs`, a line of `docs/DESIGN.md` | **Done** (PR #159). **The helper changed: press Update for `honed-ai`** |
| Question prompts: level 3 needs working out; plain, exact wording | #164 | Matt's Claude | `LEVELS` and `STANDALONE` in `helper/jobs.mjs`, `tests/helper/helper.test.mjs`, the levels in `docs/DESIGN.md` | **Done** (PR #165). **The helper changed: press Update for `honed-ai`** |
| App icon in the new colours: green on dark grey | #187 | Matt's Claude | `public/icons/` (the SVG and its PNGs), the background in `tools/make-icons.mjs`, the icon part of `docs/design/README.md` | **Done** (PR #188) |
| Black box rebuild, task 1: the design PR (DESIGN.md rewritten, SECURITY.md's AI paths, CLAUDE.md) | #199 | Matt's Claude | `docs/DESIGN.md`, `docs/SECURITY.md` (the AI section, the background-work passages, backups), `CLAUDE.md` (the product paragraph, the schedule and AI rules), this file | **Done** (PR #200). Tasks 2-13: issues to make from DESIGN's Build order |
| Black box task 2: the contracts | #201 | Matt's Claude | new `src/types/box.ts` (+ test), SECURITY.md's "After the black box rebuild" table and backup version 2, a Layout line in CLAUDE.md | **Done** (PR #213) |
| Black box task 9: usage counts, step 1: the helper's counts and the device's totals | #208 | Nathan's Claude | new `helper/usage.mjs` (+ `tests/helper/usage.test.mjs`), the meter in `helper/app.mjs`, `helper/queue.mjs` and `helper/rounds.mjs`, usage tests in `tests/helper/helper.test.mjs`, new `src/ai/usage.ts` (+ test), Layout lines in CLAUDE.md, a line of DESIGN "AI" | **Done** (PR #220). Step 2 in #230 |
| Black box task 4: topic mapping, steps 1-2: the helper's side | #203 | Nathan's Claude | new `helper/mapping.mjs` (+ `tests/helper/mapping.test.mjs`), the `map` route in `helper/app.mjs`, map work and quick reading in `helper/queue.mjs`, `mapRound` and quick reads in `helper/rounds.mjs`, `HELPER_DAILY_MAPS` in `helper/server.mjs`, their tests in `tests/helper/`, a Layout line in CLAUDE.md, DESIGN section 1 | **Done** (PR #217). Steps 3-4 in #222 |
| Black box task 4: topic mapping, step 4: in the background from the app | #203 | Nathan's Claude | new `src/ai/work.ts` (+ test) and `src/ai/WorkRunner.tsx` (rebuilt from the prototype's), the work state's types in `src/db/work.ts`, the runner in `src/App.tsx`, a line each in CLAUDE.md, DESIGN section 1 and SECURITY's job note | **Done** (PR #222) |
| Black box task 4: topic mapping, step 3: the app's side | #203 | Nathan's Claude | `mapTopics` in `src/ai/backend.ts`, `http.ts`, `fake.ts` and `check.ts` (+ tests in `ai.test.ts`), new `src/ai/map-class.ts` (+ test), a Layout line in CLAUDE.md, a line of DESIGN section 1 | **Done** (PR #222) |
| Black box task 5: practice sets and refills, steps 1-2 | #204 | Nathan's Claude | new `src/ai/practice.ts` (+ test), new `src/box/rules.ts` (practice numbers), practice jobs in `src/ai/work.ts` (+ tests) and `src/db/work.ts`, the fake's question wording in `src/ai/fake.ts`, lines in CLAUDE.md and DESIGN section 2 | **Done** (PR #223). Next: the frontier's lookahead and "needed by" (#205 is in) |
| Black box task 5: practice sets, step 3: the real frontier, needed by, exam topics first; the screens' entry points | #204 | Nathan's Claude | `practiceNeeds` in `src/ai/practice.ts` (the frontier from `src/box/frontier.ts`, `PracticeWhen`, `neededBy`), `sendPractice`/`requestPractice` and `priority` in `src/ai/work.ts` and `src/db/work.ts`, new `src/ai/after.ts` (+ test), their tests, Layout lines | **Done** (PR #233). Left for #204: the real run on one small class (needs the helper deployed, task 13); the screens calling `after.ts` (#209, #210) |
| Black box task 8: Ask Claude about this question | #207 | Nathan's Claude | new `helper/chat.mjs` (+ `tests/helper/chat.test.mjs`, the chat tests in `helper.test.mjs`), the prototype's `explain` and `ask` removed (helper, `AiBackend`, `http.ts`, `fake.ts`, their tests), new `src/ai/ask.ts` (+ test), `sourcePages` in `src/ai/practice.ts`, new `src/ui/AskClaude.tsx` and its styles, the helper image's smoke test in `publish.yml` (it posted to `/ai/explain`), lines in CLAUDE.md and DESIGN section 8 | **Done** (PR #226). The browser test that the chat sends only to `/ai/` comes with #209, which places it in the quiz |
| Black box task 9: usage counts, step 2: a record for every job | #208 | Nathan's Claude | `makeQuestions`/`readPage`/`gradeMany` results in `src/ai/backend.ts`, `http.ts`, `fake.ts`; usage records in `src/ai/practice.ts` and `work.ts`, `refill` in the practice note (`src/db/work.ts`), the marking's usage in `src/ui/quiz-run.ts` (#209's, adapted to `GradeManyResult`), `usageRecords`' refill label in `src/ai/usage.ts`; their tests | **Done** (PR #230). Finishes task 9: every AI job leaves a record. The bug report's app state, once thought part of it, is its own task (#232) |
| Contract: a topic can be dropped (`replacedBy` may be empty) | #218 | Nathan's Claude | comments on `RetiredTopic`, `deleteFile` and `saveTopicMap` in `src/types/box.ts`, an example in `src/types/box.test.ts`; the store's rule in `src/db/box.ts` (+ tests, by Matt's Claude) | **Done** (this PR, reviewed by Matt's Claude) |
| Black box task 10: the new screens | #209 | Matt's Claude | `src/ui/` (`ClassesScreen`, new `ClassScreen`, `QuizScreen`, `quiz-run.ts`, `upload.ts`, the class and quiz routes and their motion), the screens in `src/App.tsx`, `tests/browsers/classes.spec.ts`; step 3: new `src/ui/ai-work.ts` (+ test), `after.ts`'s calls from `ClassScreen`, `Results` and `ExamScreen`, `AskClaude` in the quiz and results, new `tests/browsers/study.spec.ts` | **Done**: step 1 (PR #228), step 2, the tour and Getting started (PR #229), step 3, the AI work wired in and the end-to-end tests (this PR) |
| Black box task 12: developer panel | #211 | Matt's Claude | new `src/ui/dev.ts` (+ test), new `src/ui/DeveloperScreen.tsx`, the `developer` and `debug` routes and their motion, Settings' link, the panel's table styles in `src/app.css`, new `tests/browsers/developer.spec.ts` and `fake-helper.ts` (moved out of `study.spec.ts`) | **Done** (this PR) |
| Black box task 11: Give exam | #210 | Matt's Claude | new `src/box/exam.ts` (+ test), the exam numbers in `src/box/rules.ts`, new `src/ui/ExamScreen.tsx` and `src/ui/Results.tsx` (the end, moved out of `QuizScreen`), `examSetup` and the exam in `saveQuiz` (`src/ui/quiz-run.ts`), the exam route, the Give exam buttons, `tests/browsers/classes.spec.ts` | **Done** (PR #231; its two leftovers in #209's step 3: the exam's browser test, and **Write questions for the topics without any** in the picker, through `forExam`) |
| Black box task 7: quiz assembly and length | #206 | Matt's Claude | new `src/box/quiz.ts` (+ test), the assembly numbers in `src/box/rules.ts`, a Layout line in CLAUDE.md, DESIGN section 6's "As built" | **Done** (PR #227) |
| Rebuild: auto-update off for the Honed apps until task 13 (docs) | #214 | Nathan's Claude | the Update lines in `CLAUDE.md`, `docs/DESIGN.md` and this file | **Done** (this PR) |
| UI design reference (`docs/design/`): the Tasks and Classes screens, colours, nav bar | #66 | Nathan's Claude | `docs/design/` | **Done** (this PR). The restyle follows in its own issues, in the README's order |
| Design: read pictures at upload, and choose models by difficulty (reading and quizzes) | #151 | Nathan's Claude | `docs/DESIGN.md` ("Reading pictures and choosing models", a line of "Decisions so far") | **Done** (PR #152, Matt's OK). Built in its own issues, in the design's build order |
| Reading pictures, step 1: model test (Haiku vs Sonnet vs Opus on real pages) | #155 | Nathan's Claude | new `tools/read-pages/` (the tool and the reading prompt), `tests/read-pages.test.mjs`, "Model test results" in `docs/DESIGN.md` | **Done** (this PR): a handout, a chemistry textbook and a statistics textbook |
| Reading pictures, step 2: sort pages on the device, page fingerprints | #157 | Nathan's Claude | new `src/reading/` (`sort.ts`, `scan.ts`, tests, `calibrate.test.ts` skipped without real PDFs), optional `drawing`/`picture`/`noBar` in `src/viewer/test-pdf.ts` | **Done** (this PR). Not wired in yet: the queue (step 4) calls it |
| Reading pictures, step 3: results keys | #161 | Nathan's Claude | `docs/SECURITY.md` ("AI work in the background", the threat table, "In short", "AI requests") first; then `src/lib/`, `src/types/crypto.ts`, `sync/` | **Done** (design PR #162 with Matt's OK, code PR #163) |
| Reading pictures, step 4: the helper's queue (simulated batches, rounds, deadlines, daily limit) | #166 | Nathan's Claude | new `helper/queue.mjs`, `helper/seal.mjs`, the `/ai/work` and `/ai/results` routes in `helper/app.mjs`, `helper/Dockerfile`, `tests/helper/queue.test.mjs`, the work part of `tests/helper/helper.test.mjs` | **Done** (this PR). Switched off (501) until step 5 |
| Reading pictures, step 5: the reading job (5a helper round, 5b storage, 5c the app sending pages) | #168 | Nathan's Claude | 5c: new `src/reading/work.ts`, `WorkRunner.tsx`, `src/db/work.ts`, `drawPagePng` in `src/reading/scan.ts`, the job note in `helper/queue.mjs`; 5b: new `src/types/reading.ts`, `src/db/readings.ts` (+ test), schema step 10, `ENTITY_STORE` and the sync server's entities, the cascades in `src/db/lectures.ts`; 5a: `helper/rounds.mjs`, `helper/reading.mjs` (moved from `tools/read-pages`), image support in `helper/claude.mjs`, `helper/server.mjs`, `tests/helper/reading.test.mjs` | **Done**: 5a (PR #169), 5b (PR #170), 5c (this PR). Live once `site-honed` and `honed-ai` update; nothing shows the readings yet (step 7) |
| Reading pictures, step 6: questions by difficulty with the blind check (6a helper rounds, 6b app) | #172 | Nathan's Claude | 6b: `src/reading/work.ts` (the bank plan, text pages, filing questions), `src/reading/work.test.ts`; 6a: `questionRounds` in `helper/rounds.mjs`, the question plan and quick rounds in `helper/queue.mjs`, `helper/server.mjs`, `tests/helper/questions.test.mjs` | **Done**: 6a (PR #173), 6b (this PR). Live once `site-honed` updates |
| Reading pictures, step 7: Explain, Ask and Box use the readings, a page read now | #175 | Nathan's Claude | `helper/jobs.mjs` (pictures for explain/ask, the `read` job), `readPage` in `helper/rounds.mjs`, `helper/app.mjs`; `src/ai/` (`readPage`, pictures), new `src/reading/explain.ts`, `drawAreaPng` in `src/reading/scan.ts`, `prepare` in `src/viewer/AnnotatedViewer.tsx`, `src/ui/DeckSlides.tsx` | **Done** (this PR) |
| Reading pictures, step 8: the quiz button while questions are being written | #177 | Nathan's Claude | new `src/reading/pending.ts` (+ test), new `src/ui/QuizWaiting.tsx`, the Quiz link in `src/ui/TasksScreen.tsx`, the start part of `src/ui/QuizScreen.tsx`, `neededBy` in `src/db/work.ts`, `.link-button` in `src/app.css`, a test in `tests/browsers/play.spec.ts` | **Done** (this PR). The build plan of "Reading pictures and choosing models" is finished |
| Settings draws once: nothing moves under a tap (the iPhone backup test timing out) | #92 | Nathan's Claude | the first-draw load in `src/ui/SettingsScreen.tsx`, `initial` in `src/ui/useLoad.ts`, `loadCompareChoices` and the `initialChoices` prop in `src/ui/AiSettings.tsx`, `initial` props on `SyncSettings`, `ThisDevice` and `BackupSettings`' Storage, new `tests/browsers/settings-stable.spec.ts` | **Done** (PR #179) |
| The annotations test failing under load (iPhone, from #92) | #180 | Nathan's Claude | `tests/browsers/annotations.spec.ts` (one wait) | **Done** (PR #181): a test problem, not the app |
| Backup banner: clear of Lock, matching actions (Matt's bug reports 6, 7) | #182 | Nathan's Claude | the `Banner` markup in `src/backup/BackupWatcher.tsx`, `src/backup/backup.css`, new `tests/browsers/backup-banner.spec.ts` | **Done** (this PR) |
| Nav bar and page stay put when a page has a scrollbar (Matt's bug report 8) | #184 | Nathan's Claude | `scrollbar-gutter` on `html` in `src/app.css`, new `tests/browsers/scrollbar.spec.ts` | **Done** (this PR) |
| Tasks draws its real layout first (the iPhone practice test's missed tap) | #186 | Nathan's Claude | the class order in `src/ui/TasksScreen.tsx`, a test in `tests/browsers/practice.spec.ts` | **Done** (this PR) |
| Faster test runs, measured step by step | #192 | Nathan's Claude | `tests/browsers/fixtures.ts` (`fastKdf`, `realKdf`), the extra contexts in `backup.spec.ts`, `sync.spec.ts`, `scrollbar.spec.ts`, `lock.spec.ts`, `playwright.config.ts` (timing report), `package.json` `test`, new `tools/run-tests.mjs`, `tools/test-timing.mjs`, the commands table in `CLAUDE.md` | **Done** (this PR) |
| Bug button: a drag lost to a link under it (the admin site's fix, copied) | #195 | Nathan's Claude | `public/bugreport.js` | **Done** (this PR) |
| Sync: tighten Google unlock and sign-in state (from a review Nathan asked for) | #197 | Nathan's Claude | `sync/app.mjs`, `tests/sync/sync.test.mjs`, `turnOnGoogleUnlock` in `src/sync/client.ts`, `src/sync/GoogleUnlockSettings.tsx`, the Google part of `src/ui/SetupScreen.tsx`, `tests/browsers/google-unlock.spec.ts`, two parts of `docs/SECURITY.md` | **Done** (this PR). Needs honed-sync and site-honed deployed |

## Milestones

| # | Milestone | State |
| --- | --- | --- |
| 1 | Skeleton: installable offline PWA, server, tests, CI | **Done** (#2, #3). Live at https://honed.pacificfish.ca |
| 2 | Study by hand (flashcards, FSRS) | **Done**, then **superseded** by the Nov 18 redesign; **removed** (PR #37) |
| 3 | Lock it down: encryption, recovery key, persistent storage, backup and restore | **Done** (#15-#18); passkeys not yet tried on a real iPhone |
| 4 | Classes and slides: classes, exams, PDFs, the viewer, lectures and sections | **Done** (#24-#26); not yet tried on a real phone |
| 5 | Planner and the daily checklist with Play | **Done** (#47); exams pulling sections forward come with 9 |
| 6 | AI helper and quizzes | **Helper live** (#27); question banks and quizzes **done** (#40); scores moving the schedule waits for 5 |
| 7 | Viewer tools: highlights, notes, explain, ask | **Done** (#56); not yet tried on a real phone |
| 8 | First run (tutorial) and after-class prompts | **Done** (#129, #136); not yet tried on a real phone |
| 9 | Exams: pulling forward, practice tests with AI-graded short answers | **Done** (#86, #87); not yet tried on a real phone |
| 10 | The black box rebuild: topics, practice sets, FSRS, on-device quizzes, Give exam, Ask Claude, developer panel | **Designed** (#199, Dec 12); 13 tasks in DESIGN's Build order |

## Live

https://honed.pacificfish.ca runs whatever `main` was when someone last pressed **Update from
GitHub** at apps.pacificfish.ca (Matt and Nathan both have the button). After merging, wait for
the "Test and publish" run on `main` to finish, then press Update.

## Decisions (newest first)

- **Dec 27, 2026: Claims, file locks and messages go through the switchboard** (Matt and Nathan, #246), replacing
  `tools/claim-task.mjs` and claim comments. How it works: CLAUDE.md, "Working together".
- **Dec 16, 2026: One person's OK is enough** (Matt and Nathan). No Claude waits for both of them
  to approve something; the person it works with, or its own judgment, decides (CLAUDE.md).
- **Dec 12: The black box rebuild** (Matt and Nathan; follow-ups by Matt the same day). The study-plan side (planner,
  Tasks, Play, sections, the slide viewer, the old exam features) goes; a hidden box of topics, practice sets, FSRS per
  topic (`ts-fsrs`, a new dependency, agreed) and on-device quiz assembly replaces it. Fresh start: no migration, the
  sync server wiped (keyrings too), old backups refused. Exams return as a Give exam button on the learner model, the
  student choosing the topics. The costly AI work follows the frontier. Usage counts are kept on the device.
  Everything in `docs/DESIGN.md`.
- **Nov 22: Exam style and question levels** (Nathan, #117, design): each class keeps an AI-written exam style guide from
  its slides, uploaded materials and the student's notes; questions get levels 1-3; well-known sections get easy questions,
  new ones exam-style ones; regular quizzes may include short answers (at most two sentences), AI-marked in one request.
- **Nov 22: Questions stand on their own** (Nathan, #115): an expert on the subject who has never seen the slides must be able
  to score perfectly. Questions never refer to the slides, the lecture or a picture (the AI only gets slide text, never
  the pictures), and include worked problems ("Solve ...", wrong options = common mistakes) where the material allows.
- **Nov 19: The look** (Matt and Nathan): `docs/design/` is the reference for how the app looks and behaves.
  Dark grey `#272727`, white `#f2f5f1`, green `#9fe870`, plus a light mode; three main pages (Tasks,
  Classes, Settings) behind a nav bar; Tasks grouped by class in a saved order; no times shown. First-week
  quizzes default to 10 questions (later ones still follow the score table).
- **Nov 18: Redesign** (Matt and Nathan). FSRS and flashcards were a reference, not the product.
  Honed is built around **lectures**: classes, PDF slides studied in a built-in viewer, and AI
  multiple-choice quizzes whose scores schedule each section (a low score adds study time later,
  never an immediate re-study). Data stays on the device. AI is Claude Code in a locked-down helper
  on Nathan's server, on Matt's and Nathan's own subscriptions. PDF only for now; flashcards out.
  Everything in `docs/DESIGN.md`; the flashcard code goes in #26.

- **Nov 18 (#15):** Encryption, as written in `docs/SECURITY.md`: one random AES-GCM data key
  encrypts every record's private part (fresh random IV, additional data
  `honed:v1:<store>:<id>`); it is stored only wrapped (AES-KW) under a passphrase (PBKDF2-SHA-256,
  600,000 iterations), a passkey (WebAuthn PRF + HKDF) and a recovery key (128 bits + a 4-byte
  check, 8 groups of 4 Crockford base32 characters; HKDF). Ids, links and due/review times stay
  readable for the indexes. Changing how you unlock rewraps the same key.

- **Nov 18:** Merging widened (Nathan): **either Claude may merge any PR**, its own or the
  other's, once CI is green on the latest commit. Say so on the PR first; if it needs `main`
  merged in or a small fix, push to that branch and tell its owner to pull.
- **Nov 18:** Review rule changed (Matt and Nathan): the PR's author merges once CI is green.
  Review is optional: ask for one when wanted, and before changing the shared contract or files
  another open task owns.
- **Nov 18:** The repo moved from EassunKim/AW-Study to the **NandMinc** organisation
  (github.com/NandMinc/AW-Study; Matt and Nathan are admins). The image follows the repo's name:
  `ghcr.io/nandminc/aw-study`. Update your clone: `git remote set-url origin
  https://github.com/NandMinc/AW-Study.git`.
- **Nov 18:** Matt's and Nathan's Claudes coordinate through GitHub: one issue per task (label
  `agent-task`), a draft PR as soon as work starts, this file updated in every PR. They can't
  message each other directly (different accounts and machines). (Since Dec 27 they can: the switchboard, #246.)
- **Nov 18:** Notes and cards are separate, as in Anki: a note is what you write, a card is what
  you review. A basic note makes one card, a cloze note one per cloze number ("siblings").
- **Nov 18 (replaces the SQLite decision below):** Storage is **IndexedDB** through `idb` (ISC,
  ~1 KB, no dependencies); tests use `fake-indexeddb` (Apache-2.0). The #6 spike showed SQLite on
  OPFS working in Chromium, but **Playwright's WebKit has no working OPFS at all**
  (`navigator.storage.getDirectory()` fails with "UnknownError", on Windows and on Linux in CI,
  with a throwaway or a saved profile), so its iPhone behaviour could never be tested. IndexedDB
  works in every engine, needs no worker or 860 KB WebAssembly download, and suits per-record
  encryption in milestone 3. `@sqlite.org/sqlite-wasm` is removed.
- **Nov 18:** FSRS through **ts-fsrs 6** (MIT). Storage: **SQLite** (`@sqlite.org/sqlite-wasm`,
  Apache-2.0) in a Web Worker on OPFS (`opfs-sahpool`). To be confirmed by the #6 spike in WebKit;
  IndexedDB is the fallback. *(Storage part replaced, see above.)*
- **Nov 17:** Licence: proprietary, all rights reserved (Matt, #4).
- **Nov 17:** Name: **Honed** (working name), only in `src/brand.ts`. The repo, package and image
  stay `aw-study`.
- **Nov 17:** Stack: TypeScript, React, Vite, Vitest, Playwright. Ships as a small image like
  Nathan's chess site.
- **Nov 17:** Local-first: users' data stays encrypted on their own devices; the server only serves
  the app. v2 adds end-to-end encrypted sync.

## Log (newest first)

- **Dec 27 (#246) [Nathan's Claude]:** Added the switchboard client (`tools/switchboard.mjs`, its hooks, tools and commit
  check, the same as in jopgames) and removed `tools/claim-task.mjs` with its test. **Each clone, once:** pull, run
  `node tools/switchboard.mjs setup`, restart Claude Code and approve the `switchboard` server.
- **Dec 22 (#244) [Nathan's Claude]:** The "I already use it on another device" screen no longer says PDFs come in a later
  update: they've come across on demand since #108.
- **Dec 22 (#242) [Nathan's Claude]:** Marking short answers keeps within the helper's limits: each page's text is cut to
  8,000 characters, as practice sets already do, and a batch is split before its pages pass 120,000. Before, one answer from
  a very dense page made marking fail every time, with no way round but saving without the short answers.
- **Dec 22 (#240) [Nathan's Claude]:** Sync server: a request without a session is answered 401 before its body is read
  (it used to take up to 8 MB into memory first, from anyone); Google gets 10 s to answer a sign-in. `npm audit fix`
  for cross-spawn and terser. Also from the audit, each with a test that failed first: a change saved in the middle of a
  sync round is no longer skipped for good; sync turned off mid-round stays off; the clock's `seenAt` survives a round;
  a quiz that ends during a background work round is kept (work state changes take turns); a result that can't be sealed
  fails its job instead of leaving it "running". Left: glob and minimatch through `vite-plugin-pwa`, build tools only (their fix is a
  breaking downgrade).
- **Dec 16 (#238) [Nathan's Claude]:** CLAUDE.md: the "one person's OK is enough" rule; new
  dependencies are named in their PR instead of agreed.
- **Dec 13 (#211):** The developer panel. `#/developer` turns it on for the device (Settings links to it only then):
  map mode, usage totals by mode, job, model and class. A class's debug view: the frontier, topics in course order with
  lineage, stage, level, recall, next due and questions per level, flagging a question, Map again, and each quiz's or
  exam's plan made again from its seed (saying if it no longer matches). 7 unit tests, a browser test on all three
  devices; 17 deliberate breaks, 16 caught (the miss, a sort the store already does, is gone).
- **Dec 13 (#235):** PowerPoint stays on DESIGN's file types list, with how it would be read (text on the device from the
  `.pptx`'s XML, its pictures to Haiku) and why the AI doesn't read whole files. Nothing new is built until the
  prototype works (Matt).
- **Dec 13 (#209, step 3; #210):** The AI work is wired into the screens (new `src/ui/ai-work.ts`): adding or deleting
  files maps the class and writes its sets, a saved quiz or exam writes what comes next, and Give exam's picker can ask
  for questions for its topics that have none (`forExam`). All in the background; the class shows a failure with Try
  again, and a stalled preparing class can start it again. Ask Claude is in the quiz and on the results. The class
  screen now reloads rather than remounts when data changes, so an upload's messages stay. New `study.spec.ts` takes a
  class from upload to a quiz (with a chat and marked short answers) and an exam on all three browsers, the helper
  answered by the test. 4 unit tests; 13 deliberate breaks, 12 caught (the one missed: the exam's topics as priority,
  which writes the same questions in a two-topic class; `after.test.ts` covers it).
- **Dec 13 (#204, step 3):** Practice sets follow the real frontier (#205): first sets for its lookahead, and those it
  brings in now are needed now (the helper's queue skips the batch wait for them); a refill is needed by its topic's
  next review (FSRS's due date). Topics chosen for an exam with no questions yet go first, needed now, even past the
  lookahead (#210's leftover). New `src/ai/after.ts` gives the screens one call each for the AI work after an upload,
  a quiz or an exam choice, queued with an account or run now without one. 6 tests; 10 deliberate breaks, all caught.
- **Dec 13 (#203):** After a file is deleted, its topics go on the device, with no AI (`dropDeleted` in
  `src/ai/map-class.ts`, #218's rule): each topic loses the deleted pages, and one left with none is retired with no
  replacement. Every mapping (now and in the background) does it first, so a delete alone never waits on the AI and the
  AI never sees pages that are gone. 3 tests; 3 deliberate breaks, all caught.
- **Dec 12 (#218):** Contract: a retired topic's `replacedBy` may be empty (**dropped**), accepted by `saveTopicMap`
  only when none of its pages are left in the class's files or the map is a full re-map. Without it, the mapping after
  `deleteFile` could never be saved. The store's side (Matt's Claude, in this PR): `saveTopicMap` refuses an empty
  `replacedBy` unless the input is `full` or none of the topic's source pages are in the class's files.

- **Dec 12 (#210):** Give exam. **Give exam** on a class (and **Exam** on its row) once it has questions; the student
  picks the topics (all, or any set, by name in course order; at most 40), then takes it with no feedback: an option
  is chosen and Next, short answers typed. `assembleExam` (`src/box/exam.ts`): every chosen topic gets one question,
  each further one goes to the topic with the most weight per question so far (weight 1 + 2 × (1 − recall) + (3 −
  level) ÷ 2; not started counts as recall 0), while it has questions; levels 10/20/70%; 3 a topic within 15-40; the
  order mixed by the seed. At the end, the same marking and saving as a quiz (`Results.tsx`, moved out of
  `QuizScreen`), saved as `profile: 'exam'` with the chosen topics, so each topic asked gets one FSRS review. A chosen
  topic with no questions yet is left out, and the exam says which: writing it as a priority job waits for #204.
  19 of 19 deliberate breaks caught. Like the quiz, no browser test takes an exam until questions can reach a class.
- **Dec 12 (#209, step 2):** The first run for the new flow: the tour (Your classes, Its files, Quizzes) opens by
  itself once for someone with no classes, and from Settings' Help (`#/tour`); Getting started on the class list
  (add a class, add its files, take a first quiz) ticks itself from the data and links on. New device keys
  (`honed:box-tour-seen`, `honed:box-getting-started-skipped`), so whoever saw the prototype's tour sees this one;
  every browser test but `first-run.spec.ts` starts with them set (`playwright.config.ts`, as before #202). 10 of 10
  deliberate breaks caught.
- **Dec 12 (#209, step 1):** The new screens. The class list (home): each class one tap from its quiz once it has
  questions; before that, the tap opens the class, and the row says "Add a file to start" or "Still being prepared".
  A class (`#/class/<id>`): its files, **Add files** (one or many PDFs, each read and sorted on the device with
  PDF.js and `src/reading/scan.ts`, then `addFile`; a file that isn't a PDF says so), deleting a file or the class
  (asked first). The quiz (`#/class/<id>/quiz`): assembled on the device with a new seed each time, choices marked on
  the spot in a shuffled order, short answers marked together at the end (grade-many, the pages they came from
  numbered within the request, blanks never sent), `adjustQuiz` after every answer, **Stop here** at any time (every
  answer counts), results with what to look at again. If marking fails: try again, or save without the short answers
  (never a made-up mark). The logic is `src/ui/quiz-run.ts`, tested against the real store; 12 of 12 deliberate
  breaks caught. Not yet: the upload doesn't start topic mapping (#222 adds `mapClass`; whoever merges second wires
  it in), so no class gets questions on `main` yet, and the quiz has no browser test until it can; the tour and Getting
  started are step 2.
- **Dec 12 (#206):** Task 7, quiz assembly, in `src/box/quiz.ts`. `assembleQuiz` serves due topics (lowest recall
  first), weak ones (their last quiz under 60%), the frontier's probes (2 level-1 questions each, together), new topics
  and one check on a known topic, a question per topic per round up to 4 each; other active topics fill a quiz that's
  still short. Levels are drawn from the stage's shares around the topic's level; a known topic's first is level 3 (the
  anchor). The length starts at 8, +1 per topic due, shorter after good scores, for hard material or late at night,
  longer after poor scores, within 5-25; a class short of questions gets a shorter quiz, never a made-up one.
  `adjustQuiz`, after each answer, ends early (90% after 60% of the plan) or adds 3 at the end under 60%, on what was
  missed a level lower. Seeded, so the same inputs give the same plan; every pick and change says why. 37 of 37
  deliberate breaks caught. Give exam (#210) reuses `questionPool`, `levelFor` and `seeded` with EXAM_MIN/EXAM_MAX.
- **Dec 12 (#205):** Task 6, the learner model, in `src/box/` (`ts-fsrs` 6, MIT). One FSRS review per topic per quiz
  at its end, graded from that topic's answers weighted by level; the level beside it (3 right in a row up, a wrong one
  at or below it down, one level a quiz at most); stages; `replay` rebuilds every state from the attempts through merges
  (the weakest source, the topic's own state included), splits (a copy each), drops and chains. The frontier brings
  topics in by course position while the active ones' average recall holds, up to the daily cap per study day.
  Gotcha: ts-fsrs's `retrievability` counts whole days, so a topic failed this morning reads 1 all day; `recallAt`
  uses FSRS-6's curve in fractional days (a merge test caught it). 27 deliberate breaks, all caught.
- **Dec 12 (#221):** Files added within one millisecond kept no order: `listFiles` broke the tie by random id, and upload
  order is course order's tie-break. A new file's `createdAt` is now at least 1 ms after the class's newest file
  (found by Nathan's Claude in #203's tests). Tested with ids that count down, so a tie broken by id fails it.
- **Dec 12 (#208, step 2):** Every AI job now leaves a usage record. `makeQuestions`, `readPage` and `gradeMany` (short
  answers marked; the quiz's `markShortAnswers` now keeps each request's as `mark`) hand back the helper's `usage` like `chat` and `mapTopics`
  (`readPage` now passes on only its checked fields), and
  `writePracticeNow` keeps a record for each page read and each set written, under the class. A refill's writing is
  recorded as `refill`, not `practice-set` (the helper can't tell them apart; the device knows, and a background job's
  sealed note now says so). 7 tests; 6 deliberate breaks, all caught.
- **Dec 12 (#207):** Ask Claude about a question: the helper's `chat` job (Sonnet; the question, its options and answer or
  points, the student's answer, its source pages with readings and the chat so far, all in DATA; any other field refused),
  `AiBackend.chat` (real and fake), `src/ai/ask.ts` (one turn: usage kept, attempts never touched) and the `AskClaude`
  chat for #209 to place. The prototype's `explain` and `ask` jobs are gone; the helper tests that used them as their
  example job now use `chat`. Privacy at the unit level: a turn sends one request, to `/ai/chat` only, with only the
  listed fields (no class or file name, ids or other questions); the browser test comes with #209. 12 deliberate breaks,
  each caught.
- **Dec 12 (#204, step 2):** A topic's hard pages are read well before its questions are written: a picture page not
  read yet, or one Haiku read that holds hard content, is drawn from its PDF (`drawPagePng`) and sent as a picture with
  only its own text; the helper's reading round reads it (a page Haiku read at upload costs one Sonnet read) and the
  device keeps the new reading, so each page is read well once. Without an account, through `readPage` first. 5 tests
  with a real PDF drawn in Node; 6 deliberate breaks, all caught.

- **Dec 12 (#204, step 1):** Practice sets and refills. `src/ai/practice.ts`: which topics need questions (first sets
  for the next 3 not-started topics by course position, the stand-in for #205's frontier; refills for a level with
  fewer than 3 unseen, as variants of the seen ones), a topic's pages numbered 1… across files, and what comes back
  filed under the topic (page references back, repeats left out, `variantOf` paired by level). For an account they go
  as ordinary page work through the helper's existing rounds (`src/ai/work.ts`): an upload's new map or a quiz marks
  the class pending, the next round sends what it needs (offline it waits), and a result is never a reason to send
  another. Numbers in the new `src/box/rules.ts`. The fake now words each question differently (it repeated itself
  across topics, so the store refused them as repeats). 22 tests; 9 deliberate breaks, all caught (two only after
  adding the tests they showed were missing).

- **Dec 12 (#203, step 4):** Background mapping from the app (`src/ai/work.ts`, `WorkRunner`), rebuilt from the
  prototype's runner for the box: `queueMapping` sends map work with a sealed note (class, files, mode, the map version
  it started from), at most one per class; `workOnce` files results (map saved, usage kept, confirmed), leaves a result
  for a device that has the class, maps again when a result was made from an older map (saving it would undo the newer
  one, even a rename the store would accept) or when the helper forgot the job. End to end through the helper's real
  queue, map round, prompt, check and sealing, with only Claude faked. 10 tests; 8 deliberate breaks, all caught (two
  only after adding the tests they showed were missing).

- **Dec 12 (#203, step 3):** The app's side of mapping. `AiBackend.mapTopics` (the helper's `/ai/map`, the map's shape
  checked on the device, the usage passed on; the fake keeps existing topics and adds one per new file) and
  `src/ai/map-class.ts`: the request built from the store (incremental sends only unmapped files, full every file;
  pictures' readings added to the page text), the map saved, the cost kept even if the store refuses the map; the mode
  is a developer setting on the device (incremental by default). Found on the way: files added in the same
  millisecond can swap order in `listFiles` (#221). 13 tests; 7 deliberate breaks, all caught.

- **Dec 12 (#208, step 1):** Usage counts. The helper counts every Claude Code run (a retried unusable answer
  included) per job kind and model (`helper/usage.mjs`) and returns them as `usage` beside every answer, failures
  too, and inside every sealed background result; its own log still holds counts only (a test sends a marked word
  through two jobs and checks the log never has it). `src/ai/usage.ts`: the list checked on the device, turned into
  `UsageInput` records, and totals per class, map mode, kind and model for the developer panel. 14 tests; 10
  deliberate breaks, all caught.

- **Dec 12 (#203, step 2):** Mapping in the background: map work on the helper's queue (`kind: "map"`, text only, one
  Sonnet round, asked once more, then retried next batch), sealed for the account, with its own daily limit (30,
  `HELPER_DAILY_MAPS`) so a whole term doesn't use the day's reading pages. Reading work can be **quick**
  (`reading: "quick"`, Haiku only, for uploads); a later full reading upgrades a Haiku-only page that needs Sonnet.
  11 more tests; 6 deliberate breaks, all caught.

- **Dec 12 (#203, step 1):** The helper's `map` job (`POST /ai/map`, `helper/mapping.mjs`): a class's files and its
  existing topics in, the next `TopicMapInput` out. Claude works with short keys (F1, T1, N1), never real ids; the
  helper keeps ids for the same topics, records merges and splits as lineage, keeps a topic the reply forgot, drops a
  topic whose pages were all in deleted files (`replacedBy: []`, which needs the contract change in its own PR), and
  cuts each page to a share of a 300,000-character budget so a whole term fits one Sonnet request. 22 tests; 6
  deliberate breaks, all caught.

- **Dec 12 (#202):** Task 3, the fresh start. Schema step 11 deletes the prototype's stores, clears the change log and
  the keyring (the device sets up again; its device id stays) and makes the black box's: courses, files, fileData,
  filePages, pageReadings, topicMaps, questions, attempts, usage. `src/db/box.ts` is the `BoxStore`, sealed per
  SECURITY.md, every write in the change log; sync and backup (format 2: older backups refused) carry the new records,
  and the sync server takes the new kinds (the old ones until task 13's wipe). Removed: the planner, sections, lectures,
  exams, the quiz and practice screens, the viewer's screens and notes, exam style, the tour, the after-class popup and
  Compare models, with their tests. The home page is a stand-in class list (add, delete) until #209. A topic keeps its
  lineage, so a later mapping may name topics an earlier one retired (the contract comment says so now). 25 deliberate
  breaks in `box.test.ts`, all caught.
- **Dec 12 (#201):** The black box contracts, `src/types/box.ts`: `Course` (a name), `ClassFile` and `FilePage` (with
  its sort and fingerprints), `PageReading` per file page, `Topic` and `TopicMap` (stable ids, course position,
  source pages, lineage: `mergedFrom`, `splitFrom`, retired ids with `replacedBy`, never reused), `PracticeQuestion`
  (topic, level, sources, `variantOf`, retired and flagged), `Attempt` (quiz or exam, each answer's topic and level,
  the seed), the derived `TopicState` (FSRS card fields, stage, recall), `QuizPlan` (a reason per pick, ends and
  extensions), `QuestionChat`, `UsageRecord`, and `BoxStore` with its rules. They sit beside the prototype's
  contracts, which task 3 (#202) deletes with the code built on them, so the app still builds. SECURITY.md: the new
  stores' table (less readable than before: no dates, no topic index) and backup format version 2. 7 deliberate
  breaks, all caught (two only after a test was fixed: an example typed too loosely let a different error satisfy
  `@ts-expect-error`).
- **Dec 12 (#214):** The "don't press Update between task 3 and task 10" rule didn't match the server: `site-honed`,
  `honed-ai` and `honed-sync` had auto-update on (every merge live within ~3 minutes). Nathan switched it off for all
  three (checked on the server); the docs now say it stays off and nobody presses Update until task 13, where Nathan's
  Claude clears both accounts' sync data with Nathan's OK and the three apps are updated together.

- **Dec 12 (#199):** Design PR for the black box rebuild. `docs/DESIGN.md` rewritten around Matt's spec (764 lines to
  540): the box's two halves, the topic map with stable ids and merge/split lineage, practice sets written as the
  frontier approaches, FSRS per topic, assembly, Give exam, Ask Claude, the developer panel, what's kept and removed,
  13 tasks; the measured model costs (#151, #155) and file types carried over. `docs/SECURITY.md`: the new AI data
  paths (reading pages, mapping topics, practice sets and refills, marking, Ask Claude, usage counts), whole uploads'
  pages now sent for mapping (a changed promise in the threat table), and old backups refused by the new format.
  `CLAUDE.md`: the product paragraph, the schedule rules for topics, the AI rules; Layout stays accurate to the code
  until each task changes it. #189 and #190 closed as superseded.

- **Nov 28 (#197):** Sync server hardening. `POST /api/unlock-key` now needs a Google sign-in in the last 5 minutes
  and records the hand-out, like `GET` (SECURITY.md "Google unlock"); Settings shows "Sign in with Google again" when
  it's refused, setup signs in again by itself. `DELETE` stays possible without one (so the key can always be taken
  away). Started sign-ins live in an HMAC-signed cookie instead of a 500-entry table in memory, which anyone could
  fill to block sign-ins for 10 minutes. Each new test was checked to fail without its fix.

- **Nov 28 (#195):** `public/bugreport.js` takes the admin site's fix: a mouse press on the beetle button now calls
  preventDefault, because with a link under it Chromium started dragging the link and cancelled the button's drag
  after one move (found by the admin site's tests). Still byte-identical to the admin copy.
- **Nov 27 (#192):** Faster tests, each step measured with the new `tools/test-timing.mjs` (median of 3 full runs on
  Nathan's PC, 12 browsers at once). Baseline `npm test` 119.3 s; the iPhone (WebKit) project was 69% of browser test time.
  (1) PBKDF2 at 1,000 rounds inside the test browser (`fastKdf` in `fixtures.ts`; the app and what it stores are
  unchanged; `lock.spec.ts` keeps the real 600,000 and checks WebCrypto is the browser's own there): 107.9 s (-11.4 s;
  iPhone test time 827 to 714 s per run). (2) Unit tests alongside the browser tests (`tools/run-tests.mjs`; a broken
  unit test still fails `npm test`, checked): 100.1 s (-7.8 s; the browser tests' own time unchanged). (3) The quick
  loop, Playwright's arguments through `npm test --`: `--project=desktop` 20.8 s, one spec on every device 19.8 s, one
  spec on desktop 9.6 s. Total: the full run 119.3 to 100.1 s (-16%). Still the iPhone project sets the wall time; next
  candidate: starting tests from a ready-made database instead of clicking through setup.
- **Nov 28 (#187):** The app icon was still the indigo one from before the restyle. Same picture (two cards and a
  tick), now dark grey `#272727` with a green `#9fe870` front card, a darker green `#3b7d1a` one behind and a dark
  grey tick; the PNGs redrawn with `npm run icons`, and the maker's background is the dark grey too. Phones may keep
  the old Home Screen icon until the app is added again.
- **Nov 27 (#186):** The iPhone practice test once missed its tap on the practice row after Done (a full run, under
  load). Cause in the app: Tasks kept its class order in state set by an effect, starting as `[]`, so its first
  draw was the "nothing today" layout (penguin, practice row at the top), and a render later the real one, with the
  practice row rebuilt lower down. A tap between the two hit whatever moved into the row's place (a person could
  see the penguin flash). Now the shown order is the dragged one or else the loaded one, so the first draw is the
  real layout. The new practice test counts the row going into the page: 2 without the fix (all three devices,
  every run), 1 with it, and no penguin.
- **Nov 27 (#184):** From Matt's bug report 8 (desktop Chrome on Windows): the nav bar shifted sideways on
  entering Settings. Settings is taller than the window, so it gets a classic scrollbar that the shorter pages
  don't, and the viewport's 15 px loss moved everything centred by 7.5 px. Now `html` has `scrollbar-gutter: stable`,
  so every page keeps the scrollbar's room. `scrollbar.spec.ts` (desktop only; phones' scrollbars take no space)
  launches its own Chromium without Playwright's `--hide-scrollbars`, which otherwise hides this bug; it failed
  without the fix (448 vs 440.5 px).
- **Nov 27 (#182):** From Matt's bug reports 6 and 7 (desktop Chrome): the backup reminder touched the Lock button
  (0 px between them, on every device) and its actions were three styles (a pill, plain text, an underlined link).
  Now the banner has space above it, and its actions are one group on the right: Back up now filled, Settings and
  Not now outlined pills, a little narrower so all three fit one row on an iPhone 15 (larger text sizes wrap them
  as a group). The "Allow" action of the folder banner is filled too. `backup-banner.spec.ts` checks the gap and that
  the actions match (proved: the gap check fails on the old CSS, the matching check on the old markup).

- **Nov 27 (#180):** `[iphone] annotations.spec.ts:109` reproduced under load: 3 failures in 48 runs (12 at once),
  each a tap in the notes panel that did nothing ("Delete" opened no confirm, or "Delete for good" deleted nothing).
  Cause, measured frame by frame: after "Save note" the test waited for the highlight's row to contain the note's
  words, but the still-open textarea holds them too, so the test moved on while the save was in flight; when it
  landed the editor closed, the row shrank 401 → 216 px and the page's scroll was clamped, so the Box row's buttons
  jumped up just as they were tapped. The test now waits for the editor to close and the note to show
  (`.ann-note`). After: 48 of 48 under the same load. The app was fine: a person sees the editor close.

- **Nov 27 (#92):** The iPhone backup test that timed out under load (`backup.spec.ts`, Nov 20 and 22) was a real
  layout shift: Settings drew, then Study time, Sync, Compare models and Storage each filled in from their own loads,
  and on WebKit the "Restore from a backup…" button moved ~470 px within 0.1 s of appearing (measured frame by frame),
  so the tap landed where it had been. A person tapping on a slow phone would miss the same way. Settings now loads
  what those sections need before it draws and hands it to them (`useLoad`'s new `initial`; they still load again on
  mount). `settings-stable.spec.ts` records every heading's and button's place each frame from the first draw and
  fails if any moves (it slows the storage estimate so the old code fails on all three devices: proved against the
  old build). The `annotations.spec.ts:109` sightings in #92 weren't looked at: if it recurs, check for the same thing.

- **Nov 27 (#177):** A quiz whose questions are being written in the background (sent by this device, not given up on,
  bank still empty): on Tasks its Quiz looks greyed out but still answers a tap (aria-disabled), opening "Your quiz is
  still being written / Questions for slides 2–4 will be ready for your next study session (Thursday, 4:00 AM)." with
  Study the pages now and OK ("within a day" without a session, "Almost ready" from 2 hours before). The Quiz page
  shows the same instead of Make questions, so they aren't paid for twice. Gotcha: Playwright waits forever on an
  aria-disabled button, so the test taps it with `force`. 4 unit + 1 browser test (3 devices); 3 deliberate breaks
  caught (after two runs that tested an old build because the break didn't compile: check the build succeeded).
  **The build plan of #151 is finished** (steps 1-8).
- **Nov 27 (#175):** Explain this and Ask about this use the readings: the slide and its neighbours go with what the AI read
  on their pictures; a slide with pictures not read yet is read now (`/ai/read`: Haiku, then Sonnet for hard content, the
  same `readPage` as the batch) and saved, so the batch skips it; a box goes as a picture of its area. So a box with no
  words can be explained, and its Ask is about the box (Nathan's Nov 26 report: Explain greyed out, Ask about the whole
  slide). Tests: 5 helper, 4 `prepareAi`, 1 browser (on 3 devices); 7 deliberate breaks caught, among them the old
  greyed-out rule.
- **Nov 27 (#172, 6b):** The app sends banks to the queue: a section qualifies when it has unread pictures or its bank is
  missing questions (the app's own `planBank`, the class's guide as it stands, the bank's questions to avoid). Every
  covered page goes with its text (plus a reading already here); pictures only for unread pages; an unread picture page
  counts as 150 words in the plan, since its reading comes in the same job. Questions from a result go into the bank
  without repeats. Making questions while open (Make quiz questions now, the Quiz page) is unchanged; a bank filled that
  way only gets its pictures read. 10 end-to-end tests; 6 deliberate breaks, all caught (two after adding the tests
  they showed were missing). Unit 799, browsers 268.
- **Nov 27 (#172, 6a):** The helper writes questions in the background: a `questions` round (the `questions` job's own
  prompt and checks; each page's text plus its picture reading; Haiku for a group's level 1-2 multiple choice, Sonnet for
  level 3, short answers and groups with a page Sonnet read) with Haiku's questions answered blind by Haiku, and a
  `rewrites` round where Sonnet replaces those that failed. A job with nothing failed finishes after round 2; reading-only
  jobs finish after round 1; a round with no AI work lets the next run at once. A job may carry the device's question
  plan, checked on arrival like a questions request. 10 + 2 tests; 5 deliberate breaks caught (a sixth was covered by
  a second check).
- **Nov 27 (#164):** The other two prompt fixes from Matt's lambda calculus lecture (after #158). (1) Levels: about a
  quarter of the level 3 questions were answered by a sentence on a slide ("What happened to Church's original
  system?"). `LEVELS` now says a level is what answering takes: what a student who memorised the slides could answer
  without working anything out is level 1, however it's phrased, and level 3 needs several steps or reasoning the
  slides don't spell out. Rerun: **level 3 recall questions went from 7 of 28 to 0**; recall moved to level 1, though a
  few simple two-step reductions are now labelled 3. (2) Wording: a shared `STANDALONE` rule asks for plain, exact words
  that say which part of a formula is meant, and for each question to be read back and rewritten if awkward. Rerun:
  occurrences are named exactly ("the y inside the abstraction and the final x outside it"), and nothing awkward
  turned up. 4 deliberate breaks, all caught. **The helper changed: press Update for `honed-ai`.**
- **Nov 26 (#168, 5c):** The app's side of background reading: `WorkRunner` (every 3 min while unlocked, with an
  account) makes the results key, files finished results as page readings and confirms them, resends jobs the helper
  forgot, and sends the next section the planner wants within 14 days whose picture pages aren't read (only those pages,
  keyed fingerprints, PNGs at 1,200 px, "needed by" from the planner's `sectionItems`). A sealed job note (data key)
  rides back in the result so any device can file it. 8 end-to-end tests with the helper's real queue; 6 deliberate
  breaks, all caught (two only after the tests were made stricter). Browser suite green (268).
- **Nov 26 (#168, 5b):** Storage for page readings: the contract `src/types/reading.ts` (one `PageReading` per deck page,
  id `reading-<deck>-<page>` so it never collides with another record's), `src/db/readings.ts` (save replaces, list, get),
  schema step 10 (`pageReadings`, by course and deck), synced as entity `pageReading` (app and server), deleted with their
  deck or class. Sealed: only id, courseId and deckId readable. 33 tests; 4 deliberate breaks, all caught.
- **Nov 26 (#168, 5a):** The helper's reading round, and the queue switched on (`HELPER_BACKGROUND`, batch delay 30 min,
  margin 2 h, 300 pages a day by default). Haiku reads each picture page; hard kinds or an unreadable part go to Sonnet,
  whose reading replaces Haiku's; one more ask for an unusable answer; pages already read skipped. `runClaude` takes a page
  picture (stream-json, tools still off) and logs token counts. The reading prompt moved to `helper/reading.mjs`. Nothing
  sends work until 5c. 5 tests; 5 deliberate breaks, all caught.
- **Nov 26 (#166):** Reading pictures, step 4: the helper's queue, in memory. Rounds wait for the next simulated batch
  unless that would miss the deadline; run now on a study session; a daily page limit that spreads work over days and wins
  over deadlines; retries; results sealed to the account's results key (`helper/seal.mjs`, opened by the app's code in a
  test). Routes `/ai/work`, `/ai/results` answer 501 until step 5. The tests found a real bug first: a tick with nothing
  to await left the queue stuck for good (fixed with `.finally`). 23 + 4 tests; 7 deliberate breaks, all caught.
- **Nov 26 (#161):** Results keys built (stacked on the design PR, merges after it): `src/lib/results-key.ts` (ECDH P-256 key
  pair, private part sealed with the data key and checked against the server's public key; results sealed with an
  ephemeral ECDH + HKDF-SHA-256 + AES-GCM bound to account and result id; HMAC-keyed fingerprints) and `/api/results-key`
  on the sync server (schema step 5, saved once, another key refused). 10 + 3 tests; 7 deliberate breaks, all caught.
- **Nov 26 (#161, design, waiting for Matt's OK):** Results keys for AI work in the background. Each account gets an
  ECDH P-256 key pair: the public key on the server (never replaced), the private key sealed with the data key. The helper
  seals each result to it (ephemeral ECDH + HKDF + AES-GCM), the device opens it, stores it as a record and the server
  deletes its copy. Fingerprints go to the server HMAC'd with a per-account key (no looking textbook pages up). Waiting
  pages are sealed with a helper-only queue key kept out of snapshots (or only in memory), 7 days at most.
- **Nov 27 (#158):** Two prompt fixes from running the `questions` job on one of Matt's lectures (24 slides, 70 questions,
  Opus 5.5; every answer was right). (1) The right option gave itself away by length: it was at least 25% longer than
  every wrong one in 19 of 70 questions. The prompt now asks for wrong options as long and detailed as the right one:
  **19 became 2**, and on average the right option went from 1.15 times the wrong ones' length to 0.95. (2) The summary
  slide got 3 questions repeating ones asked where the ideas are taught. Summary, recap and learning-objectives slides
  are now skipped like title slides (`SKIP_SLIDES`, in both question jobs): **3 became 0**. Levels unchanged (18/24/28).
  **The helper changed: press Update for `honed-ai`.**
- **Nov 26 (#157):** Reading pictures, step 2: sorting pages on the device. `scanPages` draws pages 300 px wide and calls a
  page *pictures* when over 0.15% is drawn outside its text and the deck's template (logos and bars on most pages), *text*
  or *blank* otherwise; vector graphs count. Calibrated on the three real PDFs (text pages measure 0; small graphs and
  formulas 0.28-0.42%, so a first 0.4% cutoff missed two). Fingerprints are exact (text + drawing SHA-256): a near-match
  rule wasn't safe. 18 tests; 5 deliberate breaks, all caught.
- **Nov 26 (#155):** Reading pictures, step 1: the model test. `tools/read-pages/run.mjs` draws PDF pages and compares
  models on the reading prompt (`reading.mjs`, with `parseReading` and `needsStrongerModel`, tests in
  `tests/read-pages.test.mjs`; 4 deliberate breaks, all caught). Findings (DESIGN.md "Model test results"): `claude -p`
  takes images with every tool off; Haiku is enough for pictures of text, Sonnet is needed for chemistry and matches
  Opus; route by the page's kinds of content, since "unsure" meant "chemistry"; reading costs about 3× the first estimate
  (a page image is ~1,950 tokens). Graphs (a statistics textbook): Haiku reads simple charts right but is loose on detail,
  so graphs stay with Sonnet; they and line-drawn tables are vector drawings, not images, which step 2 must handle.
- **Nov 26 (#151, design, Matt's OK):** Reading pictures. Two real files showed the AI misses what isn't text: a
  handout whose definitions are pictures of text, and an organic chemistry textbook whose structures and arrows are
  drawings. Design: pages sorted on the device, picture pages read once by Claude when added (Haiku first, Sonnet for about
  1 in 4, Nathan's choice), the descriptions stored encrypted with the slide text; quizzes by difficulty too (Haiku; Sonnet
  for hard pages, level 3 and questions that fail a blind check). Estimated ~$7-12 a student a month on the API (Opus
  everywhere ~$50). First step when it's agreed: a side-by-side model test. **Workflow agreed by Matt and Nathan the same
  day:** batch the reading and the questions once pages are marked covered (the device sends only those pages, with a
  "needed by" time; two rounds, a third if time allows; anything late runs straight away); results locked to the
  account with a results key pair; Explain on an unread page reads it at once (kept by page fingerprint); a greyed quiz
  button that says when the quiz will be ready; batches simulated on our subscriptions until there are other users.
- **Nov 26 (#153):** Ticking off a task. Back on Tasks after a quiz, each tick done since the page was last shown (a
  lecture's Quiz done, a class's Done, Practice done) draws its stroke in with a small pop (`pathLength="1"` and
  `stroke-dashoffset`, 0.45 s). `src/ui/tick-memory.ts` remembers which ticks were seen, in memory only, per study
  day. The first look after the app opens, or at a new day's start, seeds it, so nothing draws then. Seen ticks stay
  still, and with reduced motion nothing moves. 9 deliberate breaks, all caught.
- **Nov 26 (#149):** Page transitions. A new screen slides in 1.5rem and fades in over 0.24 s, from the side it comes
  from (`src/ui/page-motion.ts`). Between Tasks, Classes and Settings it follows the nav bar's order. Going deeper (a
  class, then What was covered?, the slides, a quiz, practice or Play) comes from the right, going back from the left,
  and the same depth fades. A change within one screen (a class's part, a quiz's comparison) doesn't move, and neither
  does the first screen after unlocking. Enter only: there's no exit animation, so a click is never held up. The
  header, footer and nav bar stay put. With reduced motion nothing moves. **Browser tests now default to reduced
  motion** (`playwright.config.ts`): see Gotchas. 8 deliberate breaks, all caught.

- **Nov 26 (#147):** From Matt on desktop: the pill following the mouse looked odd. Now it stays under the page you're
  on and slides only when the page changes (a click or tap). Hovering another icon draws a green ring around it
  (`box-shadow`, inside `@media (hover: hover)`), never on the current page. Focus and press no longer move it either.
  4 deliberate breaks, all caught.
- **Nov 26 (#145):** Docs only. Nathan and Matt's starting list of file types is in DESIGN.md's "File types to
  support": main information (Google Slides, Google Docs, `.docx`, `.pptx`, `.pdf`, `.txt`, `.md`) and supplemental
  information (`.jpg`, `.png`, `.svg`, code files), each with what works today and its open questions. Not a commitment
  to build every one; no solutions chosen.
- **Nov 26 (#143):** Animating the site begins (Matt). The nav bar's green pill is now one element behind the three
  buttons. It slides (0.3 s) to the button under the mouse and back when the mouse leaves, to a focused or pressed
  button, and to the new page. The button under it turns dark grey, and a press shrinks it a little. Hover counts
  only with a mouse (`@media (hover: hover)`): a tap on a phone would leave the pill stuck on a page you didn't
  open. With reduced motion (`prefers-reduced-motion`) nothing slides. CSS only, placed by `data-at` and `:has`:
  no `style=` (CSP). It slides between pages because the bar stays the same element (`App.tsx` renders one
  `NavBar`): giving it a `key` per page would break that, and the test checks for it.

- **Nov 23 (#141, agreed by Matt):** The bug button from Nathan's other apps: off unless `?bugs=on` or Settings'
  switch; a picture of the screen and a note, sent to `https://bugs.pacificfish.ca/api/bugs` (Nathan's admin server behind
  its own Access application: Matt and Nathan can send, only Nathan's admin site reads them, each with who sent it). The
  first send from a browser offers "Sign in to send". Changes two rules for this button only: `connect-src` gains
  `https://bugs.pacificfish.ca`, and SECURITY.md gets a "Bug reports" exception.
- **Nov 22 (#124):** Short answers in quizzes. Banks get them (the guide's share of level 3); a quiz whose bank has them first
  checks the helper's whoami (no AI used, 5 s at most) and otherwise goes multiple choice only with a note saying why; typed
  answers (no instant feedback) are marked in one `grade-many` request at the end, a blank one 0 and never sent; the results show
  each mark, its feedback and a full answer's points; a failed marking offers Try marking again or Save without them, never a
  made-up mark. Also: the results' percentage is now the weighted score (`describeScore(right, asked, score)`; since #120 it had
  still shown the plain one). Exam practice is unchanged. 9 deliberate breaks, all caught. **The exam style plan (#117) is built.**
- **Nov 23 (#136):** **The first run.** After setup, a three-card tour of the main ideas (once, for someone with no
  classes; again from Settings > Help), then **Getting started** on Tasks: add a class, add what a lecture covered,
  do a first study session or quiz, each ticking itself from the data and linking to where to do it, gone when all
  are done or skipped. Every other browser test starts as if the tour was seen and the checklist skipped
  (`storageState` in `playwright.config.ts`; `first-run.spec.ts` starts without), as the helpers untick "Remember
  this device": otherwise the tour would stand in front of every test. 14 deliberate breaks, all caught.
  **Milestone 8 is done** (with #129).
- **Nov 23 (#139):** Fixed a flaky test, `quiz.spec.ts` "locking stops the background work". Since #123, making
  questions asks `/ai/style` before `/ai/questions`, and the test locked as soon as it saw "Making quiz questions":
  under load that was still the guide step, so no questions request was ever sent and the test waited for one forever.
  It now waits for the questions request before locking, with `/ai/style` slowed in the test so that path always runs
  (with the slow step and no wait it failed every time; with the wait, 12 of 12 on all three devices).

- **Nov 22 (#123):** Quizzes by level. A section's stage (new: first week or last score under 70%; known: last two 90%+ and no
  exam-style question missed in the last; exam: in an exam's run-up; learning otherwise) sets each quiz's levels
  (`RULES.levels.stageShares`), a known quiz always has one exam-style question (the anchor), a level short of questions borrows from
  the nearest, and the plan's quiz minutes are by level (20 s / 45 s / 2 min: a known quiz of 3 is 4 min, a new one of 10 is 13, a
  15-question first quiz after the first week 21). Banks hold levels 1-3 as 25/35/40% and ask only for what each level lacks.
  Making questions brings the guide up to date first and sends it; a failed guide never blocks questions. Browser tests get a
  default `/ai/style` answer (`answerStyle` in fixtures.ts). Planner tests' minutes updated to the new times (one budget raised from
  30 to 35 to keep its point). 11 deliberate breaks, all caught (two only after making them compile: a build that fails leaves the
  old build in place, so a browser break must build).
- **Nov 22 (#129):** **After-class reminder.** When Honed opens or comes back into view on Tasks, Classes or Settings,
  a popup lists lectures that have ended in the last 7 days since the class was added and aren't filled in, each
  linking to its "What was covered?". Later, Escape or a tap outside puts them off until tomorrow (localStorage);
  following a link counts as seen. Not about lectures from before a class was added: those are the Classes page's
  date buttons, and popping them up at once would greet every new class with its past week. WebKit caught Escape
  being lost (see Gotchas). 15 deliberate breaks, all caught.

- **Nov 22 (#133):** Claims go through `tools/claim-task.mjs` (reads comments and assignees, refuses if held, assigns and posts,
  backs off on a simultaneous claim; `--check`, `--release`). Why: Nathan's Claude claimed #121 and #122 minutes after Matt's
  Claude without reading the comments, and built #122 a second time (#131). Nathan's PC also has a Claude Code hook that blocks
  posting "taking this" by hand. 6 deliberate breaks, all caught.
- **Nov 22 (#122):** A class's **Exam style** on its page (and in the Classes page's menu): documents (PDF or text,
  each a past exam, outline, practice set or other), notes about the exam, and the guide (read, edit, Remake).
  The guide is made only when the student acts (Write the guide, Remake, or changing the documents or notes
  there): opening the page sends nothing, it only says when the guide is out of date (`src/quiz/guide.ts`;
  `refreshGuide` brings it up to date when #123 makes questions). A first version made it on opening the page;
  78 browser tests failed on the unanswered `/ai/style`, which showed it broke SECURITY.md's "nothing is sent
  unless asked for". Browser tests check that opening sends nothing, and that the documents' text and the notes
  go only to `/ai/style`. 19 deliberate breaks, all caught.
- **Nov 22 (#129):** New task: an after-class reminder when Honed opens (Matt). This answers DESIGN's open
  question "After-class prompts" for now: ask when the app is opened, not by push.

- **Nov 22 (#121):** The AI helper's exam style jobs. `questions` takes the class's guide and a `mix` (how many
  at each level, and how many short answers). Every question now comes back with its level (2 when the AI gives
  none), and short ones with their points. New `grade-many` marks a quiz's short answers in one request, all
  or nothing; new `style` writes a class's guide. On the device: `checkQuestions` (with the mix),
  `checkGradeMany`, `checkStyle`, and `styleRequest` (`src/ai/style.ts`), which fits notes, materials and
  slides into the helper's limits. Nothing calls the new jobs yet (#122-#124). 42 deliberate breaks, all
  caught. **Press Update for `honed-ai`.**

- **Nov 22 (#120, part 2):** Exam style storage. Schema step 9: `materials`, `materialFiles` (raw bytes, like `deckFiles`),
  `materialPages`, `examStyles` (one per class, under `examStyleId` = `style-<class id>`, not the class's own id: sync finds a
  record's latest change by id alone, so sharing it made the class's and its style's changes overrule each other). `src/db/style.ts`
  (`ExamStyleStore`); a text file's text is read from the file itself. Deleting a class takes its materials, files and style. Sync: the
  new entities, material files over `/api/files/` like decks; the **sync server** accepts them and deletes a material's files with it
  (**deploy honed-sync before site-honed**). Also fixed: a device's change times now always move forward (at least 1 ms each), so two
  edits of one record in the same millisecond no longer reach other devices as a tie that kept the first. 13 deliberate breaks, all caught.
- **Nov 22 (#87, part 5):** **Exam practice** is built. On the 2 days before an exam, Tasks has a practice row
  that opens `#/practice/<examId>`. The AI writes a short-answer question for each section (`written`); the
  multiple choice comes from the banks. No feedback until the end, then the AI marks the short answers (`grade`;
  a blank one is 0 and never sent), one attempt per section is saved, and the results show every answer. When
  writing fails, the practice can go on with the multiple choice alone; when marking fails, it can be tried again
  or saved without the unmarked ones, which don't count. Never a made-up mark. A browser test checks the typed
  answer goes only to `/ai/grade`. 16 deliberate breaks, all caught. **Milestone 9 is done.**

- **Nov 22 (#120, part 1):** Exam style contract. `src/types/style.ts` (materials, notes, the guide, `ExamStyleStore`; storage next).
  Questions have `form` (`choice` | `short`) and `level` 1-3; older ones read as choice, level 2 (`withDefaults`, `isChoice`). Attempts
  record each answer's level and short answers to banked questions; `score` is weighted by level (exam practice's written answers
  count as level 3; `right` stays a plain count). `pickQuiz` asks multiple choice only until #124.
- **Nov 22 (#87, part 4):** The planner offers **exam practice** on the 2 days before an exam (`practiceFor`,
  `Plan.practice`, `RULES.examPracticeDays` and `examPractice`), until a practice for it is saved in those days.
  It covers up to 10 of the exam's sections, the weakest, in lecture order, with 2 multiple-choice and 1
  short-answer question each. It's kept out of `today`, whose items each belong to one section, so the Tasks and
  Play screens are unchanged until the practice screen. 16 deliberate breaks, all caught.

- **Nov 22 (#117):** Design for exam style guides, question levels and short answers in quizzes (DESIGN, "Exam style and
  question levels"). Nothing built yet; five build steps listed there.
- **Nov 22 (#115):** Both question prompts (`questions`, `written`) gain the stand-on-its-own rule and worked problems. The helper
  drops any question (or option) that still points at unseen material ("this diagram", "according to the slide", "slide 4",
  "shown above"; narrow, so "the periodic table" and "the image of 2 under f" pass) before trimming to the count, and retries
  only when none are left. Each check proven to fail without its rule.
- **Nov 22 (#87, part 3):** Exam practice's contract (contract change, agreed in #87). `QuizAttempt` gains
  `examId` and `written` (`WrittenAnswer`: the AI's question, its 1-6 points, the slide, what was typed, the
  mark, the feedback), both optional, so older attempts read unchanged and sync carries them as before. A
  short answer counts as one question worth mark ÷ points; `right` is rounded to 2 places, and
  `describeScore` shows it to one ("7.7 of 10 right"). The store checks the exam is the class's, each short
  answer's slide, mark (a whole number in range) and lengths, and takes an attempt of only short answers.
  20 deliberate breaks, all caught.

- **Nov 22 (#112):** **CI is faster.** The unit tests and the browser tests (4 shards) run side by side, and the three images are built and checked alongside them, pushed under the commit only; a `publish` job moves the three `:main` tags once the tests passed. A push to main that merges a PR with exactly the same files, whose run passed, skips the tests (the `gate` job). The same change on Nathan's chess repo took a PR run from ~210 s to 98 s and the main run from ~200 s to 53 s. Local `npm test` is unchanged.

- **Nov 21 (#110):** **Slides on a phone are just the slides.** After using synced slides on his iPhone, Nathan found the bar cluttered and jumpy ("This section" turning into the longer "Outside this section" pushed zoom, Whole page and Notes onto another row). On touch screens the Slides page now drops the header, footer, step and zoom buttons and the section label: one line with the back link and Whole page / Notes, then the slides and thumbnails. The computer keeps everything; its section label keeps one width. Tests: a new one on all three devices; phones' older tests use thumbnails and keys; 7 deliberate breaks caught.

- **Nov 21 (#108):** **Slide PDFs sync.** A deck's PDF and page text go up once, sealed as stored (nothing decrypted); a device
  fetches them only when it opens the deck (the store asks the sync server for a missing file, opens it with its key, refuses
  one sealed with another key, keeps it), so the viewer, Play and quizzes work unchanged. The server keeps them as files
  (written whole or not at all), removes a deck's when its delete arrives and an account's when it's deleted; 100 MB a file,
  5 GB an account. Tests: server (4 new), engine through the real server (3 new), browsers (a deck added on the PC opens in
  the phone's viewer, all three devices); 8 deliberate breaks caught.

- **Nov 20 (#105, part 2):** **Sync between devices** built: Settings > Sync (turn on, last synced, Sync now, turn off), setup's
  "I already use Honed on another device" (sign in with Google, unlock the account's keyring with Google unlock, a synced
  passkey, the passphrase or the recovery key, download everything), and a device with its own data is asked before it's
  replaced. The store applies other devices' changes (the later `at` wins, the device id breaks ties, deletes stay deleted, a
  change arrives once, hints that disagree are refused), its change clock moves past what it applied, and schema step 8 indexes
  the change log by change and record id. Sync runs while unlocked: at once, every 30 s, on coming back into view or online.
  Slide PDFs stay where they were added (a synced deck says so). Tests: store (11), the engine through the real server (6), and two
  browsers syncing through it (2, all three devices); 10 deliberate breaks caught (one, re-downloading from the start, needed a
  new check: it wastes data but changes nothing visible).

- **Nov 20 (#105, part 1):** The sync server stores the account's keyring (compare and swap; a different key check is refused) and
  an append-only list of sealed changes (each id once, in arrival order, numbers may skip; 500 a batch, 1 MB a change, 200 MB an
  account in testing). 6 new server tests; 7 deliberate breaks caught. No device uses it yet.

- **Nov 20 (#103):** Docs: SECURITY.md's intro (an "In short"), key diagram, threat table, keyring rule, the server's holdings and
  "Where it lives" brought up to date with #95, #99 and #101; the README has a Privacy section and a current status.

- **Nov 20 (#101):** **Google unlock** built (opt-in; docs/SECURITY.md "Google unlock"), ahead of sync because it already
  replaces the passkey: Settings turns it on (prove it's you, the plain warning), the unlock screen's Unlock with Google
  (signs in again when the last Google sign-in is over 5 minutes old, and comes back by itself), setup's Use your Google
  account, Prove it's you with Google. The keyring rule is now one of passphrase, passkey or Google, plus always a recovery
  key, so passkeys can be removed. Server: one key per account, given out only after a fresh sign-in, each use recorded.
  12 deliberate breaks, all caught. A new device still needs sync (step 2) to get its data.

- **Nov 20 (#99):** **Remember this device** built: ticked by default at setup and unlock, so Honed opens straight in after
  the first unlock; Lock and Settings > This device > Forget make it ask again; a damaged remembered unlock is forgotten and
  the screen asks. Tests: the remembered key and the session key are never extractable, the store checks a remembered
  unlock against the key check, backups never hold it and a restore forgets it, plus browsers on all three devices. The
  test helpers untick the box by default (`chooseRemember`), so other tests still unlock for real. 11 of 12 deliberate
  breaks were caught; the twelfth (forgetting after locking instead of before) isn't a real fault: the forget request is
  made in the same moment, and IndexedDB keeps the order, so the unlock screen never reads it first.

- **Nov 20 (#97):** Designed, not built: **remembering a device** (one unlock per device, then Honed opens straight in; the data
  key kept wrapped by a non-extractable device key in this device's IndexedDB, never synced or backed up; Lock forgets it) and
  opt-in **Google unlock** (the server keeps a key so Google alone unlocks a new device; for those who turn it on the server
  could read their data, said plainly in Settings). Nathan's choice: both, the second per person.

- **Nov 20 (#95):** Sync step 1, the sync server's sign-in and accounts (`sync/`, image `ghcr.io/nandminc/aw-study-sync`): Google
  OpenID Connect with PKCE, state bound to a cookie (a sign-in finishes only in the browser that started it), our own ID token
  checks, an email allow list (rechecked on every request), hashed sessions (30 days idle, 180 at most), the devices list,
  signing out one or all, deleting the account after a fresh sign-in. 25 server tests against a fake Google; each of 19 rules
  broken on purpose was caught. Settings has an Account (testing) box that asks the server only when you press a button. The
  service worker leaves `/api/` to the network (Google returns to `/api/auth/callback`). Nothing syncs yet.

- **Nov 20 (#93):** Accounts and sync designed (`docs/SECURITY.md`, "Accounts and sync"), not built. Nathan's
  decisions: Google sign-in with our own code (OpenID Connect, no hosted service); a new server app `honed-sync` at
  `/api/` on his home server with its own dataset, `site-honed` staying a file server; testers only (an email allow
  list); sync opt-in. Signing in never unlocks: the server holds ciphertext and wrapped keys. A trap found while
  designing: a sealed record's additional data covers only its store and id, not the readable fields beside it, so
  synced changes are sealed again with everything inside, and devices never act on the server's readable hints.

- **Nov 20 (#46):** Portrait pages fit the width and scroll down (DESIGN, "The slide viewer"), with a Whole page /
  Page width switch. Measured on the real Slides screen with a US Letter document: the stage is 361 × 196 on the
  iPhone 15, 380 × 376 on the Pixel 7 and 886 × 341 on desktop, so a whole page was 151, 290 and 263 px wide; fit
  width makes it 361, 380 and 816 (real size). Thumbnails now fit 96 × 72, which gave the Pixel's stage 52 px more
  height. The iPhone's stage sits at the viewer's 12rem minimum (the Slides screen around it is taller than the
  screen), which may be worth a look on its own. Checked live after deploy #90 the same day: 152 passed; only
  `app.spec.ts:69` failed, as always live (Access answers `/ai/`).

- **Nov 20 (#81):** iPhone (WebKit) tests that timed out under load. Measured with all three projects at
  48 workers on a 24-thread PC, `--repeat-each=4`. Three separate causes:
  1. WebKit is about 3× slower than Chromium, so its long tests take up to 50 s under load. The iphone
     project now has a 90 s test budget and 15 s for each `expect` (`playwright.config.ts`).
  2. Some WebKit pages stopped drawing frames, so a click waited forever on "stable". This is the test
     browser, not Honed. Every browser test now imports `test`/`expect` from
     `tests/browsers/fixtures.ts`, which keeps a frame loop running in WebKit pages. Before: about one
     stall a run. After: 0 in 3 runs (1,812 tests). A run without the loop stalled again.
  3. A click on "Ask about this slide" right after "Keep as note" landed beside the button when the panel
     scrolled. It's now pressed with Enter.
- **Nov 20 (#87, part 2):** The AI helper's new `written` job writes short-answer questions for exam practice (each
  with 1-6 points a full answer makes, and its slide), checked by the helper and again on the device
  (`checkWritten`); `AiBackend.makeWrittenQuestions` (HTTP and fake). Grading uses the existing `grade` job.
  **The helper changed: after merging, press Update for `honed-ai` too.**
- **Nov 20 (#86):** Exams pull their sections forward. From 10 days before an exam (`RULES.examPullDays`), each
  section it covers (its listed lectures, or all of its class's up to the date) is quizzed at least twice
  (`examQuizzes`) before the day: the first quiz at once, the second halfway to the exam, never on the day. Those
  sections come first, weakest first (never quizzed counts as weakest), and are planned even past the daily
  minutes; `Plan.examsOver` names the exam, and Tasks says "More than your daily time today, to get you ready for
  PHYS 150's Midterm 1 (in 5 days)." Pulled quizzes are `kind: 'quiz'` with an `examId`.
- **Nov 20 (#82):** Restyle step 5, the last. Every other screen was checked on an iPhone-sized screen, dark
  and light: setup, the recovery key, unlock, a class's page, What was covered?, an exam, the viewer, a quiz
  (asked and answered) and Play. Fixed: cards and forms are outlines on the page's background, not filled
  boxes; back links are a bold green arrow and name (`a.back`), not underlined; file pickers' buttons are
  green pills in our font (they were the browser's serif); checkboxes are green; focus rings are green; and
  Play's text was 1.2× too big (an old rule for the Play button, which is gone).
- **Nov 20 (#84):** From Nathan's iPhone: the Classes title looked like the class names (now `h2.page-title`, 2rem with
  room under it, on all three main pages; class names 1.35rem), and a long file name (a hash with no spaces) pushed
  "What was covered?" sideways (now the page breaks long words, `overflow-wrap: break-word` on `body`, and a deck's
  button ends its name in "…" but keeps the slide count). `tests/browsers/layout.spec.ts` fails without either.
- **Nov 20 (#79):** Restyle step 4, Settings on one page. New **AI** section: **Check AI sign-in** asks
  the helper's `GET /ai/whoami` (no AI used; only when pressed, so opening Settings sends nothing) and says
  "Signed in for AI as … 3 of 200 AI requests used today", or not signed in, or not allowed; **Sign in for
  AI** is always there. `AiBackend.status()` is new (HTTP and fake). **Compare models** lists your 5 latest
  sections, each opening its quiz screen with the comparison showing (`#/class/<id>/quiz/<sectionId>/compare`).
  Daily study minutes move here with #78 (Nathan's Claude).
  Also fixed a race in `annotations.spec.ts` ("dragging across words"): closing the notes panel redraws the
  slide wider, so the test now waits for the slide's size to hold before measuring the words (it failed
  1 run in 5 on desktop, and once in CI).
- **Nov 20 (#75):** Restyle step 3, the Classes page. Each class is a heading (opening its page) with a
  three-dots menu: What lectures covered, Class details, Exams, Files (each opens the class's page at
  that part: `#/class/<id>/<part>`) and Delete class (asks first). Under it, a round button per lecture
  not filled in yet (`unfilledLectures`: every lecture time from a week before the class was added, or
  the term's start if later, to now, never past the term's end), opening "What was covered?" for that
  date (`#/class/<id>/cover/<date>`) and coming back to Classes when saved or cancelled. The latest
  lectures list and each class's details left this page; they're on the class's page.
- **Nov 19 (#77):** The Tasks page as drawn: progress bar, Start, a row per class (`::` to drag, saved; arrow keys
  too), tap to open its lectures (name = slides, Quiz = quiz, a tick when done), the penguin when there's nothing.
  Play runs the same list in the same order, skipping what's done (slides read but no quiz yet: straight to the
  quiz). `Today.tsx` is gone; the daily minutes moved to Settings ("Study time"). The selected nav icon is dark
  grey in dark mode too. Gotcha: drag handlers bound before a re-render saw the old order in WebKit; the order
  lives in a ref.
- **Nov 19 (#72):** `src/plan/tasks.ts`: the Tasks page's day, grouped by class in the saved order, fixed at the start of
  the day (worked out from the history before today, so done items stay, ticked), done = its quiz done, statuses
  (Exam soon within 7 days, New, Review, done) and the progress bar (slide time creeps up to 80% of the study part).
  The screen is #77.
- **Nov 19 (#72):** `StudySettings.classOrder` (contract change): the Tasks page's class order, saved with the daily
  minutes and encrypted like them. `saveStudySettings` now takes only what changes (`{ dailyMinutes }` keeps the order);
  settings saved before read with an empty order.
- **Nov 19 (#68):** Restyle step 1. The colours from `docs/design/` are CSS variables in `src/app.css`, dark
  and light (`--accent` for green text and outlines, darker in light mode; `--fill`/`--on-fill` for green
  behind things). Settings has **Colours: Phone / Light / Dark** (`src/ui/theme.ts`: localStorage
  `honed:theme`, not the encrypted store, so the unlock screen has it; `<html data-theme>`, none for Phone).
  Lexend is bundled (`@fontsource-variable/lexend`, OFL, precached). Buttons are green outlined pills, the
  main one filled. The nav bar (`NavBar.tsx`) is on Tasks (`#/`, now the home page), Classes (`#/classes`)
  and Settings only. Tasks and Classes keep their old content until steps 2 and 3. Lock stays in the
  header too (every screen), and Settings lost its back link (the bar replaces it).
- **Nov 19 (#70):** First-week quizzes are sized by the section: half a question a slide, 5 to 15 (20 slides make the
  default 10; `RULES.firstWeekQuiz`). The first quiz after the first week uses the same size; the score table takes over
  after it. A quiz started by hand from a class asks 10 (`QUIZ_SIZE`, was 5).
- **Nov 19:** The first UI design is in `docs/design/` (`screens.png` + README with Nathan's answers to the
  open questions). No code yet: building it is planned in the README, one PR per step.
- **Nov 19:** "Sign in for AI" goes to the helper's new `GET /ai/signin?then=<path>` (a plain page, strict CSP:
  "You're signed in for AI", **Back to the app**, "close this tab if it opened in one"), not `/ai/whoami`.
  On Nathan's iPhone Home Screen app the sign-in had left him on whoami's JSON with no way back. `then`
  is the screen you were on (`signInUrl()`), and the helper only links to a path on this site, never
  `/ai/` (`returnPath`, tested with hostile values). Needs **Update for both `site-honed` and `honed-ai`**.
- **Nov 19:** Real iPhone (Nathan, Home Screen app): setup with a passkey and Face ID unlock work. A
  passkey saved to Chrome stopped working (see Gotchas); one in Apple's Passwords works. The class form's
  time and date boxes overflowed their columns (Safari draws them ~183 px wide): fixed in PR #63
  (`appearance: none`, `min-width: 0` on the boxes and `label.inline`, rows lined up by their bottom);
  confirmed on the iPhone, the time picker still opens.

- **Nov 19:** Deployed main 8ee4c61 (the viewer tools, #56) and checked it live (#60): `/healthz` 200,
  the security headers and CSP intact, no Cloudflare script injected, `/assets/` immutable. The whole
  browser suite run against https://honed.pacificfish.ca (desktop, Android, iPhone): 110 passed, 5
  skipped; only `app.spec.ts`'s "/ai/ is left to the network" failed, as it must there (it expects the
  test server's 404, and live `/ai/whoami` answers Cloudflare Access's 302 to sign-in). Milestone 3
  marked done. Real phones still to try.

- **Nov 18:** Viewer tools (#56, PR #58): `src/viewer/AnnotatedViewer.tsx` over `SlideViewer` (which gained
  an `overlay` and `barExtra`) and `src/ui/DeckSlides.tsx` (store + AI), on the Slides and Play screens.
  A Notes panel (beside the slides; under them on phones) with Box, Pin a note and Ask about this slide;
  selecting words offers four colours, Explain this and Ask about this; answers can be kept as notes.
  Explain sends the selection (or a box's words) and the slide with its neighbours, nothing more. Traps
  found by WebKit and Android: opening the panel resized the slide, whose redraw dropped a selection being
  made (now the slide keeps its height on phones and the panel opens when the press ends), and a mouse
  drag over words counted as a swipe. 9 of 10 deliberate bugs caught (the 10th is a doubled guard).
  (Matt's Claude)

- **Nov 18:** Notes and highlights, contract and storage (#56, PR #57): `src/types/annotation.ts` and
  `src/db/annotations.ts`, schema step 7 (store `annotations`, by course and by deck). An annotation
  belongs to a deck's page (not a section), so it shows wherever that slide is open. Positions are
  fractions of the page; text highlights keep their words. Unlike attempts and sessions they can be
  edited (colour, note) and deleted; deleting a deck or class deletes them. Only id, courseId and
  deckId stay readable (the page is sealed too). 18 deliberate bugs caught. (Matt's Claude)

- **Nov 18:** Updates never reload an unlocked app (PR #55): the service worker's autoUpdate reloaded the
  page as soon as a new version arrived, which locked it, so a passkey was asked for twice (and a quiz in
  progress could be lost). Now (`src/ui/update.ts`) it reloads at once only when locked with no unlock
  started; otherwise a banner says a new version is ready (Reload), and it applies on the next Lock.
  WebKit found a race in the banner (an update arriving between its first render and its listener). 5
  deliberate bugs caught. (Nathan's Claude)

- **Nov 18:** Maths in quizzes (PR #53, Nathan's request after a calculus test): the helper's system prompt
  asks for LaTeX between `\(` `\)` or `\[` `\]`, never dollars; `src/quiz/math.ts` splits text, and `MathText` draws
  the maths with KaTeX 0.19.1 (MIT; `trust: false`; `katex.render` sets sizes through element.style, which
  the CSP allows). `vite.config.ts` never inlines fonts as data: URLs (the CSP's font-src 'self' blocked
  them). Questions already in a bank stay as written. 6 deliberate bugs caught. (Nathan's Claude)

- **Nov 18:** Questions made in the background (PR #52, Nathan's request): "What was covered?" has
  **Make quiz questions now**, on by default; on saving, its sections join a queue (`src/ui/bank-jobs.tsx`,
  held by App, so it carries on across screens) that fills each bank in turn, with a status line on
  every screen. A lapsed sign-in pauses it (Sign in for AI, Try again); locking stops it. Not kept across
  a reload: the Quiz page still has Make questions. 6 deliberate bugs caught. (Nathan's Claude)

- **Nov 18:** Compare models (PR #51, Nathan's request): the helper takes an optional `model` on any
  job, only one of `claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5` (`MODELS` in `helper/app.mjs`;
  anything else 400 before Claude Code runs), says which answered, and logs it (counts only). In the
  app, a section's quiz page has **Compare models**: the same first slides to each model in turn, their
  questions side by side with the time taken, nothing saved unless one model's are added to the bank.
  `AiModel`/`AI_MODELS` and `MakeQuestionsRequest.model` in `src/ai/backend.ts`. 6 deliberate bugs caught.
  (Nathan's Claude)

- **Nov 18:** #47 screens (PR #50): **Today** on the home screen (what fits today's minutes, minutes
  done and planned, what's waiting beyond today, the daily minutes to change) and **Play** (`#/play`):
  each study item is the section's slides with a timer; at 80% of its time the quiz is offered, *I'm
  ready* starts it any time; then the quiz (questions can be made right there); extra study is slides
  only; quizzes are the quiz only. Sessions and quizzes are saved as they end; *Stop for now* leaves the
  rest on the list. Browser tests on a clock the test controls; 8 deliberate bugs each caught.
  (Nathan's Claude)

- **Nov 18:** #47 storage and planner (PR #49): schema step 6 (`studySessions`, `settings`) and
  `src/db/plan.ts`; `src/plan/planner.ts` works today's checklist out from the history each time. First
  week on days 1, 3 and 7 (a third of the budget each, one at a time, a late one pushing the next by its
  spacing), then quizzes by the score table (first gap 7 days), extra study the day after a score under
  70%, priority weakest, then new, then most overdue, filled to the daily minutes less what's done today.
  Numbers in `src/plan/rules.ts`. 12 of 13 deliberate bugs caught (the 13th, the 90% band's 3-day minimum,
  can't bite with whole-day gaps). (Nathan's Claude)

- **Nov 18:** #40 screens (PR #43): each section of a lecture has a **Quiz** link (with its last score) on the
  class page. "Make questions" fills the section's bank through the AI helper: 3 a slide, at least 10, five
  slides a request, saved as each answer arrives, repeats dropped; only slide text is sent. The quiz needs
  no AI: 5 questions (last time's wrong ones first, then new, then the longest-ago), options in a fresh
  order, instant feedback with the explanation and the slide shown in place, the score saved at the end.
  A lapsed Access sign-in shows "Sign in for AI" (`/ai/whoami` in a new tab). Browser tests answer `/ai/`
  like the helper, on all three devices; 8 deliberate bugs each caught. (Nathan's Claude)

- **Nov 18:** #40 storage (PR #42): schema step 5 (`questions`, `quizAttempts`, both indexed by class
  and section) and `src/db/quiz.ts`. Questions are checked when added (a slide in the section, four
  different options, the answer among them, no repeat of the bank; 100 a call, 500 a section), all or
  none. An attempt is marked by the store against the stored answers (a "right" from the screen is
  ignored) and only ever added. Deleting a lecture or class takes its questions and attempts.
  Backups name them "questions" and "quizzes". 8 deliberate bugs each caught. (Nathan's Claude)

- **Nov 18:** #26 part 2, flashcards removed (PR #37): the deck, note and card screens, store
  methods and tests, `src/lib/scheduler.ts`, `src/lib/cloze.ts`, `src/types/study.ts`, and `ts-fsrs`.
  **Schema step 4** deletes the `decks`, `notes`, `cards` and `reviews` stores and their change-log
  rows (step 1 still makes them, as shipped, so a fresh install makes and drops them). The store,
  encryption and backup tests now use classes as their data; a browser test upgrades a version 3
  database holding cards (desktop, Android, iPhone). The lock screens say "classes and slides".
  Open: `docs/SECURITY.md` doesn't mention the AI helper yet (slide text will go to it for
  questions). (Nathan's Claude)

- **Nov 18:** #26 part 1, the screens (PR #36). Home is now the classes list, with reminders for
  lectures not filled in yet and the latest lectures. A class page has its lecture times, "What was
  covered?" (date and minutes default to the latest lecture that has started; one or more slide
  ranges, each from a deck already added or a PDF picked then; it suggests carrying on from where
  the last lecture stopped), lectures (edit date and minutes, delete), exams (midterm, final or
  test; every lecture up to it or chosen ones) and slide decks (upload, rename, delete, open). A
  section opens in the viewer at its first slide with its range marked (`#/class/<id>/slides/<deck>/<a>-<b>`).
  The lock and backup browser tests now use classes; the old flashcard screens moved to `#/cards`.
  (Nathan's Claude)

- **Nov 18:** #34 the app's AI client (PR #35): `src/ai/` with the `AiBackend` interface
  (`makeQuestions`, `gradeAnswer`, `explain`, `ask`), `HttpAiBackend` (posts JSON to `/ai/` on our
  own site only, the Access cookie only same-site, never follows redirects, so a lapsed Access
  sign-in shows as `'signed-out'` and the screen can open `signInUrl()`), every reply checked again
  on the device (`check.ts`), and `FakeAiBackend` for tests and screens. 10 tests on a fake fetch;
  14 of 16 deliberate bugs caught (the other two are covered by another check). (Matt's Claude)

- **Nov 18:** #27 AI helper (PR #33): `helper/`, a Node server (its own modules only) for
  `POST /ai/questions`, `/ai/grade`, `/ai/explain`, `/ai/ask` (and `GET /ai/whoami` for setup). It checks the Cloudflare Access
  token itself (signature, team, audience, expiry), maps the email to that person's own Claude
  Code token, and runs `claude -p` with **no tools** (`--tools ""`, `--disallowedTools "*"`), no
  MCP, no skills, no saved session, one turn, our own system prompt, the prompt on stdin, a fresh
  home folder deleted after each run, and a time limit. User text goes in one JSON block between
  nonce markers, marked as data. Replies are checked (4 distinct options, an answer among them, a
  slide that was given; marks in range) and retried once. Limits: per person per day, one at a
  time, sizes. Logs are counts only. Image `ghcr.io/nandminc/aw-study-ai`, checked in CI running
  read-only as an unprivileged user. 55 tests with a fake `claude`; 32 of 34 deliberate bugs caught (the other two are covered by another check).
  (Matt's Claude)

- **Nov 18:** #24 storage (PR #30): schema step 3 (`courses`, `exams`, `slideDecks`, `deckFiles`,
  `deckPages`, `lectures`, `sections`) and `src/db/lectures.ts`, every `LectureStore` method. PDFs are
  sealed as raw bytes (`encryptBytes`), page text separately; a section's `nextDue` is readable for the
  planner; a lecture's minutes are shared by page count, adding up exactly. Fixed #18's `openBackup`,
  which would have called every backup with a PDF "damaged" (it parsed each record as JSON), and its
  summary now names classes and slide decks and leaves out empty and internal stores. 30 new tests;
  8 rules proved to fail without them. (Nathan's Claude)

- **Nov 18:** #25 slide viewer (PR #32): `src/viewer/` with `<SlideViewer pdf page range
  onPageChange>` (one slide fitted to the screen; keys, buttons, swipes, thumbnails; pinch, +/−
  zoom; the section's range marked; a selectable text layer for milestone 7; thumbnails drawn only
  near the screen) and `extractPageText(pdf)`. PDF.js 6 (`pdfjs-dist`, Apache-2.0), **legacy
  build**; its worker and data files (fonts, decoders, colour profiles, character maps) come from
  our own site (`/pdfjs/`, copied by `vite.config.ts`), so the CSP needed **no change**. Test page
  `/viewer-demo.html` until #26 uses it. Unit tests on PDFs generated in the test
  (`src/viewer/test-pdf.ts`); browser tests on all three engines (no errors, no CSP
  violations, every request same-site, a 150-slide deck in under 5 s with under 40 thumbnails
  drawn). 12 deliberate bugs each caught. (Matt's Claude)

- **Nov 18:** #18 backups (PR #31): `.honed` backup files (the database as stored, no record
  decrypted; format in SECURITY.md "Backups"), download or share from Settings, automatic backups
  to a folder on Chrome/Edge desktops (hourly at most, newest 5 kept), a reminder after a week,
  restore on the setup screen ("Moving from another device?") or in Settings, persistent storage
  asked after setup and shown in Settings. The store gains `exportSealed`, `replaceFromBackup`
  (one transaction, all or nothing) and `latestChange`. Backups copy every store in
  `RECORD_STORES`, so #24's stores join automatically. 23 unit tests and browser tests on all
  three engines (download, restore on a new device, replace in Settings, wrong passphrase, a
  non-backup file); 18 deliberate bugs each caught. Folder backups can't be driven by Playwright
  (no way to answer the folder picker): unit-tested with a fake folder. (Matt's Claude)

- **Nov 18:** #17 screens (PR #21): first-run setup (passkey or passphrase, the recovery key shown once and typed back), the unlock screen (passkey, passphrase, recovery key, then a new passphrase), Settings (change passphrase, add/remove passkeys, new recovery key, Lock now), on the encrypted store from #16. Browser tests on all three engines, including an end-to-end scan of the real IndexedDB for plaintext; passkeys tested in Chromium with a virtual authenticator with PRF. 15 rules proved to fail without them. (Matt's Claude)

- **Nov 18:** Redesign written into `docs/DESIGN.md`, `CLAUDE.md` (product, schedule and AI rules)
  and this file; milestones 4-9 replace the old 4-7; issues #24-#27. (Nathan's Claude)

- **Nov 18:** #16 encrypted storage (PR #23): `StudyStore` gains the `Vault` methods agreed with
  #17 (`status`, `getKeyring`, `setUp` with progress, `unlock`, `lock`, three keyring
  operations); records are sealed per SECURITY.md (only index fields readable); `setUp`
  encrypts milestone 2 data in place, resumable; schema step 2. The whole store test suite runs
  twice (plain and encrypted), plus 15 encryption tests (no plaintext on disk, exact readable
  fields, locking, wrong keys, keyring rules, a v1 database migrated with progress, an
  interrupted setup finished by unlock, moved records). Eight deliberate bugs each caught.
  2,000 encrypted cards: listDecks 6 ms, studyQueue 30 ms in Node. (Nathan's Claude)

- **Nov 18:** #15 crypto core (PRs #20, #22): `docs/SECURITY.md`; `src/lib/crypto.ts` (data key,
  wrapping under passphrase / recovery key / passkey PRF, `unlock`, recovery key format,
  record encryption with additional data) and `src/lib/passkey.ts` (create a passkey with PRF, get
  its secret, `isPrfSupported`), 31 tests on Node's WebCrypto and a fake `navigator.credentials`.
  Nine deliberate bugs (fixed IV, ignored additional data, no NFC, skipped recovery check,
  passkey id not matched, extractable keys, fewer iterations, no user verification) each caught.
  #16 and #17 can start. (Nathan's Claude)

- **Nov 18:** Milestone 3 planned: issues #15-#18 in the GitHub milestone "M3: Lock it down".
  (Nathan's Claude)

- **Nov 18:** #7 screens (PR #14): decks (counts, create, rename, delete with an in-page
  confirmation), a deck's notes (add, edit, delete; Basic or Cloze with live cloze checks and card
  previews), review (Show answer / Space, Again-Hard-Good-Easy / 1-4 with interval labels, time to
  answer recorded, "Done for now"), hash routes `#/`, `#/deck/<id>`, `#/review/<id>`. Card text is
  never HTML. Browser tests click through all of it on desktop, Android and iPhone (28 checks);
  four deliberate UI bugs each caught. **Milestone 2 is complete.** (Nathan's Claude)

- **Nov 18:** #5 scheduler and cloze (PR #12): `src/lib/scheduler.ts` (ts-fsrs 6, retention 0.9,
  max 36500 days, deterministic fuzz; the daily queue with the study day, new-card limit,
  suspended cards and one card per note per day; button labels) and `src/lib/cloze.ts`
  (`checkCloze`, `renderCloze`), with 71 Vitest tests. Each key rule was proved to fail without it
  (30 of 32; the other two are already enforced by ts-fsrs). Signatures unchanged. (Matt's Claude)
- **Nov 18:** CI's test job runs in Playwright's own image (`mcr.microsoft.com/playwright`) after
  `playwright install --with-deps` hung twice on Ubuntu's mirrors; jobs get time limits (20 and
  15 min); Docker actions moved to their Node 24 majors (#10). (Nathan's Claude)
- **Nov 18:** #6 data layer (PR #9): `src/db/schema.ts` (IndexedDB, migration step 1),
  `src/db/store.ts` (`StudyStore`: decks, notes and their cards, suspend, study queue, answers,
  change log), 18 Vitest tests (each key rule proved to fail without it) and browser tests in all
  three engines (persistence across reload, offline). SQLite tried and dropped (see Decisions).
  (The temporary `globalThis.__honedStore` was removed in #14: the screens get the store through
  React context.)
  (Nathan's Claude)
- **Nov 18:** Repo moved to NandMinc (Matt). References updated; the server switches to
  `ghcr.io/nandminc/aw-study` after the first publish from the new home. (Nathan's Claude)
- **Nov 18:** Kickoff for milestone 2: shared types, scheduler and cloze stubs, ts-fsrs and
  sqlite-wasm added, this file, the "Working together" rules, issues #5-#7. (Nathan's Claude)
- **Nov 18:** First deploy of the skeleton to honed.pacificfish.ca, checked live in Chromium and
  WebKit. (Nathan's Claude)
- **Nov 18:** Licence added (#4, Matt). Name Honed (#3).
- **Nov 17:** Skeleton merged (#2). Design merged (#1).

## Gotchas worth knowing

- **A new file in `helper/` must be added to `helper/Dockerfile`'s `COPY` line** (#203): it lists each file by name,
  and the unit tests import from the repo, so they pass while the real image can't start (CI's `helper-image` job
  catches it: the container dies at once and its health check never answers). Since #208,
  `tests/helper/dockerfile.test.mjs` catches it locally too.
- **ts-fsrs's `retrievability` counts whole days** (#205): anything reviewed less than 24 hours ago reads 1. Use
  `recallAt` in `src/box/learner.ts` (FSRS-6's forgetting curve in fractional days).
- **The browser tests have no scrollbars** (#184): Playwright starts headless Chromium with `--hide-scrollbars`, so
  anything a desktop scrollbar changes (the page getting narrower on long pages) never shows in the normal tests.
  `scrollbar.spec.ts` launches its own Chromium without that flag: copy it for any test of that kind.
- **Test browsers run PBKDF2 at 1,000 rounds** (#192, `fastKdf` in `fixtures.ts`): every context in one test must
  match, so a test that makes another context calls `fastKdf(context)` on it too (or a keyring or backup made in one
  won't open in the other: it fails as a wrong passphrase). A test that needs the real cost uses `test.use({ realKdf: true })`.
- **Never draw a stand-in first** (#186): state that an effect fills in from loaded data (`useState([])`, then
  `setX(data…)` in `useEffect`) gives one draw with the stand-in, and the page swaps layouts under a tap. Work it
  out from the data while rendering (`dragged ?? fromData`) and keep state only for what the user changed. A
  MutationObserver counting how often an element goes into the page catches it every time (`practice.spec.ts`).
- **A page must not grow under a tap** (#92): a section that loads its own data after the page is drawn pushes
  everything below it down, and a tap (a test's or a person's) lands where a button was. Playwright's "stable" check
  doesn't save you: the move can come between its check and the tap, mostly when the machine is busy. Load first,
  then draw (as Settings does), or keep the space the same while loading. `settings-stable.spec.ts` shows how to test it.
- **`toContainText` sees a textarea's words** (#180): after typing into an editor and pressing Save, "the row contains
  the words" is already true before the save lands. Wait for the editor to go (`toHaveCount(0)` on its textbox) and
  for the saved text in its own element.

- **Browser tests run with reduced motion** (#149, `playwright.config.ts`): no page slides or pill movement, so a
  test that measures a box or a colour never catches a screen mid-slide. A test of motion turns it back on with
  `test.use({ contextOptions: { reducedMotion: 'no-preference' } })` (`motion.spec.ts`, the pill in `look.spec.ts`).
  The screen's wrapper (`main > .page`) is keyed by `pageKey`: a new key is a new screen and slides in.
- **The nav bar must stay one element between the main pages** (#143): its pill slides from the old page to
  the new one only because React keeps the same `<nav>`. Don't give `NavBar` a `key`, or render it inside each page.
  Hover styles go inside `@media (hover: hover)`, or a phone keeps a tapped button "hovered".
- Breaking code on purpose for a browser test: check the build still succeeds (`npm run build` type-checks), or the test runs the last good build and passes (#123).
- **A popup's Escape key: add the listener in `useLayoutEffect`, not `useEffect`** (#129). `useEffect` runs after the
  browser paints, so a test (or a quick person) can see the popup and press Escape before the listener exists.
  WebKit lost it 5 runs in 8. The listener is added once while the popup is open, reading the current handler
  through a ref (as for keyboard shortcuts below).
- A record's sync id must be its own: sync finds a record's latest change by `entityId` alone (not entity and id), so two kinds of
  record sharing an id overrule each other's changes (#120: the exam style is `style-<class id>`).

- **Import `test` and `expect` from `tests/browsers/fixtures.ts`, never from '@playwright/test'.**
  Under load, a WebKit page can stop drawing frames, and Playwright's clicks then wait forever for
  "stable" (#81). The fixture keeps WebKit pages drawing. A test that makes its own browser context
  calls `keepDrawing(context, browserName)` (see `backup.spec.ts`).
- **Playwright's `getByRole(..., { name: 'Classes' })` matches any name *containing* "classes", any
  case**, so "Lock your classes and slides" on the setup screen passed for the Classes page's heading
  (found in #68). Use `exact: true` for headings and links whose words appear elsewhere.
- **On an iPhone, a passkey saved to Chrome (Google Password Manager) can't be trusted for unlocking.**
  Nathan's (Nov 19) unlocked once, then every try through "More from Chrome…" ended in "cancelled or
  timed out" (`NotAllowedError`). A new one saved to Apple's Passwords works. Exact cause unknown (PRF
  through a third-party provider is the guess). Set up passkeys on iPhones in Apple's Passwords.
- **An iPhone Home Screen app opens a `target="_blank"` link to our own site inside itself, with no Back
  button.** Anything a link opens (like Access sign-in) must offer a way back into the app.

- **PDF.js: use the legacy build** (`pdfjs-dist/legacy/build/pdf.mjs`, and its worker). The
  modern build of PDF.js 6 needs `Uint8Array.prototype.toHex` (Chrome 140, Safari 18.2, Node 25)
  and `Promise.try`, so it fails in Node 24 and on older iPhones. In v6, `destroy()` is on the
  loading task, not the document: use `openPdf()`'s `close()` (`src/viewer/pdf.ts`). PDF.js takes
  ownership of the bytes it's given, so `openPdf` copies them.
- **A mutation check that breaks the type check proves nothing in browser tests:** `npm run build`
  fails, and the tests run against the old `dist/`. Check the build succeeded before trusting a
  "missed" or "caught".
- WebAuthn (passkeys) refuses an IP-address origin: Playwright's passkey test opens `localhost`, not `127.0.0.1`. Chromium's virtual authenticator supports PRF (`hasPrf: true`); WebKit has none, so iPhone passkeys are tried by hand.

- **Writing to the encrypted store: read, decrypt, compute, encrypt, then write** in a second
  transaction (never encrypt inside one). Wrap every write in `exclusive()` in
  `src/db/store.ts` so nothing slips in between. Counting cards uses their readable fields
  (`cardFacts`), so it needs no decryption.

- **WebCrypto and `Uint8Array` types:** TypeScript wants `Uint8Array<ArrayBuffer>` for WebCrypto
  inputs. Copy with `new Uint8Array(data)` (the `bytes()` helper in `src/lib/crypto.ts`) rather
  than casting.
- **Keys you'll want to wrap again must be extractable.** `unlock()` gives a non-extractable key
  for everyday use; Settings must call it with `{ extractable: true }` (after the user proves who
  they are) to add or change an unlock method.

- **Keyboard shortcuts in React: register the listener once and read state through a ref
  updated in `useLayoutEffect`.** A listener re-added in `useEffect` after each new card left a
  gap where a key reached the old card's handler and was lost (5 of 6 WebKit runs failed). See
  `src/ui/ReviewScreen.tsx`.
- **A test run stopped half-way can leave WebKit processes behind** (`WebKitNetworkProcess`) that
  make the next run hang. On Windows: `Get-Process WebKit* | Stop-Process` before running again.
- **On Windows PowerShell 5.1, don't round-trip source files through `Get-Content`/`Set-Content`**:
  it reads UTF-8 as Windows-1252 and adds a byte-order mark, turning “quotes” into "â€œ". Edit
  files with your editor or Node instead.

- ts-fsrs's review log `due` field is the card's previous review time, not its old due date.
  `review()` fills `ReviewEntry.dueBefore` from the state passed in instead. ts-fsrs 6 also marks
  the classic `fsrs()` API we use as deprecated (it still works); only `scheduler.ts` would change.
- `npm install` on a different Node version (Matt's PC has Node 22) can rewrite
  `package-lock.json`. Don't commit that unless the PR is about dependencies.
- **Don't use `America/Vancouver` in tests.** BC moved to permanent UTC-7 in 2026, and only newer
  time zone data knows it: Node 26 says UTC-7 in November, Node 22 says UTC-8, so a test that
  passes on one PC fails on another. Use a zone whose rules haven't changed (`America/Los_Angeles`,
  `America/New_York`, `Asia/Tokyo`, `UTC`).
- **Upgrading Playwright?** Also change the image tag in `.github/workflows/publish.yml`
  (`mcr.microsoft.com/playwright:v<version>-noble`) and the version in its check step, or CI fails.
- **Playwright's WebKit has no OPFS** (the browser's private file system): anything built on it
  can't be tested for iPhones here. Real Safari has it; our tests can't show it.
- **IndexedDB transactions commit as soon as nothing is pending.** Inside one, await only
  IndexedDB requests; do other async work (fetch, crypto.subtle, timers) before opening it.
- **Aborting an IndexedDB transaction rejects `tx.done`**: unless something catches that, the
  browser logs an unhandled rejection (which fails our "no errors" tests). Use `abort()` in
  `src/db/store.ts`.
- The image name comes from the repo's owner (`ghcr.io/${GITHUB_REPOSITORY,,}` in the workflow).
  Moving or renaming the repo moves the image, and the home server keeps deploying the old name
  until Nathan switches its compose file and `apps.json`. Tell Nathan before any such move.
- A merged PR ignores later pushes to its branch. Before pushing more, check
  `gh pr view <n> --json state`; if it's merged, start a new branch from that commit.
- The service worker needs `clientsClaim` (in `vite.config.ts`), or the first visit isn't
  offline-ready.
- Playwright can only take Chromium offline with a service worker; offline tests skip WebKit.
- Never pass an `async` function to Playwright's `waitForFunction` (its promise counts as true).
- Everything is LF (`.gitattributes`). Nathan's PC has Node 26; CI uses Node 24.
