# ไทยDM for Firefox

A Firefox-only companion add-on for the ไทยDM desktop download manager. It talks to the app over the loopback bridge at `http://127.0.0.1:17890`. You can change the port in Settings.

## Why a separate Firefox build?

The cross-browser extension in `../extension/` only finds a download *after* the browser has started it, then cancels it. Firefox still supports **blocking `webRequest`** in Manifest V3, so this build can do better:

| | Cross-browser `extension/` | `extension-firefox/` |
|---|---|---|
| Catches downloads | After Firefox starts them (`downloads.onCreated`) | **Before** Firefox starts them (`webRequest.onHeadersReceived`) and falls back to `downloads.onCreated` |
| Detection | URL extension or size | `Content-Disposition`, MIME type, real `Content-Length`, file extension |
| Blank tabs from `target=_blank` download links | Left open | Closed automatically |
| Right-click menu | Link / video / audio | Link / video / audio / image, **tab strip** ("Send tab to ไทยDM"), "Grab video from this page" on video sites |
| Settings page | — | Bridge port, file types, size limits, excluded sites, private windows, auto-start, button on/off, notifications |
| Keyboard shortcuts | — | `Alt+Shift+D` send tab, `Alt+Shift+T` turn capture on/off |
| Other | — | Toolbar badge shows **OFF** while capture is paused. Light and dark themes. |

When ไทยDM isn't running, Firefox downloads normally. Nothing gets lost.

## Install (development)

1. Start the ไทยDM desktop app.
2. In Firefox, open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and pick `extension-firefox/manifest.json`.

Temporary add-ons are removed when Firefox restarts. For a permanent install, the add-on must be signed by Mozilla (see below).

## Package & publish

```bash
npm run package:firefox          # → dist/thaidm-firefox-<version>.xpi (unsigned)
npx web-ext lint -s extension-firefox
npx web-ext sign -s extension-firefox --channel=unlisted --api-key=… --api-secret=…   # self-distributed, signed
```

To list the add-on publicly, upload the `.xpi` at https://addons.mozilla.org/developers/.

## Permissions

| Permission | Why |
|---|---|
| `webRequest`, `webRequestBlocking`, `<all_urls>` | Look at response headers to spot downloads on any site and stop them before Firefox saves them. Also lets the add-on reach `127.0.0.1`. |
| `downloads` | Safety net: hand off downloads that started anyway, then cancel them in Firefox. |
| `menus` | Right-click "Download with ไทยDM" items. |
| `tabs` | Read the current tab's address for "Send this tab". |
| `storage` | Save settings. |
| `notifications` | Confirm what was sent to ไทยDM. |

The add-on sends data only to the ไทยDM app on your own computer (`127.0.0.1`). It collects nothing, so the manifest declares `data_collection_permissions: none`.

## Requirements

Firefox 140 or newer (desktop). This also covers Firefox ESR 140. Firefox for Android isn't supported because it has no `downloads` API.

## Known limitations

- The bridge receives the URL, filename, referrer and user agent, but **not cookies**. Downloads that need you to be signed in to a site (some file hosts or private links) may fail in ไทยDM. Exclude those sites in Settings, or add cookie forwarding to the bridge.
- Downloads that use POST, `blob:` or `data:` can't be handed off. Firefox keeps them.
