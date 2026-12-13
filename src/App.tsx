import { useEffect, useState } from 'react';
import { clearWork, onWorkSettled } from './ui/ai-work';
import { BackupWatcher } from './backup/BackupWatcher';
import { APP_NAME } from './brand';
import type { StudyStore } from './db/store';
import { ClassesScreen } from './ui/ClassesScreen';
import { ClassScreen } from './ui/ClassScreen';
import { VaultContext } from './ui/lock-parts';
import { mainPage, NavBar } from './ui/NavBar';
import { pageKey, pageMotion, type PageMotion } from './ui/page-motion';
import { QuizScreen } from './ui/QuizScreen';
import { ExamScreen } from './ui/ExamScreen';
import { DebugScreen, DeveloperScreen } from './ui/DeveloperScreen';
import { go, href, useRoute, type Route } from './ui/route';
import { SettingsScreen } from './ui/SettingsScreen';
import { SetupScreen } from './ui/SetupScreen';
import { StoreContext } from './ui/store-context';
import { UnlockScreen } from './ui/UnlockScreen';
import { isUpdateReady, onUpdateChange, setActivity } from './ui/update';
import { GOOGLE_SETUP_RETURN, GOOGLE_UNLOCK_RETURN, JOIN_RETURN } from './sync/client';
import { SyncRunner } from './sync/SyncRunner';
import { WorkRunner } from './ai/WorkRunner';
import type { Vault, VaultStatus } from './ui/vault';

// The page frame: the name (back to the class list, the home page) and Lock, the current screen, a footer with
// whether the app is ready to work offline, and on the main pages (Classes, Settings) the nav bar. Until the app is
// unlocked, the only screen is setup (first run) or unlock. The screens (#209): the class list, a class with its
// files, and its quiz.
export default function App({ store, vault }: { store: StudyStore; vault: Vault }) {
  const route = useRoute();
  // Bumped when another device's changes arrive (#105) or AI work settles, so the pages that list things load again
  const [dataVersion, setDataVersion] = useState(0);
  const [status, setStatus] = useState<VaultStatus>(() => vault.status());
  const refresh = () => setStatus(vault.status());
  // AI work started from a screen (src/ui/ai-work.ts) changes what the pages show when it settles
  useEffect(() => onWorkSettled(() => setDataVersion((v) => v + 1)), []);
  // A new version waits while you're setting up or unlocked (src/ui/update.ts), and applies on locking
  useEffect(() => setActivity(status === 'unlocked' ? 'unlocked' : status === 'new' ? 'unlocking' : 'locked'), [status]);
  // Back from a Google sign-in for unlocking or setting up (#101): once open, on to the class list
  useEffect(() => {
    if (status === 'unlocked' && [GOOGLE_UNLOCK_RETURN, GOOGLE_SETUP_RETURN, JOIN_RETURN].some((r) => window.location.hash === r.slice(1))) {
      go({ name: 'classes' });
    }
  }, [status]);
  // Lock also forgets this device's remembered unlock (#99), so the next open asks again. Forgotten
  // first: the unlock screen tries a remembered unlock as soon as it appears.
  const lock = async () => {
    await vault.forget().catch(() => {});
    vault.lock();
    clearWork();
    refresh();
    go({ name: 'classes' });
  };
  const page = status === 'unlocked' ? mainPage(route) : null;
  const motion = usePageMotion(route, status === 'unlocked');

  return (
    <VaultContext value={vault}>
      <StoreContext value={store}>
        <header className="top">
          <h1>
            <a href={href({ name: 'classes' })}>{APP_NAME}</a>
          </h1>
          {status === 'unlocked' && (
            <button type="button" onClick={() => void lock()}>
              Lock
            </button>
          )}
        </header>
        <main className="app">
          {status === 'new' && <SetupScreen onDone={refresh} />}
          {status === 'locked' && <UnlockScreen onUnlocked={refresh} />}
          {status === 'unlocked' && <BackupWatcher store={store} />}
          {status === 'unlocked' && <UpdateBanner />}
          {status === 'unlocked' && <SyncRunner onChanged={() => setDataVersion((v) => v + 1)} />}
          {status === 'unlocked' && <WorkRunner onFiled={() => setDataVersion((v) => v + 1)} />}
          {status === 'unlocked' && (
            // A new screen slides in from where it comes from (#149); the header, footer and nav bar stay put
            <div key={pageKey(route)} className={motion ? `page page-${motion}` : 'page'} data-motion={motion ?? undefined}>
              <Screen route={route} onLock={lock} dataVersion={dataVersion} onReplaced={() => setDataVersion((v) => v + 1)} />
            </div>
          )}
        </main>
        <Footer nav={page !== null} />
        {page && <NavBar current={page} />}
      </StoreContext>
    </VaultContext>
  );
}

/** How the current screen came in (#149): from the last screen shown while unlocked; none at first, or after unlocking. */
function usePageMotion(route: Route, unlocked: boolean): PageMotion | null {
  const [last, setLast] = useState<{ route: Route; motion: PageMotion | null; unlocked: boolean }>({ route, motion: null, unlocked });
  if (last.unlocked !== unlocked) {
    setLast({ route, motion: null, unlocked });
    return null;
  }
  if (pageKey(last.route) !== pageKey(route)) {
    const motion = pageMotion(last.route, route);
    setLast({ route, motion, unlocked });
    return motion;
  }
  return last.motion;
}

function Screen({
  route,
  onLock,
  dataVersion,
  onReplaced,
}: {
  route: ReturnType<typeof useRoute>;
  onLock: () => void;
  dataVersion: number;
  onReplaced: () => void;
}) {
  return (
    <>
      {route.name === 'classes' && <ClassesScreen key={dataVersion} tour={route.tour ?? false} />}
      {route.name === 'class' && <ClassScreen key={route.courseId} courseId={route.courseId} dataVersion={dataVersion} />}
      {route.name === 'quiz' && <QuizScreen key={route.courseId} courseId={route.courseId} />}
      {route.name === 'exam' && <ExamScreen key={route.courseId} courseId={route.courseId} dataVersion={dataVersion} />}
      {route.name === 'developer' && <DeveloperScreen />}
      {route.name === 'debug' && <DebugScreen key={route.courseId} courseId={route.courseId} dataVersion={dataVersion} />}
      {route.name === 'settings' && <SettingsScreen onLock={onLock} onReplaced={onReplaced} />}
      {route.name === 'not-found' && (
        <section>
          <h2>Page not found</h2>
          <a className="back" href={href({ name: 'classes' })}>← Back to Classes</a>
        </section>
      )}
    </>
  );
}

/** "A new version is ready": reloading closes what you're doing (and locks, unless this device remembers the unlock, #99), so it's your choice when (or it happens on Lock). */
function UpdateBanner() {
  const [ready, setReady] = useState(isUpdateReady);
  useEffect(() => {
    const stop = onUpdateChange(setReady);
    setReady(isUpdateReady()); // it may have arrived between the first render and listening
    return stop;
  }, []);
  if (!ready) return null;
  return (
    <p className="update-banner" role="status" data-testid="update-banner">
      A new version of {APP_NAME} is ready. Finish what you’re doing first: reloading starts {APP_NAME} again.{' '}
      <button type="button" onClick={() => window.location.reload()}>
        Reload
      </button>
    </p>
  );
}

function Footer({ nav }: { nav: boolean }) {
  const [offlineReady, setOfflineReady] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready.then(() => setOfflineReady(true)).catch(() => {});
  }, []);

  return (
    <footer className={['foot muted small', nav && 'above-nav'].filter(Boolean).join(' ')}>
      <span data-testid="offline-status">{offlineReady ? 'Ready: works without a connection' : 'Getting ready…'}</span>
      <span>Your classes and files stay on this device.</span>
    </footer>
  );
}

/** Shown when the browser won't let the app store anything (e.g. some private windows). */
export function StorageProblem({ message }: { message: string }) {
  return (
    <main className="app">
      <h1>{APP_NAME}</h1>
      <p className="error">This browser won’t let {APP_NAME} store your classes and slides on this device.</p>
      <p className="muted">
        Private or incognito windows sometimes block storage. Try a normal window. ({message})
      </p>
    </main>
  );
}
