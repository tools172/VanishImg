# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Manifest V3 Chrome extension that toggles hiding/showing all visual media (images, videos, background-images) on any webpage. Supports nested/cross-origin iframes and offers per-tab and global toggle modes.

## Build & Development

No build step. Load the extension unpacked in Chrome:

1. Go to `chrome://extensions/`
2. Enable "Developer mode"
3. Click "Load unpacked" and select this directory
4. After code changes, click the reload icon on the extension card

## Architecture

### File map

| File | Role |
|------|------|
| `manifest.json` | MV3 config: `all_frames: true`, `run_at: document_start`, permissions: `storage`, `tabs`, `webNavigation` |
| `content.js` | Runs in every frame (main + all iframes). Injects hide CSS rules inline, toggles hide class on `<html>`. Dual-channel listener (storage + direct message) |
| `background.js` | Service worker. Manages per-tab state (session storage) and global state (sync storage). Broadcasts toggles via both storage and direct messages to all frames in a tab |
| `popup.html` + `popup.js` | Popup UI with per-tab checkbox and global checkbox |
| `content.css` | Standalone reference copy of the hide CSS rules |

### Communication pattern (dual-channel)

```
Popup ──sendMessage──▶ Background (Service Worker)
                          │
                          ├── Channel 1: chrome.storage.session.set(tab_N_hide)
                          │     └── content.js listens via storage.onChanged
                          │         (works in cross-origin iframes)
                          │
                          └── Channel 2: chrome.tabs.sendMessage per frameId
                                └── content.js listens via runtime.onMessage
                                    (faster, more reliable timing)
```

Dual-channel ensures reliability: if `sendMessage` init fails (service worker waking up), direct channel still works. If `webNavigation.getAllFrames` fails, storage channel still works in all frames.

### Hide mechanism

CSS-based: content script adds class `__ext_auto_hide_media__` to `<html>`. CSS rules:

- `visibility: hidden !important` on `<img>`, `<video>`, `<picture>`, `<svg>`, `<canvas>`, `[poster]`, `<input type="image">`, `<embed>`, `<object>`
- `background-image: none !important` on all descendants including `::before`/`::after` pseudo-elements and `<html>` itself

Inline `<style>` injection avoids CSP restrictions on strict sites. No MutationObserver needed — CSS rules cover dynamically added elements automatically.

### Content script init flow

1. Runs at `document_start` — registers both listeners immediately
2. Waits for `<html>` to exist via MutationObserver
3. Injects CSS `<style>` element
4. Sends `{action: 'init'}` to background with retry (3 attempts, 100ms backoff)
5. On success: stores tabId, applies initial hide state
6. On failure: direct message channel from background still works

### State model

- `global_hide` (sync storage): master default for new tabs. When toggled, propagates to all open tabs
- `tab_N_hide` (session storage): per-tab toggle state. Initialized from `global_hide` on first load
