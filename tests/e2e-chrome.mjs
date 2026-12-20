import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8'
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      let filePath = path.join(distDir, urlPath === '/' ? 'index.html' : urlPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERTION FAILED: ' + msg);
}

const { server, url } = await startServer();
let browser;
const consoleErrors = [];
const pageErrors = [];
const requestedUrls = [];

try {
  browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu']
  });

  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();

  // Block external GoatCounter ping during local test so no external analytics hit is sent
  await page.route('https://gc.zgo.at/**', (route) => route.abort());
  await page.route('https://mogitate-lab.goatcounter.com/**', (route) => route.abort());

  page.on('request', (req) => requestedUrls.push(req.url()));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  // 1. Initial load (0ms precomputed, NO WASM/Pyodide fetch yet)
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#diff-tbody tr');

  const initialRows = await page.locator('#diff-tbody tr').count();
  const diffRows = await page.locator('#diff-tbody tr.row-diff').count();
  const summaryText = await page.locator('#summary-badge').textContent();
  const fullBodyText = await page.locator('body').textContent();

  assert(initialRows === 11, `Expected 11 initial rows, got ${initialRows}`);
  assert(diffRows === 11, `Expected 11 diff rows on killer sample, got ${diffRows}`);
  assert(summaryText.includes('11 / 11'), `Unexpected summary badge: ${summaryText}`);
  assert(!/swagger|prettier/i.test(fullBodyText), 'Forbidden Swagger/Prettier mention found!');
  assert(fullBodyText.includes('sigs.k8s.io/yaml v1.6.0'), 'Missing K8s parser@ver header');
  assert(fullBodyText.includes('PyYAML 6.0.2'), 'Missing PyYAML@ver header');
  assert(fullBodyText.includes('go.yaml.in/yaml/v4 v4.0.0'), 'Missing Compose parser@ver header');
  assert(fullBodyText.includes('yaml (eemeli) v2.9.1'), 'Missing eemeli/yaml@ver header');
  assert(fullBodyText.includes('Why isn’t GitHub Actions a live column?'), 'Missing GitHub Actions exclusion note');
  assert(fullBodyText.includes('Your YAML stays in your browser. The only network requests download the parsers.'), 'Missing privacy note');

  // Verify lazy load: NEITHER parsers.wasm NOR pyodide.js was fetched on initial visit
  const fetchedWasmBefore = requestedUrls.some((u) => u.includes('parsers.wasm'));
  const fetchedPyBefore = requestedUrls.some((u) => u.includes('pyodide'));
  assert(!fetchedWasmBefore, 'parsers.wasm should NOT load before interaction');
  assert(!fetchedPyBefore, 'pyodide should NOT load before interaction');
  console.log('[PASS] 1. Initial 0ms view: 11/11 rows, exact 4 headers, GHA note, zero premature WASM/Pyodide download');

  // 2. Edit input -> immediately clears precomputed values to Loading state & triggers lazy load
  await page.fill('#yaml-editor', 'quoted_ok: "hello"\nconfirm: y\nbackup_time: 12:30');
  const afterEditBody = await page.locator('#diff-tbody').textContent();
  assert(!afterEditBody.includes('country'), 'Stale precomputed row "country" still visible after edit!');
  assert(
    afterEditBody.includes('Loading Go WASM') || afterEditBody.includes('Loading PyYAML'),
    'Expected Loading state immediately after editing before engines finish'
  );
  console.log('[PASS] 2. Stale precomputed values immediately cleared to Loading state on edit');

  // 3. Wait for Go WASM to become Live (fast, local)
  await page.waitForFunction(() => {
    const el = document.getElementById('engine-status');
    return el && el.textContent.includes('Go WASM (K8s + Compose): Live');
  }, { timeout: 20000 });
  console.log('[PASS] 3. Go WASM lazy-loaded and became Live');

  // 4. Wait for Pyodide + PyYAML to become Live (from jsDelivr CDN)
  let pyLive = false;
  try {
    await page.waitForFunction(() => {
      const el = document.getElementById('engine-status');
      return el && el.textContent.includes('Pyodide (PyYAML 6.0.2): Live');
    }, { timeout: 45000 });
    pyLive = true;
    console.log('[PASS] 4. Pyodide + PyYAML 6.0.2 lazy-loaded from CDN and became Live');
  } catch {
    const st = await page.locator('#engine-status').textContent();
    console.log('[WARN] 4. Pyodide did not finish within 45s (status:', st, ')');
  }

  // Verify live parsed output on our custom YAML (confirm: y -> K8s bool true, Compose/JS str "y"; backup_time: 12:30 -> PyYAML int 750)
  const liveTableText = await page.locator('#diff-tbody').textContent();
  assert(liveTableText.includes('quoted_ok'), 'Missing quoted_ok row');
  assert(liveTableText.includes('"hello"'), 'Missing "hello" value');
  if (pyLive) {
    assert(liveTableText.includes('750'), 'Expected PyYAML sexagesimal 12:30 -> 750');
  }

  // 5. Differences-only filter toggle
  const allRowsBeforeFilter = await page.locator('#diff-tbody tr').count();
  await page.check('#diff-only-toggle');
  const diffRowsAfterFilter = await page.locator('#diff-tbody tr').count();
  assert(allRowsBeforeFilter === 3, `Expected 3 rows before filter, got ${allRowsBeforeFilter}`);
  assert(diffRowsAfterFilter < allRowsBeforeFilter, `Expected diff-only filter to hide matching row (quoted_ok): ${diffRowsAfterFilter} vs ${allRowsBeforeFilter}`);
  await page.uncheck('#diff-only-toggle');
  console.log(`[PASS] 5. Differences-only filter works (${allRowsBeforeFilter} -> ${diffRowsAfterFilter} rows)`);

  // 6. Preset switching
  await page.click('button[data-preset="merge-dup"]');
  await page.waitForTimeout(150);
  const presetTableText = await page.locator('#diff-tbody').textContent();
  assert(presetTableText.includes('dup_key') || presetTableText.includes('err'), 'Preset merge-dup did not render');
  console.log('[PASS] 6. Preset switching works (merge-dup)');

  // 7. URL Hash Share & Reload restore
  await page.click('#share-btn');
  const currentHash = await page.evaluate(() => window.location.hash);
  assert(currentHash.startsWith('#yaml='), `Expected #yaml=... hash, got ${currentHash}`);

  const page2 = await context.newPage();
  await page2.route('https://gc.zgo.at/**', (route) => route.abort());
  await page2.route('https://mogitate-lab.goatcounter.com/**', (route) => route.abort());
  await page2.goto(url + '/' + currentHash, { waitUntil: 'domcontentloaded' });
  const restoredYaml = await page2.locator('#yaml-editor').inputValue();
  assert(restoredYaml.includes('dup_key: second'), 'URL hash did not restore shared YAML');
  await page2.close();
  console.log('[PASS] 7. URL hash share & reload restoration works');

  // Filter out expected blocked GoatCounter console messages
  const realConsoleErrors = consoleErrors.filter((e) => !e.includes('ERR_FAILED') && !e.includes('goatcounter') && !e.includes('gc.zgo.at'));
  assert(realConsoleErrors.length === 0, 'Console errors: ' + JSON.stringify(realConsoleErrors));
  assert(pageErrors.length === 0, 'Page errors: ' + JSON.stringify(pageErrors));
  console.log('[PASS] 8. Zero console/page errors');
} finally {
  if (browser) await browser.close();
  server.close();
}
