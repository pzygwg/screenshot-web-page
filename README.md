# screenshot-web-page

Little CLI to capture full-page, high-quality screenshots of web pages using Playwright.

## Install

```bash
git clone https://github.com/pzygwg/screenshot-web-page.git
cd screenshot-web-page
npm install
# Playwright will download Chromium automatically (postinstall)
```

## Quick start

```bash
# Basic capture (PNG, DPR 2, 1440px width)
node bin/screenshot https://example.com

# Wider viewport and higher DPR
node bin/screenshot capture https://example.com --width 1920 --dpr 3

# JPEG with quality
node bin/screenshot capture https://example.com --format jpeg --quality 90
```

Default output directory: `./screenshots` with timestamped filenames.

## Page readiness and stability

- `--wait load|domcontentloaded|networkidle` (default: `networkidle`)
- `--wait-selector "#app-ready"` to wait for an element
- `--wait-ms 1000` extra delay
- Auto-scrolls by default to trigger lazy-loaded content; control with `--scroll auto|off`, `--max-scrolls`, `--max-height`
- Injects CSS to disable animations and smooth scrolling
- `--hide ".cookie,.chat"` and `--remove-fixed` to avoid sticky overlays

## Authenticated pages

Two recommended approaches:

1) Persistent profile directory

```bash
# Open a real browser, log in, then press Enter in the terminal to save
node bin/screenshot login --url https://yourapp.com/login --user-data-dir ./profiles/yourapp

# Reuse the profile for captures
node bin/screenshot capture https://yourapp.com/dashboard --user-data-dir ./profiles/yourapp
```

2) Storage-state JSON (cookies + localStorage)

```bash
# Save storage state after logging in
node bin/screenshot login --url https://yourapp.com/login --storage ./storage/yourapp.json

# Use it for captures
node bin/screenshot capture https://yourapp.com/dashboard --storage ./storage/yourapp.json
```

You can also pass `--cookies cookies.json` if you already have cookies in Playwright format.

## Other options

- `--user-agent`, `--header "Key: Value"` (repeatable)
- `--no-sandbox` for CI
- `--debug` saves HTML on error and logs console events

## CLI help

```bash
screenshot --help
screenshot login --help
screenshot capture --help
```

## Notes

- Playwright runs its own Chromium. Your regular browser session isn’t shared automatically; use `login` + `--user-data-dir` or `--storage` to reuse auth.
- If a page is infinite scroll, use `--max-scrolls` or `--max-height` to cap the capture.
- For extremely tall pages that exceed browser bitmap limits, the tool will throw. Future versions may add segmented stitching fallback.
