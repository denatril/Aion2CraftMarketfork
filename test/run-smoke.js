const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const electron = process.env.ELECTRON_BINARY || require('electron');
const tests = ['smoke-pastworld.js', 'smoke-tray.js', 'smoke-overlay.js',
  'smoke-failrate.js', 'smoke-morph.js', 'smoke-craftpicker.js'];
const requested = process.argv.slice(2);
if (requested.some(name => !tests.includes(name))) {
  throw Error('Unknown offline smoke test: ' + requested.filter(name => !tests.includes(name)).join(', '));
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aion2-smoke-'));
try {
  const env = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp };
  for (const name of (requested.length ? requested : tests)) {
    console.log(name);
    const result = spawnSync(electron, [path.join(__dirname, name)], {
      env,
      stdio: 'inherit',
      timeout: 45000,
      windowsHide: true
    });
    if (result.error) console.error(result.error);
    if (result.error || result.status !== 0) {
      console.error(name + ' failed with exit status ' + result.status);
      process.exitCode = 1;
    }
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
