'use strict';
/* Child-process runner by A.R.J (similar-bugs audit 2026-12-17).
   A wrapper that only settles on 'close' hangs forever when a grandchild
   inherits the stdout/stderr pipes, and killing only the direct child
   orphans that grandchild. This runner therefore:
   - spawns the child as a process-group leader (detached) so the whole
     tree can be signalled with process.kill(-pid, ...);
   - settles on 'close', or shortly after 'exit' if pipes are still held
     open by a grandchild (which is then killed with the group);
   - on timeout kills the whole group and settles even if 'close' never
     fires. No shell is ever used. */
const { spawn } = require('child_process');

function killChildTree(child, signal = 'SIGKILL') {
  if (!child) return false;
  if (child.pid != null) {
    try { process.kill(-child.pid, signal); return true; } catch { /* not a group leader / already gone */ }
  }
  try { return child.kill(signal); } catch { return false; }
}

function runChild(cmd, args, opts = {}) {
  const timeoutMs = opts.timeoutMs == null ? 20000 : opts.timeoutMs;
  const maxOut = opts.maxOut == null ? 4_000_000 : opts.maxOut;
  const maxErr = opts.maxErr == null ? 200_000 : opts.maxErr;
  const exitGraceMs = opts.exitGraceMs == null ? 350 : opts.exitGraceMs;
  return new Promise(resolve => {
    let out = '', err = '', done = false, truncated = false, errTruncated = false, timedOut = false;
    let child;
    try {
      child = spawn(cmd, args, {
        detached: true,
        stdio: [opts.stdinData == null ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        ...(opts.env ? { env: opts.env } : {}),
      });
    } catch (e) { return resolve({ code: -1, out, err: String(e), truncated, timedOut }); }
    if (opts.children) opts.children.add(child);
    let timer = null, forceTimer = null, graceTimer = null;
    function finish(code, e) {
      if (done) return; done = true;
      clearTimeout(timer); clearTimeout(forceTimer); clearTimeout(graceTimer);
      if (opts.children) opts.children.delete(child);
      resolve({ code, out, err: e || err, truncated, errTruncated, timedOut });
    }
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        // SIGTERM first so apt/dpkg can run their cleanup handlers instead
        // of being cut mid-transaction; SIGKILL the group if it lingers.
        killChildTree(child, 'SIGTERM');
        forceTimer = setTimeout(() => {
          killChildTree(child, 'SIGKILL');
          // Settle even if a setsid-escaped grandchild keeps the pipes open.
          forceTimer = setTimeout(() => {
            try { child.stdout.destroy(); } catch {}
            try { child.stderr.destroy(); } catch {}
            finish(-1, err || `Timed out after ${timeoutMs} ms`);
          }, 1200);
        }, 1000);
      }, timeoutMs);
    }
    child.stdout.on('data', d => {
      // Cap exactly and flag truncation even when the chunk that crosses
      // the cap is the last one: parsers must never treat a cut-off
      // package list or simulation as complete.
      const s = String(d);
      if (out.length + s.length <= maxOut) out += s;
      else { out += s.slice(0, Math.max(0, maxOut - out.length)); truncated = true; }
    });
    child.stderr.on('data', d => {
      const s = String(d);
      if (err.length + s.length <= maxErr) err += s;
      else { err += s.slice(0, Math.max(0, maxErr - err.length)); errTruncated = true; }
    });
    child.on('error', e => finish(-1, String(e)));
    child.on('exit', code => {
      // 'close' normally follows at once with pipes drained. If it does
      // not, a grandchild inherited the pipes: kill the group and settle
      // with the direct child's exit code instead of hanging.
      graceTimer = setTimeout(() => {
        killChildTree(child, 'SIGKILL');
        try { child.stdout.destroy(); } catch {}
        try { child.stderr.destroy(); } catch {}
        finish(code == null ? -1 : code);
      }, exitGraceMs);
    });
    child.on('close', code => finish(code == null ? -1 : code));
    if (opts.stdinData != null) {
      child.stdin.on('error', () => {});
      child.stdin.end(opts.stdinData);
    }
  });
}

module.exports = { runChild, killChildTree };
