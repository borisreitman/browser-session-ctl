# slack plugin

Send and read direct messages in the Slack web client (`app.slack.com/client/<team>/<conversation>`) from a tab where you are signed in.

Source: `plugins/slack.js`. See [plugins.md](plugins.md). Use `--profile` if several Chrome profiles are connected.

```bash
browser-session-ctl plugin.slack status                          # workspace, signed-in user, open conversation, draft
browser-session-ctl plugin.slack dms --unread                    # DMs in the sidebar, with conversation and user ids
browser-session-ctl plugin.slack whois "Jane Example"            # the person's email and presence
browser-session-ctl plugin.slack open "Jane Example"             # switch DM (client-side, no reload)
browser-session-ctl plugin.slack thread "Jane Example" --limit 10
browser-session-ctl plugin.slack draft "Jane Example" "typed, not sent"
browser-session-ctl plugin.slack clear "Jane Example"            # discard that draft
browser-session-ctl plugin.slack send "Jane Example" "hello"
browser-session-ctl plugin.slack send D01ABCDEFGH @file:$PWD/message.txt   # multi-line text from a file
```

`send` is the only method that posts. The rest read, navigate, or put text in the composer.

## Choosing the recipient

`<who>` is a display name, a conversation id (`D...`) or a user id (`U...`). **Two people can have the same display name**, and the plugin never picks between them: a name that matches more than one DM fails and lists each candidate's conversation id and user id. Run `whois <id>` on each to read their email, then pass the id.

Only DMs the sidebar has rendered can be opened (it is a virtualized list); `dms` shows which.

## What `send` checks

- It needs an explicit recipient. It never sends to "whatever is open".
- It refuses text starting with `/`: Slack would run it as a slash command instead of posting it.
- It refuses to run when the composer already holds text (yours or a half-typed message), so nothing is merged into it. `clear` discards a draft.
- It re-checks the open conversation just before pressing send, and reports success only once the message appears in that conversation with a real timestamp. If it clicked send and the message never showed, the error says so and tells you to look before retrying.

Newlines in the text become separate lines in the message.

## How it works

Slack's client is React 19, so the plugin uses `bsc.reactClick` for the sidebar and the send button. The composer is a Quill editor (a contenteditable, not an input), which `bsc.fill` cannot write to; text goes in with `document.execCommand("insertText")`, which Quill treats as typing. DM rows are `data-qa-channel-sidebar-channel-type="im"`, messages are `[data-qa=message_container]` with `data-msg-ts` and `data-msg-channel-id`.

## Limits

- **The tab must be visible.** If its Chrome window is covered by another window, Slack stops rendering and the plugin fails with a message saying so. Raise the window and retry.
- Anything else typing in that window (you, or another tool) shares the composer. Do not type in the tab while a command runs.
- `thread` returns the messages Slack has rendered (the newest screenful), not full history.
- Direct messages only: no channels, group DMs, threads, edits, deletes or files.
