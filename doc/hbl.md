# hbl plugin

Read a thread on hbletter.com (HBL) as JSON, and post to it. HBL is bbPress with a custom `hbl-post-card` theme, so `plugins/hbl.js` is the [bbpress plugin](bbpress.md) with HBL's selectors; the reading methods are inherited.

Source: `plugins/hbl.js` (`// @requires bbpress`). Point `--tab` at an HBL thread where you are signed in.

```bash
browser-session-ctl --tab <id> plugin.hbl thread > thread.json
browser-session-ctl --tab <id> plugin.hbl posts
browser-session-ctl --tab <id> plugin.hbl status
```

Methods and the result shape are those of bbpress (`thread`, `posts`, `status`, `help`), plus `forumId` on every post (from the `bbp-parent-forum-<id>` class).

## Posting

These publish under the signed-in account.

```bash
browser-session-ctl --tab <id> plugin.hbl post <threadUrl> "First paragraph." "Second." --dry-run
browser-session-ctl --tab <id> plugin.hbl post <threadUrl> "First paragraph." "Second."
```

- `post` replies in any thread, from any hbletter.com tab. `--dry-run` shows what would be sent. With `--html` the arguments are sent as markup, joined by newlines, not escaped or wrapped in `<p>`; the server still filters them (it drops `<p>`, for one). `post` and `edit` have this; `compose` goes through the visual editor.
- `edit <editUrl> <paragraph> …` replaces a post's text without opening it, and leaves no edit log. It takes `--html` and `--dry-run`.
- `compose <paragraph> …` replaces the text in this page's reply or edit form; `submit` sends it; `editor` shows what the form holds.
- To edit: `editLink <postId>` gives the edit page URL; `nav` to it, then `compose` and/or `submit`.
- On an edit form, `compose` and `submit` untick "Keep a log of this edit".

## HBL specifics

- Selectors: author `.hbl-post-card__author`, date `.hbl-post-card__date`, topic title `.hbl-post-card__title`.
- The card header prints each author's email. It is not captured.
- The `.bbp-pagination` links on a topic page describe the forum's topic list (143 pages), not the replies; `thread` ignores them and stops at the first page that adds no new post. On a one-page thread `/page/2/` repeats page 1.
- Use `plugin.bbpress` on other bbPress sites; on HBL it returns empty `author` and `date`.
