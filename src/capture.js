const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function injectStabilityCSS(page) {
  const css = `
    *, *::before, *::after { animation: none !important; transition: none !important; }
    html { scroll-behavior: auto !important; }
    ::-webkit-scrollbar { display: none !important; }
  `;
  await page.addStyleTag({ content: css });
}

async function hideElements(page, selectors) {
  if (!selectors || selectors.length === 0) return;
  const js = `(() => {
    const selectors = ${JSON.stringify(selectors)};
    for (const sel of selectors) {
      try {
        document.querySelectorAll(sel).forEach(el => { el.style.visibility = 'hidden'; el.style.opacity = '0'; });
      } catch {}
    }
  })()`;
  await page.evaluate(js);
}

async function neutralizeFixedElements(page) {
  const js = `(() => {
    const all = Array.from(document.body.querySelectorAll('*'));
    for (const el of all) {
      const cs = window.getComputedStyle(el);
      if (cs.position === 'fixed' || cs.position === 'sticky') {
        el.dataset.__orig_position = cs.position;
        el.style.position = 'static';
        el.style.top = 'auto';
        el.style.bottom = 'auto';
      }
    }
  })()`;
  await page.evaluate(js);
}

async function autoScrollToBottom(page, { maxScrolls = 50, maxHeight }) {
  return page.evaluate(async ({ maxScrolls, maxHeight }) => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    let lastHeight = -1;
    let sameCount = 0;
    for (let i = 0; i < maxScrolls; i++) {
      const height = document.documentElement.scrollHeight;
      if (maxHeight && height > maxHeight) break;
      window.scrollTo({ top: height, behavior: 'instant' });
      await sleep(250);
      // Trigger lazy images by forcing layout
      void document.body.getBoundingClientRect();
      await sleep(250);
      const newHeight = document.documentElement.scrollHeight;
      if (newHeight === height) {
        sameCount++;
      } else {
        sameCount = 0;
      }
      if (sameCount >= 2) break;
      lastHeight = newHeight;
    }
  }, { maxScrolls, maxHeight });
}

async function waitForFonts(page) {
  try {
    await page.evaluate(async () => {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
    });
  } catch {}
}

function ensureDirSync(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

async function saveHTMLSnapshot(page, outPath) {
  try {
    const html = await page.content();
    const target = outPath.replace(/\.(png|jpe?g)$/i, '.html');
    ensureDirSync(path.dirname(target));
    fs.writeFileSync(target, html, 'utf-8');
  } catch {}
}

async function capturePage(options) {
  const {
    url,
    outputPath,
    viewport = { width: 1440, height: 900 },
    deviceScaleFactor = 2,
    format = 'png',
    quality,
    waitUntil = 'networkidle',
    extraWaitMs = 0,
    waitSelector,
    autoScroll = true,
    maxScrolls = 50,
    maxHeight,
    timeoutMs = 60000,
    hideSelectors = [],
    removeFixed = false,
    cookies,
    storageStatePath,
    userDataDir,
    userAgent,
    headers = {},
    noSandbox = false,
    debug = false,
  } = options;

  const launchArgs = [];
  if (noSandbox) launchArgs.push('--no-sandbox');

  let browser = null;
  let context = null;
  if (userDataDir) {
    // Persistent context keeps sessions between runs
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: true,
      args: launchArgs,
      viewport,
      deviceScaleFactor,
      userAgent,
      extraHTTPHeaders: Object.keys(headers).length ? headers : undefined,
    });
  } else {
    browser = await chromium.launch({ headless: true, args: launchArgs });
    context = await browser.newContext({
      viewport,
      deviceScaleFactor,
      userAgent,
      extraHTTPHeaders: Object.keys(headers).length ? headers : undefined,
      storageState: storageStatePath || undefined,
    });
  }

  if (cookies && Array.isArray(cookies) && cookies.length > 0) {
    try {
      await context.addCookies(cookies);
    } catch (err) {
      if (debug) console.warn('Failed to add cookies:', err.message);
    }
  }

  const page = await context.newPage();

  if (debug) {
    page.on('console', (msg) => {
      try { console.log('[console]', msg.type(), msg.text()); } catch {}
    });
    page.on('pageerror', (err) => console.warn('[pageerror]', err.message));
    page.on('requestfailed', (req) => console.warn('[requestfailed]', req.url(), req.failure()?.errorText));
  }

  try {
    await page.goto(url, { waitUntil, timeout: timeoutMs });

    await injectStabilityCSS(page);

    if (hideSelectors.length) {
      await hideElements(page, hideSelectors);
    }

    if (removeFixed) {
      await neutralizeFixedElements(page);
    }

    if (autoScroll) {
      await autoScrollToBottom(page, { maxScrolls, maxHeight });
    }

    await waitForFonts(page);

    if (waitSelector) {
      await page.waitForSelector(waitSelector, { timeout: timeoutMs });
    }

    if (extraWaitMs && extraWaitMs > 0) {
      await delay(extraWaitMs);
    }

    ensureDirSync(path.dirname(outputPath));

    const screenshotOpts = {
      path: outputPath,
      fullPage: true,
      type: format,
    };
    if (format === 'jpeg' && typeof quality === 'number') {
      screenshotOpts.quality = Math.max(1, Math.min(100, quality));
    }

    await page.screenshot(screenshotOpts);
  } catch (err) {
    if (debug) {
      await saveHTMLSnapshot(page, outputPath);
    }
    throw err;
  } finally {
    await context.close();
    if (browser) {
      await browser.close();
    }
  }
}

module.exports = { capturePage };
