# The Cap - iOS (phase 1, unsigned)

Native Swift shell reusing the exact shared `app.js`/`chat.js` web layer the phone and PC
builds already run (copied verbatim into `TheCapiOS/Web/`, only `ios-bridge.js` is new).

## What phase 1 does
- Loads the real app UI in a `WKWebView` (file:// load of the bundled Web folder - no network
  needed to boot).
- `window.AndroidApi.call` implemented via a `capbridge://` custom URL scheme + synchronous
  XHR, exactly mirroring how Android's own `JavascriptInterface` call is itself synchronous -
  `android-bridge.js` already handles the `{"__async":id}` + later `window.__capAsync` pattern
  for slow calls, so `Bridge.swift` reuses that contract rather than inventing a new one.
- Account sign-in/sign-up/sign-out and session status (`auth_*`), same Supabase endpoints
  the other two platforms call, same JSON shapes.
- Chats: `chat_seal`/`chat_open` (AES-GCM, iOS Keychain-held key - same wire format as
  Android's Keystore-backed version and PC's DPAPI-backed version), `chat_notif` (local pref
  only, see gaps), `chat_http` (talks to the live `cap-chat` Worker with the same path
  allow-list and 401-refresh-retry as `ChatNative.kt`/`chat.py`).
- Basic video playback via `AVPlayer` (`play_native` -> full-screen `AVPlayerViewController`).

## What phase 1 deliberately does NOT do yet
- **No `chat_rt`** (native instant-alert socket) - `chat.js` already degrades gracefully
  without it (same as the PC build today), so Chats works, just without the sub-2s push.
- **No real push notifications** - needs the paid $99/yr Apple Developer Program for the
  `aps-environment` entitlement; phase 1 ships with none so it stays free-Apple-ID
  installable.
- **No torrent engine, no Tor/DoH routing, no Nearby Sharing, no Car Mode, no Tube/anime/
  manga/books/reader native pieces.** Those JS calls go to the bridge's `default: return
  "null"` case. The shared JS is written to tolerate a missing/null result from other
  platforms already (it runs on Android, PC and now this), so the UI should not crash - it
  will just show those features as empty/unavailable. This has NOT been click-tested screen
  by screen; expect some rough edges beyond Chats/sign-in/playback.
- **No libVLC/VLCKit fallback** - only formats `AVFoundation` already decodes natively
  (H.264/HEVC/AAC, HLS) will play.

## Build (no Mac needed for this step)
`.github/workflows/build-ios.yml` runs on GitHub's free macOS runners: installs `xcodegen`,
generates the `.xcodeproj` from `project.yml`, builds unsigned for a generic iOS device, and
uploads `TheCapiOS-unsigned.ipa` as a workflow artifact. Push to `main` or run it manually from
the Actions tab.

## Sign + install (needs YOUR Apple ID + a physical iPhone - neither exists in this repo)
Download the `TheCapiOS-unsigned-ipa` artifact from the latest successful run, then on Windows:
1. Install [Sideloadly](https://sideloadly.io/) (Windows-native, no Mac needed for this step).
2. Plug in the iPhone, open Sideloadly, drag in `TheCapiOS-unsigned.ipa`.
3. Sign in with an Apple ID when prompted (a free one works; re-install needed every 7 days,
   or ~1 year with a paid $99/yr Developer account).
4. Install. On the iPhone: Settings > General > VPN & Device Management > trust the
   certificate once.

## Known unknowns (nothing below has been run on a real device - no Mac, no iPhone, here)
- The `xcodebuild`/`xcodegen` commands above have not been executed locally (impossible on
  Windows); they will be validated for real the first time the GitHub Actions workflow runs,
  which is the actual compiler check this phase gets before a device exists to test on.
- The synchronous-XHR bridge trick is a known-working WKWebView pattern but has not been
  exercised against this app's real call volume/timing.
- Chat crypto (`chat-crypto.js`) is unmodified JS and should behave identically to the other
  two platforms, but X3DH/Double Ratchet session setup has not been run end-to-end against
  this Swift bridge specifically.
