import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ROOT = process.cwd();
const TMP = path.join(ROOT, '.test-browser-tmp');
const FIXTURES = path.join(TMP, 'fixtures');
const DATA_DIR = path.join(TMP, 'data');
const CHROME_BIN = path.join(
  os.homedir(),
  'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell'
);

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(FIXTURES, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

async function generateFixtures() {
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=4',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=4',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    path.join(FIXTURES, 'intro_clip.mp4'),
  ]);

  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'smptehdbars=size=640x360:rate=30:duration=3',
    '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    path.join(FIXTURES, 'broll_bars.mp4'),
  ]);

  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'mandelbrot=size=640x360:rate=1',
    '-frames:v', '1',
    path.join(FIXTURES, 'thumbnail_art.png'),
  ]);

  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'sine=frequency=261:sample_rate=44100:duration=5',
    '-c:a', 'libmp3lame',
    path.join(FIXTURES, 'bg_music.mp3'),
  ]);
}

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          else entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const handlers = this.events.get(msg.method);
        if (handlers) {
          for (const h of handlers) h(msg.params);
        }
      }
    });
  }

  on(method, cb) {
    if (!this.events.has(method)) this.events.set(method, new Set());
    this.events.get(method).add(cb);
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`JS Eval Exception: ${res.exceptionDetails.text} ${JSON.stringify(res.exceptionDetails.exception)}`);
    }
    return res.result?.value;
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

async function waitForCond(cdp, expr, desc, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await cdp.eval(expr);
    if (ok) return ok;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for: ${desc}`);
}

async function main() {
  assert.ok(fs.existsSync(CHROME_BIN), `Chromium not found at ${CHROME_BIN}`);
  await generateFixtures();

  const appPort = await getFreePort();
  const cdpPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;

  const serverProc = spawn('./start.sh', [], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(appPort), DATA_DIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const chromeProc = spawn(CHROME_BIN, [
    `--remote-debugging-port=${cdpPort}`,
    '--no-sandbox',
    '--disable-gpu',
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1440,900',
    `--user-data-dir=${path.join(TMP, 'chrome-profile')}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore'] });

  let cdp = null;
  const consoleErrors = [];
  const pageErrors = [];

  try {
    await waitForHttp(`${baseUrl}/api/media`);
    await waitForHttp(`http://127.0.0.1:${cdpPort}/json/version`);

    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page') ?? targets[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'No page target found in Chromium');

    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        consoleErrors.push(p.args.map((a) => a.value ?? a.description).join(' '));
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      pageErrors.push(p.exceptionDetails?.text || JSON.stringify(p));
    });

    // 1. Navigate to / and wait for app load + URL ?project={id}
    console.log('Opening editor in headless Chromium...');
    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await waitForCond(cdp, `document.body.innerText.includes('Cutline') && window.location.search.includes('project=')`, 'Editor initialized with ?project=id');
    const initialUrl = await cdp.eval('window.location.href');
    const projectId = new URL(initialUrl).searchParams.get('project');
    assert.ok(projectId, 'URL should contain ?project={id}');
    console.log(`Editor loaded project ${projectId}`);

    // 2. Upload 4 test media files via the actual UI file input!
    console.log('Uploading video, B-roll, image, and audio through UI file picker...');
    const doc = await cdp.send('DOM.getDocument', { depth: -1 });
    const fileInput = await cdp.send('DOM.querySelector', {
      nodeId: doc.root.nodeId,
      selector: 'input[type="file"]',
    });
    assert.ok(fileInput.nodeId, 'File input element not found');
    await cdp.send('DOM.setFileInputFiles', {
      nodeId: fileInput.nodeId,
      files: [
        path.join(FIXTURES, 'intro_clip.mp4'),
        path.join(FIXTURES, 'broll_bars.mp4'),
        path.join(FIXTURES, 'thumbnail_art.png'),
        path.join(FIXTURES, 'bg_music.mp3'),
      ],
    });

    await waitForCond(
      cdp,
      `document.body.innerText.includes('intro_clip.mp4') && document.body.innerText.includes('broll_bars.mp4') && document.body.innerText.includes('thumbnail_art.png') && document.body.innerText.includes('bg_music.mp3')`,
      'All 4 media files imported into Media Bin',
      20000
    );

    // Wait briefly for thumbnails/filmstrips/waveforms to load
    await new Promise((r) => setTimeout(r, 1500));

    // 3. Add media items to Timeline via the UI "+ Add" / "+ PIP" buttons!
    console.log('Adding clips to V1, V2 Overlay, and Audio tracks via UI...');
    await cdp.eval(`
      (() => {
        const cards = Array.from(document.querySelectorAll('aside [draggable="true"]'));
        const clickBtn = (name, btnText) => {
          const card = cards.find(c => c.innerText.includes(name));
          if (!card) throw new Error('Card not found: ' + name);
          const btn = Array.from(card.querySelectorAll('button')).find(b => b.innerText.trim() === btnText);
          if (!btn) throw new Error('Button not found: ' + btnText + ' on ' + name);
          btn.click();
        };
        clickBtn('intro_clip.mp4', 'Add');
        clickBtn('thumbnail_art.png', 'Add');
        clickBtn('broll_bars.mp4', 'PIP');
        clickBtn('bg_music.mp3', 'Add');
      })()
    `);

    await new Promise((r) => setTimeout(r, 400));

    // 4. Switch to Titles tab and insert "Bold Hook" title template
    console.log('Adding styled title from Titles library...');
    await cdp.eval(`
      (() => {
        const btn = Array.from(document.querySelectorAll('aside button')).find(b => b.innerText.trim() === 'Titles');
        if (!btn) throw new Error('Titles tab not found');
        btn.click();
      })()
    `);
    await new Promise((r) => setTimeout(r, 200));
    await cdp.eval(`
      (() => {
        const card = Array.from(document.querySelectorAll('aside [draggable="true"]')).find(c => c.innerText.includes('Bold Hook'));
        if (!card) throw new Error('Bold Hook title card not found');
        card.click();
      })()
    `);
    await new Promise((r) => setTimeout(r, 300));

    // Switch back to Media tab so screenshot shows full Media Bin + Filmstrip + Waveforms + Title Inspector!
    await cdp.eval(`
      (() => {
        const btn = Array.from(document.querySelectorAll('aside button')).find(b => b.innerText.trim() === 'Media');
        if (btn) btn.click();
      })()
    `);

    // 5. Seek to t=1.2s and test Split (`s` key), Undo (`Meta+z`), Redo (`Meta+Shift+z`)
    console.log('Testing canvas rendering, splitting, undo/redo, and autosave...');
    // Click on ruler around t=1.2s (roughly 138 + 1.2 * 72 = 224px)
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: 230, y: 635, button: 'left', clickCount: 1,
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: 230, y: 635, button: 'left', clickCount: 1,
    });
    await new Promise((r) => setTimeout(r, 400));

    // Wait for video frame to paint onto preview canvas
    const hasNonBlackPreview = await waitForCond(
      cdp,
      `(() => {
        const canvas = document.querySelector('section canvas');
        if (!canvas) return false;
        const ctx = canvas.getContext('2d');
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let bright = 0;
        for (let i = 0; i < data.length; i += 64) {
          if (data[i] + data[i+1] + data[i+2] > 60) bright++;
        }
        return bright > 100;
      })()`,
      'Preview canvas rendered non-black video + title frame',
      10000
    );
    assert.ok(hasNonBlackPreview);

    // Wait for autosave to settle to "Saved"
    await waitForCond(cdp, `document.querySelector('header')?.innerText.includes('Saved')`, 'Autosave completed');

    // Verify API state before split
    const beforeSplit = await (await fetch(`${baseUrl}/api/projects/${projectId}`)).json();
    assert.equal(beforeSplit.clips.length, 2, `Expected 2 V1 clips, got ${beforeSplit.clips.length}`);
    assert.equal(beforeSplit.overlays.length, 1);
    assert.equal(beforeSplit.audio.length, 1);
    assert.equal(beforeSplit.titles.length, 1);

    // Click Split button on timeline toolbar
    await cdp.eval(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Split');
        if (!btn) throw new Error('Split button not found');
        btn.click();
      })()
    `);
    await waitForCond(cdp, `document.querySelector('header')?.innerText.includes('Saved')`, 'Autosave after split');
    await new Promise((r) => setTimeout(r, 600));

    const afterSplit = await (await fetch(`${baseUrl}/api/projects/${projectId}`)).json();
    const totalAfterSplit = afterSplit.clips.length + afterSplit.titles.length + afterSplit.audio.length + afterSplit.overlays.length;
    assert.ok(totalAfterSplit > 5, `Expected split to increase item count, got ${totalAfterSplit}`);

    // Click Undo button in Header
    await cdp.eval(`
      (() => {
        const btn = document.querySelector('header button[title^="Undo:"]');
        if (!btn) throw new Error('Undo button not enabled');
        btn.click();
      })()
    `);
    await new Promise((r) => setTimeout(r, 700));
    const afterUndo = await (await fetch(`${baseUrl}/api/projects/${projectId}`)).json();
    const totalAfterUndo = afterUndo.clips.length + afterUndo.titles.length + afterUndo.audio.length + afterUndo.overlays.length;
    assert.equal(totalAfterUndo, 5, `Undo should restore item count to 5, got ${totalAfterUndo}`);

    // Click Redo button in Header
    await cdp.eval(`
      (() => {
        const btn = document.querySelector('header button[title^="Redo:"]');
        if (!btn) throw new Error('Redo button not enabled');
        btn.click();
      })()
    `);
    await new Promise((r) => setTimeout(r, 700));
    const afterRedo = await (await fetch(`${baseUrl}/api/projects/${projectId}`)).json();
    const totalAfterRedo = afterRedo.clips.length + afterRedo.titles.length + afterRedo.audio.length + afterRedo.overlays.length;
    assert.equal(totalAfterRedo, totalAfterSplit, 'Redo should restore split');

    // Capture full editor screenshot for visual inspection!
    const shot1 = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(TMP, 'screenshot-editor.png'), Buffer.from(shot1.data, 'base64'));
    console.log('Saved screenshot-editor.png');

    // Capture the exact Preview <canvas> frame right now for preview-vs-export visual parity check
    const previewTimeText = await cdp.eval(`document.querySelector('section span.font-mono-code')?.innerText || ''`);
    const previewDataUrl = await cdp.eval(`document.querySelector('section canvas')?.toDataURL('image/png')`);
    if (previewDataUrl && previewDataUrl.startsWith('data:image/png;base64,')) {
      fs.writeFileSync(path.join(TMP, 'parity-preview.png'), Buffer.from(previewDataUrl.slice('data:image/png;base64,'.length), 'base64'));
    }

    // 6. Test Page Reload Persistence!
    console.log('Testing page reload persistence...');
    const loadPromise = new Promise((resolve) => {
      const handler = () => resolve();
      cdp.on('Page.loadEventFired', handler);
    });
    await cdp.send('Page.reload', {});
    await loadPromise;
    await waitForCond(
      cdp,
      `document.body.innerText.includes('intro_clip.mp4') && document.body.innerText.includes('Export MP4') && document.body.innerText.includes('Saved')`,
      'Reloaded project cleanly'
    );
    const urlAfterReload = await cdp.eval('window.location.href');
    assert.equal(new URL(urlAfterReload).searchParams.get('project'), projectId);

    // 7. Test Full Export Flow from UI!
    console.log('Testing Export MP4 flow from UI...');
    await cdp.eval(`
      (() => {
        const btn = Array.from(document.querySelectorAll('header button')).find(b => b.innerText.includes('Export MP4'));
        if (!btn) throw new Error('Export MP4 button not found');
        btn.click();
      })()
    `);
    await waitForCond(cdp, `document.body.innerText.includes('Export Finished Video')`, 'Export modal opened');
    await cdp.eval(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Start Export');
        if (!btn) throw new Error('Start Export button not found');
        btn.click();
      })()
    `);

    await waitForCond(cdp, `document.body.innerText.includes('Download MP4')`, 'Export completed in UI', 60000);
    const shot2 = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(TMP, 'screenshot-export.png'), Buffer.from(shot2.data, 'base64'));
    console.log('Saved screenshot-export.png');

    // Download the rendered MP4 from the Download link
    const dlHref = await cdp.eval(`document.querySelector('a[download]')?.getAttribute('href')`);
    assert.ok(dlHref && dlHref.includes('/api/exports/'), `Expected export download URL, got ${dlHref}`);
    const mp4Res = await fetch(`${baseUrl}${dlHref}`);
    assert.equal(mp4Res.status, 200);
    const mp4Bytes = Buffer.from(await mp4Res.arrayBuffer());
    assert.ok(mp4Bytes.length > 10000, 'Downloaded MP4 should be non-empty');
    const mp4OutPath = path.join(TMP, 'ui-export.mp4');
    fs.writeFileSync(mp4OutPath, mp4Bytes);

    // Extract the frame at the exact same timecode from the exported MP4 for visual parity inspection!
    const parts = previewTimeText.split(':').map(Number);
    const sampleSec = parts.length === 4 ? parts[0] * 3600 + parts[1] * 60 + parts[2] + parts[3] / 30 : 1.3;
    await execFileAsync('ffmpeg', [
      '-v', 'error', '-y', '-ss', String(sampleSec), '-i', mp4OutPath, '-frames:v', '1',
      path.join(TMP, 'parity-export.png'),
    ]);
    console.log(`Extracted parity-export.png at t=${sampleSec.toFixed(3)}s (preview timecode=${previewTimeText})`);

    assert.equal(consoleErrors.length, 0, `Browser console errors: ${consoleErrors.join(' | ')}`);
    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join(' | ')}`);

    console.log('\nALL BROWSER UI E2E TESTS PASSED WITH ZERO CONSOLE OR PAGE ERRORS!');
  } finally {
    if (cdp) cdp.close();
    if (!chromeProc.killed) chromeProc.kill('SIGTERM');
    if (!serverProc.killed) serverProc.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('BROWSER E2E FAILED:', err);
  process.exit(1);
});
