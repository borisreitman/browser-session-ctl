# meetup plugin

Read the member list of a Meetup group as JSON. It is read-only.

Source: `plugins/meetup.js`. First `plugin.meetup ...` auto-loads it. Point `--tab` at a `https://www.meetup.com` tab.

```bash
browser-session-ctl --tab <id> plugin.meetup members go --group <slug>   # <slug> is the part after meetup.com/
browser-session-ctl --tab <id> plugin.meetup members list --limit 20
browser-session-ctl --tab <id> plugin.meetup status
```

## Methods

| Method | What it does |
| --- | --- |
| `help` | Describe the methods. |
| `status` | The URL, the group slug, the member total shown on the page, and `gated`. |
| `members go [--group <slug>]` | Navigate to the group's all-members page. The default is the group in the current URL. Returns `{navigating, url}`. |
| `members list [--limit N]` | Return `{group, total, count, gated, members}` from the rows on the page. Each member has `name`, `id`, `url`, `role`, `joined` and `lastVisit`. The default limit is 1000. |

## Notes

- Only what the page renders for the signed-in user is read. Meetup shows a free account just a few members and puts the rest behind "See full list", a paid feature. The plugin does not click it or work around it; `gated: true` means the page shows that gate.
- `members go` navigates after it replies, so wait a few seconds before `members list`. `list` waits up to about 10 s for member links, then returns an empty list.
- The total, the gate, roles and dates are matched from English page text.

## Known limits

- `lastVisit` can include text that follows it in the row, such as a button label.
- A row's boundary is found by walking up from the member's link. If a row holds more than one profile link, `role`, `joined` and `lastVisit` may be read from a neighbouring member, and `name` may be empty.
