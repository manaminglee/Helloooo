/**
 * Local LiveKit for playwright.rooms.config.js.
 *
 * The client SDK (livekit-client 2.22, signalling protocol 17, /rtc/v1) needs
 * LiveKit server >= 1.13. Older servers (e.g. 1.9) accept the join, then every
 * negotiation times out and the SDK reconnects about every 15 s — published
 * tracks never reach the other side and the audio / live / group room tests
 * fail with "no audible track" / "no playing video". Refuse to start on an
 * old binary instead of letting the tests fail that way.
 *
 * LIVEKIT_TEST_BINARY overrides the binary path.
 */
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const MIN_VERSION = [1, 13, 0];
const exe = process.platform === 'win32' ? 'livekit-server.exe' : 'livekit-server';
const binary = process.env.LIVEKIT_TEST_BINARY || path.join(os.tmpdir(), 'helloooo-livekit-1.13.7', exe);

function versionOf(bin) {
  const out = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  if (out.error) return { error: out.error };
  const m = String(out.stdout || out.stderr).match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? { version: m.slice(1).map(Number) } : { error: new Error('could not read version') };
}

function atLeast(v, min) {
  for (let i = 0; i < min.length; i += 1) {
    if (v[i] !== min[i]) return v[i] > min[i];
  }
  return true;
}

const found = versionOf(binary);
if (found.error) {
  console.error(`Set LIVEKIT_TEST_BINARY to a local LiveKit server (>= ${MIN_VERSION.join('.')}) executable:`, found.error.message);
  process.exit(1);
}
if (!atLeast(found.version, MIN_VERSION)) {
  console.error(`LiveKit ${found.version.join('.')} at ${binary} is too old for livekit-client — need >= ${MIN_VERSION.join('.')} (tested with 1.13.7).`);
  process.exit(1);
}

const log = fs.openSync(path.join(os.tmpdir(), 'helloooo-test-livekit.log'), 'w');
const child = spawn(binary, ['--dev', '--bind', '127.0.0.1', '--node-ip', '127.0.0.1'], { stdio: ['ignore', log, log], windowsHide: true });
child.on('error', (error) => { console.error('Could not start LiveKit:', error.message); process.exitCode = 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill());
child.on('exit', (code) => { process.exitCode = code || 0; });
