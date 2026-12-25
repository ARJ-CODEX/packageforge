'use strict';
/* Back law (A.R.J, 2026-12-17) for Linux/desktop apps.
   Closing the window from the root screen always asks Stay / Exit first.
   The wording is stronger when the renderer reports unsaved changes or a
   running operation, or when the main process knows work is running.
   After a confirmed Exit, cleanup runs and is awaited (bounded) so no
   zombie or orphaned child processes are left behind.
   Smoke/simulation runs bypass the prompt so automated tests can quit. */

function isSmokeRun(env = process.env, argv = process.argv) {
  if (argv.includes('--smoke') || argv.includes('--selftest')) return true;
  return Object.keys(env).some(k =>
    /(SMOKE|SIMULATE|SELFTEST)/.test(k) && env[k] && env[k] !== '0');
}

function exitDialogOptions({ appName, dirty = false, running = false, detail = '' }) {
  const name = String(appName || 'This app');
  let message = `Exit ${name}?`;
  let text = 'Choose Stay to keep using the app, or Exit to close it.';
  if (running && dirty) {
    message = `Exit ${name} while work is running and changes are unsaved?`;
    text = 'Exiting now will stop the running operation and discard the ' +
      'unsaved changes. This cannot be undone.';
  } else if (running) {
    message = `Exit ${name} while work is running?`;
    text = 'Exiting now will stop the running operation. ' +
      'Stay to let it finish safely.';
  } else if (dirty) {
    message = `Exit ${name} with unsaved changes?`;
    text = 'Exiting now will discard the unsaved changes. ' +
      'Stay to review or save them first.';
  }
  if (detail) text = `${String(detail).slice(0, 300)}\n\n${text}`;
  return {
    type: running || dirty ? 'warning' : 'question',
    title: `Exit ${name}`,
    message,
    detail: text,
    buttons: ['Stay', 'Exit'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
}

function waitUntil(predicate, timeoutMs = 10000, intervalMs = 100) {
  return new Promise(resolve => {
    const start = Date.now();
    const tick = () => {
      let ok = false;
      try { ok = !!predicate(); } catch { ok = false; }
      if (ok || Date.now() - start >= timeoutMs) return resolve(ok);
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

/* Signal a child and its whole process group (children are spawned as
   group leaders), so grandchildren cannot be orphaned. Falls back to the
   direct child for non-group children. */
function killChildTree(child, signal) {
  if (!child) return false;
  if (child.pid != null) {
    try { process.kill(-child.pid, signal); return true; } catch { /* fall through */ }
  }
  try { return child.kill(signal); } catch { return false; }
}

/* SIGTERM every tracked child tree, wait (bounded), then SIGKILL survivors
   and wait again, so a confirmed exit leaves no zombie/orphaned processes. */
async function killChildrenAndWait(children, { termMs = 1500, killMs = 700 } = {}) {
  // A child killed by a signal has exitCode === null but signalCode set;
  // it has already exited, so signalling its (possibly recycled) pid
  // would be wrong and waiting for another 'exit' would hang the full
  // timeout for nothing.
  const alive = c => c && c.exitCode == null && c.signalCode == null && !c.__backLawExited;
  const list = [...children].filter(alive);
  if (!list.length) { children.clear(); return; }
  const exited = list.map(c => new Promise(resolve => {
    if (!alive(c)) return resolve();
    const done = () => { c.__backLawExited = true; resolve(); };
    c.once('exit', done);
    c.once('close', done);
    c.once('error', done);
  }));
  for (const c of list) killChildTree(c, 'SIGTERM');
  await Promise.race([
    Promise.all(exited),
    new Promise(r => setTimeout(r, termMs)),
  ]);
  const survivors = list.filter(alive);
  for (const c of survivors) killChildTree(c, 'SIGKILL');
  if (survivors.length) {
    await Promise.race([
      Promise.all(exited),
      new Promise(r => setTimeout(r, killMs)),
    ]);
  }
  children.clear();
}

function installBackLaw({ app, dialog, ipcMain, appName, getRunning, runningDetail, cleanup, isTrustedSender }) {
  let rendererState = { dirty: false, running: false, detail: '' };
  let confirmed = false;
  let asking = false;
  if (ipcMain && typeof ipcMain.handle === 'function') {
    ipcMain.handle('back-law:state', (event, state) => {
      if (typeof isTrustedSender === 'function' && !isTrustedSender(event))
        return { ok: false };
      rendererState = {
        dirty: !!(state && state.dirty),
        running: !!(state && state.running),
        detail: String((state && state.detail) || '').slice(0, 300),
      };
      return { ok: true };
    });
  }
  function guard(win) {
    if (!win || win.__backLawGuarded) return win;
    win.__backLawGuarded = true;
    confirmed = false; // a new window gets its own Stay/Exit question
    win.on('close', async event => {
      if (confirmed || isSmokeRun()) return;
      event.preventDefault();
      if (asking) return;
      asking = true;
      try {
        let mainRunning = false;
        try { mainRunning = !!(getRunning && getRunning()); } catch { mainRunning = false; }
        const running = mainRunning || rendererState.running;
        const detail = rendererState.detail ||
          (running ? String(runningDetail || '') : '');
        const { response } = await dialog.showMessageBox(win, exitDialogOptions({
          appName, dirty: rendererState.dirty, running, detail,
        }));
        if (response === 1) {
          if (cleanup) {
            // Cleanup is bounded inside each app; the outer race only
            // guarantees the user is never trapped in a hung exit.
            await Promise.race([
              Promise.resolve().then(cleanup).catch(() => {}),
              new Promise(r => setTimeout(r, 30000)),
            ]);
          }
          confirmed = true;
          if (win && !win.isDestroyed()) win.close();
          else if (app && typeof app.quit === 'function') app.quit();
        }
      } catch { /* dialog failure: stay open rather than exit silently */ }
      finally { asking = false; }
    });
    return win;
  }
  return { guard, isConfirmed: () => confirmed };
}

module.exports = { isSmokeRun, exitDialogOptions, waitUntil, killChildrenAndWait, killChildTree, installBackLaw };
