# browser-session-ctl

Drive the Chrome window you already have open from the shell — including third-party sites you do not own.

This is not Selenium. Selenium starts a new browser. This loads an unpacked extension into your current session, so a local agent can click, type, and read the same tabs, cookies, and logins you are already using.

This makes it well suited to pairing with an AI coding agent — Claude Code, Cursor, or similar — that already runs shell commands on your machine. Rather than the agent driving a separate, logged-out browser instance, it drives the same Chrome window and tabs you have open, with your existing sessions, so it can read a page you're looking at, fill a form on a site you're already signed into, or hand off a browser task mid-flow without you re-authenticating anywhere.

```
you / agent  --HTTP-->  sidecar :8765  --WebSocket-->  Chrome extension  -->  any http(s) tab
```

The extension asks for access to all websites because the agent has to work on arbitrary pages. It only accepts commands from `127.0.0.1`, and the sidecar refuses requests that come from a web page: send `/command` as `application/json`, without an `Origin` header. Only a `chrome-extension://` origin may connect to `/extension`.

## License

[MIT](LICENSE).

It can read and act on whatever is in the Chrome profile where you install it. The extension is shipped as plain JavaScript, so you can inspect the code that sees those tabs.

## 1. Start the sidecar

In this repo:

```bash
npm install
npm start
```

Leave that terminal running. You should see:

```
Sidecar listening on http://127.0.0.1:8765
```

If something else is already bound to port 8765, stop it first. The extension cannot connect until this process is up.

## 2. Use a separate Chrome profile

Load this extension in a **new Chrome profile**, not the one you use for email, banking, or work.

The agent can snapshot, click, and read every `http(s)` tab in the profile where the extension is installed. A dedicated profile keeps it away from cookies, logins, and tabs you do not want it to see by accident.

1. In Chrome, click your profile picture (top right) → **Add** → create a profile, for example `Agent`.
2. Open that profile (a new Chrome window). Do all remaining steps in **that** window only.
3. Sign into only the sites this agent should use.

Do not install the extension in your everyday profile.

### Several profiles, one sidecar

You can install the extension in more than one Chrome profile (say one signed in to Google Ads and one for everything else) and point them all at the same sidecar. Each profile generates a stable id the first time it runs and shows up as `profile-xxxx`; rename it in the toolbar popup (**Profile name**, then **Reconnect**).

```bash
browser-session-ctl profiles                      # who is connected: id, label, connectedAt
browser-session-ctl --profile ads tabs            # pick one by name, id, or unique prefix (-p ad)
BROWSER_SESSION_CTL_PROFILE=ads browser-session-ctl snapshot
```

With one profile connected you can omit `--profile`. With several connected and none chosen, the command fails and lists the names rather than guessing. Raw HTTP callers pass `"profile"` in the `/command` body. Plugins are stored per profile, so `plugin-load` / `plugin-unload` only affect the profile you target.

## 3. Load the unpacked extension

In the Agent profile window:

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** (top left). Do not click **Update** — that button checks the Chrome Web Store and will not load this folder.
4. Select the `extension/` directory in this repo (the folder that contains `manifest.json`, not the repo root).
5. Chrome will warn that the extension can read and change all your data on all websites. That is required for third-party sites. Allow it only on a machine you trust.
6. Confirm the card says **browser-session-ctl** and the toggle is on.

After you change extension files later, click the circular **reload** arrow on that card (next to the on/off switch). The version in `extension/manifest.json` should match the version on the card. **Update** at the top of the page is the wrong button.

## 4. Confirm it is connected

1. Open a normal `https://` tab. Chrome settings, `chrome://` pages, and the Web Store cannot be scripted.
2. In a second terminal, from this repo:

```bash
npm run ctl -- status
```

You want:

```json
{
  "ok": true,
  "extensionConnected": true,
  "port": 8765
}
```

`profiles` lists every connected Chrome profile; `page` is included only when exactly one is connected or you pass `--profile`.

If `extensionConnected` is `false`, the sidecar is not running, the extension is disabled, or you still need to reload the unpacked build.

There is no **Reconnect** button on `chrome://extensions`. That page only has Details, Remove, Errors, and the reload arrow. Reconnect lives in the toolbar popup: puzzle-piece icon → pin **browser-session-ctl** → click the icon. You usually do not need it. Connection happens on its own once both the sidecar and the extension are running.

The toolbar badge shows **on** or **off**.

## Global command

`doc/browser-session-ctl` is an example wrapper that runs `npm run ctl` in this repo, from any working directory. Copy it to `~/bin`, then edit `DEFAULT_ROOT` to your clone (or set `$BROWSER_SESSION_CTL_ROOT`):

```bash
cp doc/browser-session-ctl ~/bin/browser-session-ctl
chmod +x ~/bin/browser-session-ctl
```

Then, from anywhere:

```bash
browser-session-ctl status
browser-session-ctl snapshot
```

`~/bin` must be on your `PATH`.

## Commands

```bash
browser-session-ctl tabs
browser-session-ctl active
browser-session-ctl open https://example.com
browser-session-ctl nav https://example.com
browser-session-ctl snapshot
browser-session-ctl click e4
browser-session-ctl click "Sign in"
browser-session-ctl options e9
browser-session-ctl type e2 hello@example.com
browser-session-ctl press Enter
browser-session-ctl text
browser-session-ctl upload e12 "$PWD/photo.jpg"
browser-session-ctl screenshot /tmp/page.png
browser-session-ctl console --text
```

`images` lists the page's loaded `<img>`s (`index`, `url`, `width`, `height`, `alt`), and with `--save DIR` downloads each **original file** into `DIR` as `image-<index>.<ext>`:

```bash
browser-session-ctl images --min-size 200
browser-session-ctl images --selector ".article img" --scroll --save ./out --prefix ticket
browser-session-ctl images --index 2,4 --save ./out
```

`--selector CSS` limits which images (default `img`), `--min-size N` skips images smaller than N px, `--index I,J` picks from the listing, and `--scroll` first walks the page's main scroller top to bottom so lazy or virtualized images render (the scroll position is restored). Sites often display a resized copy, so for each image it looks for the full-size file (the widest `srcset` candidate, a link around the image that points at an image file, or `data-original` / `data-full` / `data-large-file` / `data-orig-file` / `data-zoom-src` / `data-src`) and downloads that, falling back to the displayed URL; listings show it as `originalUrl` and `--save` reports `source: original|displayed`. `--url U` (repeatable) downloads exactly those URLs. The bytes are fetched by the extension's service worker, which has `<all_urls>` host permission, so the page's CORS rules don't apply and the site's cookies are sent. If that fetch fails, it falls back to a `crossOrigin="anonymous"` canvas export (PNG) from the page, and an image neither path can read comes back with an `error`. Only `<img>` elements are covered, not CSS backgrounds.

`type` dispatches synthetic DOM events (same as a page script calling `dispatchEvent`), which is indistinguishable from real typing on almost every site. A rare field is wired to only react to trusted, OS-generated keystrokes and will silently revert anything `type` sets. For that case there's `type-trusted`, which drives the same field through the Chrome DevTools Protocol so Chrome itself generates the key events:

```bash
browser-session-ctl type-trusted e51 "Annhurst"
browser-session-ctl type-trusted e51 "Annhurst" --submit
browser-session-ctl type-trusted e51 "more text" --no-clear
```

It briefly attaches `chrome.debugger` to the tab for the call (you'll see Chrome's "is being debugged" bar) and detaches right after. Reach for `type` first; only fall back to `type-trusted` once you've confirmed a field is actually reverting `type`'s input.

`scroll-trusted` is the same idea for scrolling: it sends real mouse-wheel events through the DevTools Protocol, for panes that load more (infinite scroll, chat history) only on a genuine wheel gesture and ignore `scroll` / `scrollTop` changes. It wheels over the centre of `--selector`, `--ref` or `--name` (default: the viewport) and reports the scroller's position before and after. Plugins call `bsc.scrollTrusted({ selector, direction, amount })`.

```bash
browser-session-ctl scroll-trusted up 3000 --selector '#story-viewport'
browser-session-ctl scroll-trusted down            # 600px over the middle of the page
browser-session-ctl scroll-trusted right 400 --ref e12 --step 80
```

`moved` is the change in the scroller's `scrollTop` (`scrollLeft` for left/right), and `grew` is how much its `scrollHeight` increased, a handy "did it load more?" signal. A chat-style pane can have a negative `scrollTop` (0 is the newest end), so up is more negative there. Needs the tab visible, like all input commands.

`upload` puts local files into a file input, which neither a page script nor `click` can do. Give a snapshot ref, or `--selector` matching exactly one input (it may be hidden):

```bash
browser-session-ctl upload e12 "$PWD/photo.jpg"
browser-session-ctl upload --selector 'input[type=file]' "$PWD/a.pdf" "$PWD/b.pdf"
```

The global wrapper runs from this repo's folder, so a relative path is looked up there: give absolute paths.

Chrome reads the files itself through the DevTools Protocol, so this attaches `chrome.debugger` for the call, like `type-trusted`, and needs **Allow access to file URLs** on the extension's Details page. A page may start sending the files as soon as they are chosen. Plugins call `bsc.setFiles({ selector, files })` with absolute paths.

`open [url]` creates a new tab and prints its `id` right away, so you can target it with `--tab <id>` on the very next command without first running `tabs` to look it up. Add `--background` to open it without switching focus. If the currently active tab is blank (`about:blank` or a fresh new-tab page), it reuses that tab instead of opening another one. By default it also turns `annotate` on for the page it opens — see `config annotate-new-tabs` below to change that.

```bash
browser-session-ctl open https://example.com
# { "id": 123456789, "windowId": ..., "title": "Example Domain", "url": "https://example.com/" }
browser-session-ctl snapshot --tab 123456789
```

By default every command uses the **currently active tab** — the selected tab in the Chrome window you last focused. That is looked up again on each command; the sidecar does not remember a tab.

Pass `--tab <id>` only when you want a different tab. It is optional and can go before or after the command:

```bash
browser-session-ctl tabs
browser-session-ctl snapshot --tab 123456789
browser-session-ctl click e4 --tab 123456789
```

Screenshot of a background `--tab` will briefly focus that tab (Chrome can only capture what is on screen).

`status` also describes the active page, including whether it is a React page; on React pages `click`, `type` and `press` automatically drive React's own handlers (see [doc/react.md](doc/react.md); `--dom` forces plain DOM events).

Sites built on Angular are covered too: `browser-session-ctl angular detect` says whether a page is Angular (Ivy), AngularJS or AngularDart and which hooks it exposes, and `angular whenStable` waits for the app to settle (see [doc/google-ads.md](doc/google-ads.md)).

`snapshot` lists visible controls with refs (`e1`, `e2`, …). Snapshot, act, then snapshot again. On sites you do not control the DOM changes; stale refs fail on purpose.

`options` reads every choice on a dropdown from the DOM (`<select>` options, listbox items, custom menus). If the menu is closed and empty, it opens the control and slurps again.

`annotate on` overlays a small status pill in the bottom-right corner of the page showing the last time this tab was controlled, and updates it on every subsequent command. It has three states: **yellow with a bright red border and a pulse** the instant a command fires, settling to **plain yellow** a few seconds later (still under control, just not that instant), and fading to **black** after 2 minutes with no commands at all. While it's on, every command also flashes the tab's favicon to the extension's own icon (a dark lightning bolt on a bright yellow circle) for the same few seconds as the border — both share one timer (`FLASH_MS`, 5s) that resets on every new command, so back-to-back activity keeps them up rather than letting them flicker. `annotate off` removes both. It is **per tab**: a reload or in-tab navigation puts the bar back. `open` marks the new tab when `annotate-new-tabs` is on. It only paints on a normal `http(s)` page already showing content — like the rest of the commands, it refuses a blank or restricted tab (`about:blank`, a fresh new-tab page, `chrome://…`).

```bash
browser-session-ctl annotate on
browser-session-ctl annotate off
```

`config annotate-new-tabs [on|off]` is a persistent global setting (stored in the extension, survives restarts) controlling whether `open <url>` automatically turns `annotate` on for the page it opens. **Default: on.** Run it with no value to read the current setting. Run `config` with no setting name at all to print every global setting at once.

```bash
browser-session-ctl config
browser-session-ctl config annotate-new-tabs
browser-session-ctl config annotate-new-tabs off
```

### Console output

`console` prints what the tab's page logged, so you can check that a script ran, see why a request failed, or confirm what an integration (analytics, an SDK, a payment widget) did on a click. It captures:

- `console.log` / `info` / `warn` / `error` / `debug` / `trace` / `assert`, with arguments formatted as DevTools would (objects, arrays, errors with stacks, `%s %d %c` substitution);
- uncaught exceptions and **unhandled promise rejections**;
- **failed resource loads**: a `<script>`, stylesheet or image that was blocked, 404'd or refused (this is how an ad blocker or a CSP shows up);
- **Content-Security-Policy violations**.

```bash
browser-session-ctl console --text                          # everything this tab has logged
browser-session-ctl console --level error,warn --text       # only problems
browser-session-ctl console --grep gtag --text              # substring, or /regex/ (case-insensitive)
browser-session-ctl console --since 42                      # only what is newer than seq 42
browser-session-ctl console --wait 2000 --grep alf-track    # sleep 2s first, then read
browser-session-ctl --tab 123456789 console --clear         # read another tab, then empty its log
```

Without `--text` the result is JSON: `{ tabId, url, total, returned, lastSeq, messages: [{ seq, time, level, text }] }`. Every message has a per-tab `seq`; pass the `lastSeq` of one call as `--since` to read only what is new. A message with `level: "page"` marks where each page load began.

How it works, and what to expect:

- **Recorded as it happens, no debugger bar.** A small hook runs in the page's own world at `document_start` and wraps the console methods (the original still runs), so output from the very first script is kept. It does not use `chrome.debugger`.
- **The log survives navigation.** The extension keeps the last 1000 messages per tab, across page loads, so the output of a click that *leaves* the page is still there afterwards. It also survives the extension's service worker going to sleep, and is dropped when the tab closes.
- **Tabs that were open before the extension loaded** have no hook yet. The first `console` call attaches it on demand and says so (`hookedLate`, plus a note); only output from then on is recorded. Reload the tab, or open the page fresh, to capture from page start.
- **After `reload-extension`**, tabs that are already open keep working: the next `console` call re-attaches the forwarder and recovers what the page still has buffered (500 entries) without duplicates.
- Top frame only (iframes are not captured). `console.table`, `dir`, `group`, `count` and `time` are not recorded. Page scripts can read and replace the hook, so treat the log as diagnostic, not as evidence against a hostile page. It is read from `http://`, `https://` and `file://` pages only.

Plugins can read it too: `await bsc.console({ level: "error,warn", grep: "gtag", since: 40 })` returns the same object as the JSON output.

JSON works too:

```bash
curl -s http://127.0.0.1:8765/command \
  -H 'content-type: application/json' \
  -d '{"method":"page.snapshot"}'
```

## Plugins

Plugins let you run your own JS against a tab's page — for sites the built-in commands don't cover. A plugin is a JS file that defines a class named `Plugin`. There are two operations; neither requires reloading the extension when **plugin** source changes (reload only when you change `extension/` itself: manifest, background, content). Writeup: [doc/plugins.md](doc/plugins.md).

**runtime-load** (`plugin-load`) — persist the source in the extension. After that, every current and future tab has the namespace until `plugin-unload`. First `plugin.<namespace> …` for a file in this repo's `plugins/` does this for you.

**inject-load** (`plugin-inject`, and every `plugin.<namespace> …`) — read the file on disk, replace the same stored source (tabs inherit the new bytes), rewrite `extension/runtime-plugins/<namespace>.js`, and inject it into the tab you are driving. A load or inject **taints** every tab so the next use gets a new instance. Edit the plugin, run a command (or `plugin-inject`); no extension reload.

This repo ships these in `plugins/` (auto runtime-loaded on first use, inject-loaded on every command):

- **jupyter-notebook** — list, edit, and run cells in a Jupyter Notebook 7 / JupyterLab tab. Writeup: [doc/jupyter-notebook.md](doc/jupyter-notebook.md).
- **expedia** — search Expedia flights, sort, filter by departure time, dismiss the stale-price overlay, and read the offer list. Writeup: [doc/expedia.md](doc/expedia.md).
- **edreams** — search eDreams flights (which includes easyJet, Ryanair, Wizz, …), sort, filter by airline, dismiss the cookie modal, and read the offer list. Writeup: [doc/edreams.md](doc/edreams.md).
- **easyjet** — search easyjet.com flights by filling its homepage form, read the flight tiles, and follow partner routes to Connections by easyJet. Writeup: [doc/easyjet.md](doc/easyjet.md).
- **allegiant** — search allegiantair.com directly (Allegiant is not on Expedia/eDreams), then read departing/returning flights. Writeup: [doc/allegiant.md](doc/allegiant.md).
- **google-flights** — search Google Flights, sort cheapest/best/fastest, and read the departing-flight list. Writeup: [doc/google-flights.md](doc/google-flights.md).
- **google-ads** — Google Ads Keyword Planner: run "Discover new keywords" searches (optionally filtered by a site), then read, sort and page through the ideas as records. The Keyword Planner methods are read-only; it also has three general helpers for any ads.google.com page (`reveal`, `fill`, `follow`), and `fill` writes into a form field. Writeup: [doc/google-ads.md](doc/google-ads.md).
- **ryanair** — search Ryanair (`/trip/flights/select`), read outbound/return cards, pick a day or fare. Writeup: [doc/ryanair.md](doc/ryanair.md).
- **notion** — search Notion, open a page, read its comments, and read a page's whole body as markdown (scrolls through Notion's lazily rendered blocks and opens collapsed toggles). Writeup: [doc/notion.md](doc/notion.md).
- **kayak** — search Kayak rental cars by airport and dates, filter by car class, read every car with each booking site's total. Writeup: [doc/kayak.md](doc/kayak.md).
- **linkedin** — search LinkedIn people (name, degree, headline, location, mutual connections), and select a Page you administer to draft a post as it. Never publishes. Writeup: [doc/linkedin.md](doc/linkedin.md).
- **upwork** — search Upwork freelancers (keywords, hourly rate, badge, country) and read the result tiles. Read-only. Writeup: [doc/upwork.md](doc/upwork.md).
- **dollar** — dollar.com helpers: dismiss the email opt-in popup, read Locations search results. Writeup: [doc/dollar.md](doc/dollar.md).
- **play-console** — get around Google Play Console: switch apps, open sidebar and account pages, select tabs, read the page, see which builds are on which track and who can test them, and release: upload an app bundle, read the preview's stats and, as a separate step, publish. Writeup: [doc/play-console.md](doc/play-console.md).
- **google-play** — the buyer's side of Google Play: the signed-in account and the order history with order ids, prices and refunded state. Read-only. Writeup: [doc/google-play.md](doc/google-play.md).
- **jewishgen** — fill and submit JewishGen Global Search (surname, given name, town, region, match type) and read the partner links; record rows need a signed-in account. Read-only. Writeup: [doc/jewishgen.md](doc/jewishgen.md).
- **upwork-messages** — read and search Upwork Messages: list rooms, load a whole conversation (older history included), export every room, and find text across them. Read-only. Writeup: [doc/upwork-messages.md](doc/upwork-messages.md).
- **facebook** — list a post's photos and walk its photo viewer to collect every full-size image (including ones hidden behind "+N"); pair with `images --url … --save` to download. Videos are skipped. Read-only. Writeup: [doc/facebook.md](doc/facebook.md).
- **meetup** — read the member rows a Meetup group page shows: name, profile link, role, join date and last visit. The paid full list is not bypassed. Read-only. Writeup: [doc/meetup.md](doc/meetup.md).
- **slack** — Slack web client: list DMs, tell apart people with the same display name, read a conversation, draft and send a direct message (refusing slash commands and ambiguous recipients). Writeup: [doc/slack.md](doc/slack.md).
- **uspto** — USPTO Patent Center: look up patents and applications, track status and maintenance fees, read transaction history, documents and continuity. Read-only; needs a signed-in Patent Center tab. Writeup: [doc/uspto.md](doc/uspto.md).

```bash
browser-session-ctl plugin.<namespace> <method> [args...]
```

The part after `plugin.` is the namespace, and the first positional argument is a method name on that namespace's `Plugin` instance; anything after it is passed straight through as that method's arguments (as strings).

```bash
browser-session-ctl plugin.jupyter-notebook cells
browser-session-ctl plugin.jupyter-notebook get 2
browser-session-ctl plugin.jupyter-notebook set 2 "print('hi')"
browser-session-ctl plugin.jupyter-notebook run 2
```

Every plugin should implement a `help()` method describing its own methods and usage. Omit the method name entirely and it's called for you:

```bash
browser-session-ctl plugin.jupyter-notebook
# falls back to that plugin's help() if it has one
```

**The extension git tree never ships plugin logic.** A namespace exists in the extension once it has been runtime-loaded — stored in extension local storage. This repo ships plugins as plain source in `plugins/` (outside `extension/` entirely). The CLI bridges the two: the first `plugin.<namespace> …` runtime-loads `plugins/<namespace>.js` if the extension does not already have it, then inject-loads that file into the tab. Later commands inject-load again from disk (so edits apply) and do not need another `plugin-load`.

```bash
browser-session-ctl plugin.jupyter-notebook cells
# first time: runtime-load from plugins/jupyter-notebook.js, then inject-load and invoke
# later: inject-load from disk and invoke — no chrome://extensions reload
```

You can also runtime-load your own file — it does not need to live in this repo, and it takes priority over a same-named file in `plugins/`:

```bash
browser-session-ctl plugin-load my-thing ./my-thing.js
browser-session-ctl plugin.my-thing foo bar
browser-session-ctl plugin-inject my-thing ./my-thing.js   # probing: push the edited file into this tab
browser-session-ctl plugin-unload my-thing
browser-session-ctl plugin-list
```

`plugin-load <namespace> <file.js>` is runtime-load: store the source on the extension so every tab inherits it. Re-running it replaces that stored source. `plugin-inject <namespace> [file.js]` updates the **same** stored source from disk, then injects into this tab (file defaults to `plugins/<namespace>.js`). `plugin-list` shows `loaded` (extension-level) and `inRepo`. `plugin-unload` drops the persisted namespace.

`doc/hello-world-plugin.js` is a minimal runnable example:

```bash
browser-session-ctl plugin-load hello doc/hello-world-plugin.js
browser-session-ctl plugin.hello greet Boris
# edit the file, then either of:
browser-session-ctl plugin-inject hello doc/hello-world-plugin.js
browser-session-ctl plugin.hello greet Boris
browser-session-ctl plugin-unload hello
```

It runs against the page DOM (`document` is in scope; the page's own JS globals are not, unless the page's CSP allows a MAIN-world fallback). Whatever a method returns becomes the CLI's JSON result — it must be structured-cloneable (plain objects/arrays/primitives, no DOM nodes or functions). Per-page instance state resets when that document unloads (a navigation or reload). The plugin *source* stays loaded.

## Debug commands

Only useful for troubleshooting the `annotate` mechanism itself — not needed for normal use.

`debug-set-favicon on` swaps the tab's favicon to that same extension icon and leaves it there (no auto-revert, and it ignores whether `annotate` is on) — a quick way to confirm the swap mechanism itself actually works on a given tab. `debug-set-favicon off` restores it.

```bash
browser-session-ctl debug-set-favicon on
browser-session-ctl debug-set-favicon off
```

`debug-annotate-highlight` forces the bar straight into one of its three states — `action` (yellow + red border + pulse), `active` (plain yellow), or `idle` (black) — instantly, without waiting on a real command or either timeout. Requires `annotate on` already be running on that tab.

```bash
browser-session-ctl debug-annotate-highlight action
browser-session-ctl debug-annotate-highlight active
browser-session-ctl debug-annotate-highlight idle
```

## Tests

An end-to-end suite (`tests/run.mjs`) drives the sidecar + extension against local fixtures (`tests/fixtures/*.html`, loaded via `file://`) covering native `<select>` dropdowns, custom ARIA comboboxes/listboxes, form fields, and click-by-ref / click-by-text.

1. The sidecar must be running and the extension connected — see [Confirm it is connected](#4-confirm-it-is-connected).
2. Chrome blocks `file://` scripting for extensions by default, so turn on **Allow access to file URLs**: `chrome://extensions` → the **browser-session-ctl** card → **Details** → toggle it on.
3. Run the suite:

   ```bash
   npm test
   ```

It starts from whatever tab is currently active, opens one new tab in the foreground so you can watch it work, and runs every fixture in that tab. A passing run ends with:

```
15 passed, 0 failed
```

The tab is left open afterward for inspection. Set `CLOSE_TAB=1` to have the suite close it automatically instead:

```bash
CLOSE_TAB=1 npm test
```

The page side of console capture (`extension/console-hook.js` and `console-bridge.js`) has a unit test that needs no browser, extension or sidecar:

```bash
node tests/console-unit.mjs
```

It runs the real scripts in a sandbox and checks that the console still behaves, output is formatted correctly, errors, failed loads and rejections are recorded, and the bridge de-duplicates and replays. The background half (the per-tab log that survives navigation) is only covered live: reload the extension (`browser-session-ctl reload-extension`), open a page that logs, click a link to another page, and run `browser-session-ctl console --text`; both pages' output should be there.

## Render a trace

A trace is a markdown log of commands, snapshot listings, and viewport screenshots (see [doc/demo-trace.md](doc/demo-trace.md)). Put images in a folder with the same name (`doc/demo-trace/`), then:

```bash
scripts/trace-render.js doc/demo-trace.md
```

Or `npm run trace-render` to render every `doc/**/*.md`. Each source writes `<name>.pdf` beside it. Local Chrome is required (`--print-to-pdf`).

## Limits

- `http://`, `https://`, and `file://` tabs (the last needs **Allow access to file URLs** enabled for the extension, see Tests below). Chrome settings, `chrome://`/`edge://` pages, extension pages, the Web Store, and the PDF viewer are blocked by Chrome.
- On `data:` tabs only `open`, `nav`, `close`, `text` and `screenshot` are supported; the last two attach `chrome.debugger` for the call.
- Extension clicks are not OS-level “trusted” input. Most sites work; a few bot-sensitive flows may ignore them.
- Password field values are redacted in snapshots.
- `console` records the top frame only, keeps 1000 messages per tab, and cannot recover output logged before it was attached to a tab (see [Console output](#console-output)).
- The sidecar binds to localhost only. Do not expose port 8765.

## Why not Selenium?

Attaching Playwright or Selenium to your daily profile means quitting Chrome and restarting it with `--remote-debugging-port`. This extension attaches to the session that is already running.
