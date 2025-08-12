const { program } = require('commander');
const path = require('path');
const fs = require('fs');
const { capturePage } = require('./capture');

function parseHeaders(values) {
  const headers = {};
  for (const val of values || []) {
    const idx = val.indexOf(':');
    if (idx === -1) continue;
    const key = val.slice(0, idx).trim();
    const value = val.slice(idx + 1).trim();
    if (key) headers[key] = value;
  }
  return headers;
}

function ensureDirSync(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function defaultOutputPath(url, format) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
    const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
    const baseDir = path.resolve(process.cwd(), 'screenshots');
    ensureDirSync(baseDir);
    return path.join(baseDir, `${ts}_${host}.${format}`);
  } catch (_) {
    const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
    const baseDir = path.resolve(process.cwd(), 'screenshots');
    ensureDirSync(baseDir);
    return path.join(baseDir, `${ts}.png`);
  }
}

async function run() {
  program
    .name('screenshot')
    .description('Capture full-page, high-quality screenshots of web pages')
    .addHelpText('after', `\n\nExamples:\n  # Basic capture (PNG, DPR 2)\n  screenshot https://example.com\n\n  # Explicit with subcommand\n  screenshot capture https://example.com --width 1440 --dpr 2\n\n  # Authenticated capture using persistent profile\n  screenshot login --url https://yourapp.com/login --user-data-dir ./profiles/yourapp\n  screenshot capture https://yourapp.com/dashboard --user-data-dir ./profiles/yourapp\n\n  # Authenticated capture using storage-state JSON\n  screenshot login --url https://yourapp.com/login --storage ./storage/yourapp.json\n  screenshot capture https://yourapp.com/dashboard --storage ./storage/yourapp.json\n`)

  program
    .command('login')
    .description('Open a real browser to log in, then save storage state for reuse')
    .requiredOption('--url <url>', 'URL to open for login')
    .option('--storage <path>', 'Path to save storage state JSON', 'storage-state.json')
    .option('--user-data-dir <path>', 'Persistent user data dir to keep sessions')
    .option('--timeout <ms>', 'Timeout to keep browser open before auto-close (0 = manual close)', (v) => parseInt(v, 10), 0)
    .option('--no-sandbox', 'Disable Chromium sandbox (for CI)')
    .addHelpText('after', `\n\nExamples:\n  # Login and persist a reusable profile directory\n  screenshot login --url https://yourapp.com/login --user-data-dir ./profiles/yourapp\n\n  # Login and save a storage-state JSON (cookies + localStorage)\n  screenshot login --url https://yourapp.com/login --storage ./storage/yourapp.json\n\nNotes:\n  - Close the browser or press Enter in the terminal to finish and save the state.\n  - Use the saved profile or storage file with the capture command.\n`)
    .action(async (opts) => {
      const { chromium } = require('playwright');
      const readline = require('readline');
      const launchArgs = [];
      if (opts.noSandbox) launchArgs.push('--no-sandbox');

      const userDataDir = opts.userDataDir ? path.resolve(process.cwd(), opts.userDataDir) : undefined;
      let context;
      if (userDataDir) {
        context = await chromium.launchPersistentContext(userDataDir, { headless: false, args: launchArgs });
      } else {
        const browser = await chromium.launch({ headless: false, args: launchArgs });
        context = await browser.newContext();
        // stash browser instance for later close
        context.___browserForClose = browser;
      }
      const page = await context.newPage();
      await page.goto(opts.url);
      console.log('Log in using the opened browser window...');

      const waitForUserOrTimeout = () => new Promise((resolve) => {
        if (opts.timeout && opts.timeout > 0) {
          console.log(`The browser will auto-close in ${opts.timeout} ms...`);
          setTimeout(resolve, opts.timeout);
          return;
        }
        console.log('Press Enter here when finished logging in (or Ctrl+C).');
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        rl.on('SIGINT', () => { /* ignore */ });
        rl.question('', () => { rl.close(); resolve(); });
        const onSigint = () => { process.off('SIGINT', onSigint); rl.close(); resolve(); };
        process.on('SIGINT', onSigint);
      });

      await waitForUserOrTimeout();

      const storagePath = path.resolve(process.cwd(), opts.storage);
      const state = await context.storageState();
      fs.writeFileSync(storagePath, JSON.stringify(state, null, 2), 'utf-8');
      console.log('Saved storage state to', storagePath);
      await context.close();
      if (context.___browserForClose) {
        await context.___browserForClose.close();
      }
      process.exit(0);
    });

  program
    .command('capture')
    .description('Capture a screenshot')
    .argument('<url>', 'URL to capture')
    .argument('[output]', 'Output file path (defaults to ./screenshots/<timestamp>_<host>.<ext>)')
    .option('--width <px>', 'Viewport width', (v) => parseInt(v, 10), 1440)
    .option('--height <px>', 'Viewport height (for layout; full-page capture ignores this height)', (v) => parseInt(v, 10), 900)
    .option('--dpr <num>', 'Device pixel ratio (deviceScaleFactor)', (v) => parseFloat(v), 2)
    .option('--format <fmt>', 'png or jpeg', 'png')
    .option('--quality <q>', 'JPEG quality (1-100)', (v) => parseInt(v, 10), 90)
    .option('--wait <state>', 'load|domcontentloaded|networkidle', 'networkidle')
    .option('--wait-ms <ms>', 'Additional wait time after ready', (v) => parseInt(v, 10), 0)
    .option('--wait-selector <selector>', 'Wait for selector to appear before capture')
    .option('--scroll <mode>', 'auto|off', 'auto')
    .option('--max-scrolls <n>', 'Max scroll steps for auto mode', (v) => parseInt(v, 10), 50)
    .option('--max-height <px>', 'Max scrollable height cap for infinite pages', (v) => parseInt(v, 10))
    .option('--timeout <ms>', 'Overall timeout per page operation', (v) => parseInt(v, 10), 60000)
    .option('--hide <selectors>', 'Comma-separated selectors to hide during capture')
    .option('--remove-fixed', 'Convert fixed/sticky elements to static for capture', false)
    .option('--cookies <path>', 'Path to cookies JSON file (Playwright format)')
    .option('--storage <path>', 'Path to Playwright storage state JSON (exported with login command)')
    .option('--user-data-dir <path>', 'Persistent Chromium user data dir to reuse real sessions')
    .option('--user-agent <ua>', 'Custom User-Agent header')
    .option('--header <key: value>', 'Extra HTTP header (repeatable)', (v, prev) => (prev ? [...prev, v] : [v]))
    .option('--no-sandbox', 'Disable Chromium sandbox (for CI)')
    .option('--debug', 'Enable verbose logging and save HTML snapshot on error', false)
    .addHelpText('after', `\n\nExamples:\n  # Basic full-page PNG at DPR 2\n  screenshot capture https://example.com\n\n  # Wider viewport and higher pixel density\n  screenshot capture https://example.com --width 1920 --dpr 3\n\n  # JPEG with quality\n  screenshot capture https://example.com --format jpeg --quality 90\n\n  # Wait for readiness and auto-scroll lazy content\n  screenshot capture https://app.local --wait-selector "#app-ready" --scroll auto\n\n  # Hide banners and neutralize sticky headers\n  screenshot capture https://news.site --hide ".cookie,.chat-widget" --remove-fixed\n\n  # Authenticated capture with stored state or profile\n  screenshot capture https://yourapp.com/dashboard --storage ./storage/yourapp.json\n  screenshot capture https://yourapp.com/dashboard --user-data-dir ./profiles/yourapp\n`)
    .action(async (url, output, opts) => {
      const format = (opts.format || 'png').toLowerCase();
      if (!['png', 'jpeg', 'jpg'].includes(format)) {
        console.error('Invalid --format. Use png or jpeg.');
        process.exit(2);
      }
      const outPath = output ? path.resolve(process.cwd(), output) : defaultOutputPath(url, format === 'jpg' ? 'jpeg' : format);
      const headers = parseHeaders(opts.header);

      let cookies = undefined;
      if (opts.cookies) {
        const cookiePath = path.resolve(process.cwd(), opts.cookies);
        try {
          const txt = fs.readFileSync(cookiePath, 'utf-8');
          cookies = JSON.parse(txt);
        } catch (err) {
          console.error('Failed to read cookies file:', err.message);
          process.exit(2);
        }
      }

      let storageStatePath = undefined;
      if (opts.storage) {
        storageStatePath = path.resolve(process.cwd(), opts.storage);
      }

      const hideSelectors = opts.hide ? opts.hide.split(',').map(s => s.trim()).filter(Boolean) : [];

      try {
        await capturePage({
          url,
          outputPath: outPath,
          viewport: { width: opts.width, height: opts.height },
          deviceScaleFactor: opts.dpr,
          format: format === 'jpg' ? 'jpeg' : format,
          quality: format.startsWith('jpeg') ? opts.quality : undefined,
          waitUntil: opts.wait,
          extraWaitMs: opts.waitMs,
          waitSelector: opts.waitSelector,
          autoScroll: opts.scroll === 'auto',
          maxScrolls: opts.maxScrolls,
          maxHeight: opts.maxHeight,
          timeoutMs: opts.timeout,
          hideSelectors,
          removeFixed: !!opts.removeFixed,
          cookies,
          storageStatePath,
          userDataDir: opts.userDataDir ? path.resolve(process.cwd(), opts.userDataDir) : undefined,
          userAgent: opts.userAgent,
          headers,
          noSandbox: !!opts.noSandbox,
          debug: !!opts.debug,
        });
        console.log('Saved:', outPath);
      } catch (err) {
        console.error('Capture failed:', err && err.stack ? err.stack : err);
        process.exit(1);
      }
    });

  // Default to capture if user invokes root without subcommand
  if (process.argv.length > 2 && !['login', 'capture', '-h', '--help'].includes(process.argv[2])) {
    process.argv.splice(2, 0, 'capture');
  }
  await program.parseAsync(process.argv);
}

run();
