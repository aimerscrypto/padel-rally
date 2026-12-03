import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const DIST_DIR = path.resolve('dist');
const SHOT_DIR = path.resolve('screenshots');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json'
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.join(DIST_DIR, rel);
      if (!fullPath.startsWith(DIST_DIR) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

function findChromePath() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No local Chrome or Edge executable found.');
}

async function launchBrowser() {
  const executablePath = findChromePath();
  console.log('Launching browser:', executablePath);
  const configs = [
    [],
    ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  ];
  let lastErr = null;
  for (const args of configs) {
    try {
      return await chromium.launch({ executablePath, headless: true, args, timeout: 20000 });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function snapShot(page, name) {
  console.log('Capturing', name);
  await page.screenshot({ path: path.join(SHOT_DIR, name), timeout: 12000, animations: 'disabled' });
}

async function main() {
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ folder not found. Run npm.cmd run build first.');
  }
  fs.mkdirSync(SHOT_DIR, { recursive: true });

  const { server, url } = await startStaticServer();
  console.log('Serving dist/ at', url);
  const browser = await launchBrowser();
  console.log('Browser launched!');
  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
        console.error('[browser console.error]', msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
      console.error('[browser pageerror]', err.message);
    });

    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__PADEL__), { timeout: 25000 });
    await page.waitForTimeout(800);
    console.log('Page loaded, capturing desktop shots...');

    // 1. Desktop Title
    await snapShot(page, '01-title-desktop.png');

    // 2. Serve
    await page.evaluate(() => window.__PADEL__.triggerScenario('serve'));
    await page.waitForTimeout(350);
    await snapShot(page, '02-serve-desktop.png');

    // 3. Glass Rebound
    await page.evaluate(() => window.__PADEL__.triggerScenario('glass_rebound'));
    await page.waitForTimeout(160);
    await snapShot(page, '03-glass-rebound-desktop.png');

    // 4. Smash
    await page.evaluate(() => window.__PADEL__.triggerScenario('smash_por_tres'));
    await page.waitForTimeout(140);
    await snapShot(page, '04-smash-desktop.png');

    // 5. Golden Point
    await page.evaluate(() => window.__PADEL__.triggerScenario('golden_point'));
    await page.waitForTimeout(350);
    await snapShot(page, '05-golden-point-desktop.png');

    // 6. Mobile Portrait (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.__PADEL__.triggerScenario('serve'));
    await page.waitForTimeout(450);
    await snapShot(page, '06-mobile-portrait.png');

    // 7. Mobile Landscape (844x390)
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => window.__PADEL__.triggerScenario('serve'));
    await page.waitForTimeout(450);
    await snapShot(page, '07-mobile-landscape.png');
    await context.close();
  } finally {
    await browser.close();
    server.closeAllConnections?.();
    server.close();
  }

  const files = fs.readdirSync(SHOT_DIR).filter((f) => f.endsWith('.png')).sort();
  console.log('Captured screenshots:');
  for (const f of files) {
    const sz = fs.statSync(path.join(SHOT_DIR, f)).size;
    console.log(` - ${f}: ${(sz / 1024).toFixed(1)} KB`);
    if (sz < 10240) {
      throw new Error(`Screenshot ${f} looks blank or too small (${sz} bytes)`);
    }
  }
  console.log(`Console errors: ${consoleErrors.length}, Page errors: ${pageErrors.length}`);
  if (consoleErrors.length || pageErrors.length) {
    console.error('Console errors:', consoleErrors);
    console.error('Page errors:', pageErrors);
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
