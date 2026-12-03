import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const DIST_DIR = path.resolve('dist');
const TMP_VIDEO_DIR = path.resolve('tmp-video');
const OUT_MP4 = path.resolve('gameplay.mp4');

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

async function main() {
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ not found. Build first.');
  }
  fs.rmSync(TMP_VIDEO_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_VIDEO_DIR, { recursive: true });

  const { server, url } = await startStaticServer();
  const browser = await launchBrowser();

  const FPS = 24;
  const DURATION_SEC = 22;
  const TOTAL_FRAMES = FPS * DURATION_SEC; // 528 frames -> 22.0s video

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);

    await page.goto(`${url}?capture=1`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__PADEL__), { timeout: 25000 });

    await page.evaluate(() => {
      window.__PADEL__.setManualClock(true);
      window.__PADEL__.startMode('tiebreak', 'normal');
      window.__PADEL__.setDemoAutopilot(true);
      window.__PADEL__.stepFrame(1 / 24);
    });

    console.log(`Capturing ${TOTAL_FRAMES} deterministic frames at ${FPS} fps...`);
    for (let i = 1; i <= TOTAL_FRAMES; i++) {
      if (i === 380) {
        await page.evaluate(() => {
          window.__PADEL__.triggerScenario('smash_por_tres');
          window.__PADEL__.setDemoAutopilot(true);
        });
      }
      await page.evaluate(() => window.__PADEL__.stepFrame(1 / 24));
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 90
      });
      const file = path.join(TMP_VIDEO_DIR, `f-${String(i).padStart(5, '0')}.jpg`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      if (i % 120 === 0) {
        console.log(`Progress: ${i}/${TOTAL_FRAMES} frames`);
      }
    }

    await context.close();
  } finally {
    await browser.close();
    server.closeAllConnections?.();
    server.close();
  }

  console.log('Encoding gameplay.mp4 with system ffmpeg...');
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-framerate',
      String(FPS),
      '-i',
      path.join(TMP_VIDEO_DIR, 'f-%05d.jpg'),
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-r',
      '30',
      '-crf',
      '22',
      OUT_MP4
    ],
    { stdio: 'inherit' }
  );

  // Clean up individual jpeg frames, extract 3 verification frames
  for (const f of fs.readdirSync(TMP_VIDEO_DIR)) {
    if (f.startsWith('f-') && f.endsWith('.jpg')) {
      fs.unlinkSync(path.join(TMP_VIDEO_DIR, f));
    }
  }

  for (const [sec, outName] of [
    ['4', 'frame-04s.png'],
    ['12', 'frame-12s.png'],
    ['18', 'frame-18s.png']
  ]) {
    const outPath = path.join(TMP_VIDEO_DIR, outName);
    execFileSync(
      'ffmpeg',
      ['-y', '-ss', sec, '-i', OUT_MP4, '-frames:v', '1', outPath],
      { stdio: 'inherit' }
    );
    const sz = fs.statSync(outPath).size;
    console.log(`Verified ${outName}: ${(sz / 1024).toFixed(1)} KB`);
    if (sz < 250 * 1024) {
      throw new Error(`Extracted frame ${outName} looks blank or too small (${sz} bytes)`);
    }
  }

  const probe = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration,size', '-of', 'json', OUT_MP4],
    { encoding: 'utf8' }
  );
  console.log('gameplay.mp4 info:', probe.trim());
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
