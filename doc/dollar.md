# dollar plugin

Small helpers for dollar.com (Dollar Rent A Car), used alongside rental car searches.

Source: `plugins/dollar.js`. First `plugin.dollar ...` auto-loads it. Point `--tab` at a `https://www.dollar.com` tab.

```bash
browser-session-ctl --tab <id> plugin.dollar closePopup
browser-session-ctl --tab <id> plugin.dollar locations
```

## Methods

| Method | What it does |
| --- | --- |
| `help` | Describe the methods. |
| `closePopup` | Click the close button on the "Don't miss out!" email opt-in modal (`.mkg-optin-modal-close`). Returns `{clicked: true\|false}`. |
| `locations` | On the Locations page, return `{query, results}`: the combobox's current text and up to 20 lines of the search results panel (`"No results found"` if none). |

## Notes

- The opt-in modal covers the page and blocks clicks; run `closePopup` first. `clicked: false` means it was not showing.
- `locations` reads the panel's text rather than structured fields, so each result is a raw line.
