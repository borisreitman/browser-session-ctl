# Google Play Console

`plugins/play-console.js` gets around **play.google.com/console**: switch apps, open any sidebar or account page, select tabs and read what is there. It shows who can test a build, prepares a release and, as a separate step, publishes it. The only dialog it answers is the confirmation for publishing, and it never discards or deletes.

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

## Builds and testers

```bash
browser-session-ctl --profile <name> plugin.play-console builds                          # which track has which version code
browser-session-ctl --profile <name> plugin.play-console testers <version code>          # who can test that build
browser-session-ctl --profile <name> plugin.play-console testers <version code> --members
browser-session-ctl --profile <name> plugin.play-console testers                         # the track page you are on
browser-session-ctl --profile <name> plugin.play-console members <email list name>       # on a Testers tab
```

These read the app shown in the sidebar and change nothing.

| Method | Returns |
| --- | --- |
| `builds` | from **Latest releases and bundles**: each track's latest release (version code, status, last update, install base) and the latest app bundles |
| `testers <version code>` | the bundle, and every track whose latest release is that version code, each with who can test it |
| `testers` | the same for the open track page |
| `members` | the addresses in one email list |

For a testing track, who can test is: `choices` (email lists or Google Groups; unlimited or a limited number), `emailLists` (name, user count, and whether the track has it selected), `googleGroups` and the join `links`. With `--members`, each selected list also has its addresses. **Production** has no tester list.

- **Who has joined is not shown.** The console lists who may test, not who has opted in.
- **Only the latest release of a track counts.** A replaced build returns no tracks. So does a release whose **Latest version** is another of its version codes. `bundle` is `null` for a build too old for the latest bundles table.
- `members` opens the list's edit panel, reads it and presses **Close**. It types and saves nothing. It refuses if a panel is already open.
- All of a command's steps share 25s. A track or list there was no time for says so in its `note`.
- The limit of a **Limited number** test is not read. Google Groups addresses have not been tried against a track that uses them.
- Output holds testers' email addresses.

## Preparing a release

```bash
browser-session-ctl --profile <name> plugin.play-console go internal testing
browser-session-ctl --profile <name> plugin.play-console prepare
browser-session-ctl --profile <name> plugin.play-console upload "$PWD/app-release.aab"
browser-session-ctl --profile <name> plugin.play-console release                  # until busy is false
browser-session-ctl --profile <name> plugin.play-console name "<release name>"    # optional
browser-session-ctl --profile <name> plugin.play-console notes "@file:$PWD/notes.txt"   # optional
browser-session-ctl --profile <name> plugin.play-console next                     # preview, errors, warnings
browser-session-ctl --profile <name> plugin.play-console stats                    # the preview as data
# a person reviews the stats, then:
browser-session-ctl --profile <name> plugin.play-console publish <version code>   # releases it
```

| Method | What it presses or changes |
| --- | --- |
| `prepare` | **Create new release**, which starts a draft, or **Edit release** for a saved one |
| `upload` | gives the file to the form's app bundle input; the console starts sending it at once |
| `name`, `notes` | the release name and release notes fields |
| `release` | nothing: reports bundles, upload progress, fields and buttons |
| `stats` | opens the collapsed messages, then reports the preview step |
| `next` | **Next**, once nothing is uploading, a bundle is listed and the button is enabled |
| `save` | **Save as draft** |
| `publish` | **Save and publish**, and the same button in the confirmation that follows, which releases it |

- `upload` needs an absolute path and **Allow access to file URLs** on the extension's Details page. It uses the same call as `browser-session-ctl upload`.
- A version code that has been uploaded cannot be used again, even if the draft is discarded.
- Uploading and processing can take longer than a command may run. `upload` returns once it has started. `next` waits a few seconds, then returns `waiting: true` if the upload is still running: run it again. Do not leave the page while the file is being sent.
- The release name is filled in by the console once the bundle is processed.
- `next` stops at **Preview and confirm** and returns that page's text, errors and warnings included. Nothing publishes until `publish` is run.

### Release stats

On **Preview and confirm**, `stats` returns:

| Field | Content |
| --- | --- |
| `newBundles`, `keptBundles`, `leftOutBundles` | version, API levels, target SDK, screen layouts, ABIs, required features |
| `devices` | per form factor: devices supported by the last release, no longer supported, newly supported, total |
| `delivery` | size for new installs, time to download, size for updates, with the change shown |
| `messages` | errors, warnings and messages |
| `notes` | release notes, `null` when there are none |
| `publishButton` | its label and whether it is enabled; it is not pressed |

"Last release" and "previous release" are the console's own comparison on this page. A change is quoted without a sign, since the page marks direction, if at all, with an icon.

### Publishing

`publish <version code>` is the approval step, meant to be run only after a person has read `stats`. It reads the page again and refuses if:

- the new bundles' version codes are not exactly the ones given;
- the page shows an error, or a dialog is open;
- the tab is hidden or still loading;
- the button is disabled or is not labelled **Save and publish**.

Warnings do not stop it. The console then asks **Publish change on Google Play?**, and `publish` presses **Save and publish** there too. If that confirmation is already open, it carries on from it. Any other dialog is reported and left to be answered in the browser. `published` is true only when the console left the preview and no dialog is open; check the track page afterwards.

## Hidden tabs

When another window covers Chrome or it is minimized, the tab reports `hidden` and results carry a `warning`. Switching apps, `go`, `tab` and `back` worked in that state. Reading did not fully: table rows and some headings were missing, so `read` can return empty `tables` and `follow` cannot find a link inside a table. Keep the window in view for those.

## How the site is built

AngularDart (`material-*`, `console-*`, `ess-*` components; `debug-id` attributes).

- `bsc.angular.whenStable()` never reported stable (10s wait), so the plugin waits for the URL, the `material-spinner`s and the page content's size.
- The whole sidebar tree is in the DOM with real links, collapsed groups included, so a link can be clicked without opening its group. Navigation stays in the single-page app.
- Account pages are tiles on **Manage account**; some sit in the collapsed **Play apps settings** panel.
- A hidden tab throttles chained timers hard enough to pass the sidecar's 30s command limit. The plugin's `sleep` restarts the timer chain with a `MessageChannel`, and each command has one 25s budget.

A dialog that appears over a page (for example a prompt about unsaved changes) is reported as `dialog` and left for a person to answer.
