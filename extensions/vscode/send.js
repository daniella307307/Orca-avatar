'use strict';
// The whole conversation with ORCA, and nothing of VS Code in it: one JSON line out, one JSON line back, over a Unix socket.
const net = require('node:net');
const path = require('node:path');

const SOCKET_NAME = 'vscode.sock';
const TIMEOUT_MS = 5000;

/** Where ORCA listens: the setting if the person set one, else `$XDG_RUNTIME_DIR/orca/vscode.sock`, as ORCA computes it. */
function socketPathFor(env, setting, uid = process.getuid ? process.getuid() : 0) {
  if (typeof setting === 'string' && setting.trim() !== '') return setting.trim();
  const runtime = env.XDG_RUNTIME_DIR || `/run/user/${uid}`;
  // Older snapd, without `classic-preserves-xdg-runtime-dir` on by default, gives even a classic snap such as VS Code its own
  // `/run/user/<uid>/snap.<name>`; ORCA listens in the person's, its parent.
  const dir = /^snap\.[^/]+$/.test(path.basename(runtime)) ? path.dirname(runtime) : runtime;
  return path.join(dir, 'orca', SOCKET_NAME);
}

const NOT_RUNNING = 'ORCA is not running, or "Let VS Code send me text" is off on its Privacy page.';

/** Sends `{ text, language }` and resolves ORCA's answer: `{ ok: true }` or `{ ok: false, reason }`. Never rejects. */
function sendToOrca(socketPath, { text, language }, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve) => {
    let reply = '';
    let settled = false;
    const finish = (answer) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(answer);
    };
    const socket = net.connect(socketPath);
    socket.setEncoding('utf8');
    socket.setTimeout(timeoutMs, () => finish({ ok: false, reason: 'ORCA did not answer.' }));
    socket.on('error', (error) => finish({ ok: false, reason: error.code === 'ENOENT' || error.code === 'ECONNREFUSED' ? NOT_RUNNING : `Could not reach ORCA (${error.code || 'error'}).` }));
    socket.on('connect', () => socket.write(`${JSON.stringify({ v: 1, text, language })}\n`));
    socket.on('data', (chunk) => {
      reply += chunk;
      if (!reply.includes('\n')) return;
      try {
        const answer = JSON.parse(reply.slice(0, reply.indexOf('\n')));
        if (answer && answer.ok === true) finish({ ok: true });
        else if (answer && answer.ok === false && typeof answer.reason === 'string') finish({ ok: false, reason: answer.reason });
        else finish({ ok: false, reason: 'ORCA sent an answer this extension does not understand.' });
      } catch {
        finish({ ok: false, reason: 'ORCA sent an answer this extension does not understand.' });
      }
    });
    socket.on('close', () => finish({ ok: false, reason: 'ORCA closed the connection without an answer.' }));
  });
}

module.exports = { socketPathFor, sendToOrca, SOCKET_NAME };
