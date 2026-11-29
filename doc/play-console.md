# Google Play Console

`plugins/play-console.js` gets around **play.google.com/console**: switch apps, open any sidebar or account page, select tabs and read what is there. It navigates only. It clicks console links, tabs and the app switcher, and never presses Save, Create, Delete or any other action button.

The tab must already be signed in to Play Console.

```bash
browser-session-ctl --profile <name> plugin.play-console status
browser-session-ctl --profile <name> plugin.play-console apps
browser-session-ctl --profile <name> plugin.play-console app app.example.android          # lands on the dashboard
browser-session-ctl --profile <name> plugin.play-console app "Example Dev" --keep         # same sidebar section, other app
browser-session-ctl --profile <name> plugin.play-console menu testing                     # sidebar entries and slugs
browser-session-ctl --profile <name> plugin.play-console pages                            # account-level pages
browser-session-ctl --profile <name> plugin.play-console go license testing
browser-session-ctl --profile <name> plugin.play-console go "Testing > Internal testing"
browser-session-ctl --profile <name> plugin.play-console tab Testers
browser-session-ctl --profile <name> plugin.play-console read
browser-session-ctl --profile <name> plugin.play-console follow <product id or link text>
browser-session-ctl --profile <name> plugin.play-console back
```

To start from a tab that is not on the console, use `open https://play.google.com/console` first.

## Switching apps

`app` takes a package name, an app name, or a part of either that matches one app. An exact package or name wins, so `Sample App` does not also match `Sample App Beta`. It uses the sidebar's **Switch apps** dialog, or the Home page's app list, and checks the package name on the dashboard afterwards.

`--keep` reopens the sidebar section you were in. From a page below a section (one product, say) it returns to the section (the product list).

## Destinations

`go` accepts a sidebar label (`Internal testing`), a breadcrumb or its end (`Testing > Internal testing`), a page slug (`tracks/internal-testing`) or an account page name (`license testing`, `order management`, `tester groups`). A name that matches several pages (`Overview`) is refused with the candidates listed.

App pages belong to the app shown in the sidebar, also when you are on an account page.

## Hidden tabs

When another window covers Chrome or it is minimized, the tab reports `hidden` and results carry a `warning`. Switching apps, `go`, `tab` and `back` worked in that state. Reading did not fully: table rows and some headings were missing, so `read` can return empty `tables` and `follow` cannot find a link inside a table. Keep the window in view for those.

## How the site is built

AngularDart (`material-*`, `console-*`, `ess-*` components; `debug-id` attributes).

- `bsc.angular.whenStable()` never reported stable (10s wait), so the plugin waits for the URL, the `material-spinner`s and the page content's size.
- The whole sidebar tree is in the DOM with real links, collapsed groups included, so a link can be clicked without opening its group. Navigation stays in the single-page app.
- Account pages are tiles on **Manage account**; some sit in the collapsed **Play apps settings** panel.
- A hidden tab throttles chained timers hard enough to pass the sidecar's 30s command limit. The plugin's `sleep` restarts the timer chain with a `MessageChannel`, and each command has one 25s budget.

A dialog that appears over a page (for example a prompt about unsaved changes) is reported as `dialog` and left for a person to answer.
