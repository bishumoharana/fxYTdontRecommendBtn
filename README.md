# fxYTdontRecommendBtn (v3.0)

A Firefox Manifest V3 extension that adds a clean, monochrome **"Don't Recommend Channel"** button directly inside the YouTube watch-page video player (`#movie_player .ytp-right-controls`), with a Fullscreen-safe Confirm popover, Undo toast, real InnerTube feedback syncing, and local feed hiding.

## What's New in v3.0

- **Firefox Manifest V3** (`strict_min_version: "128.0"`) with minimal permissions (`storage` + `https://www.youtube.com/*`).
- **Watch-page player button**: Native-blending monochrome white SVG button placed left of the Settings gear icon in `.ytp-right-controls`.
- **Fullscreen-safe Confirm popover & Undo toast**: Mounted inside `#movie_player` so they work in Default, Theater, and Fullscreen modes without toggling play/pause.
- **Real YouTube feedback syncing**: `page-bridge.js` (MAIN world) passively harvests real "Don't recommend channel" `feedbackToken` values from `/youtubei/v1/browse`, `/youtubei/v1/next`, `/youtubei/v1/search`, and `ytInitialData` across both legacy (`videoRenderer`, `compactVideoRenderer`) and modern (`lockupViewModel`, `listItemViewModel`) payloads, then posts `/youtubei/v1/feedback` using `ytcfg` and `SAPISIDHASH`.
- **Local blocklist & deferred auto-sync**: Immediately hides blocked channels across feeds and optionally syncs them with YouTube when a feedback token later appears.
- **Popup settings & backup**: Dark-mode toolbar popup with toggles (player button, confirm prompt, auto-sync, optional subtle monochrome thumbnail button), blocked channels list with Unblock and sync status, and JSON Export/Import.
- **No more cluttered red emojis** by default.

## Installation (Temporary Add-on)

1. Open Firefox and navigate to `about:debugging`.
2. Click **This Firefox**.
3. Click **Load Temporary Add-on...** and select `manifest.json` from this repository.

## Development & Tests

Run the unit tests for token harvesting (Node.js 18+):

```bash
node --test tests/harvest.test.mjs
```

## License

This project is licensed under the [MIT License](LICENSE).
