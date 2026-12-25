# uspto plugin

Look up patents and applications in [USPTO Patent Center](https://patentcenter.uspto.gov/):
status, maintenance fees, transaction history, documents and parent/child filings.

Read-only. It works the site the way a person does (search box, links, tabs) and reads
what is on screen. It does not call Patent Center's data endpoints itself.

## Setup

Sign in to Patent Center in the Chrome profile you drive, and leave a tab on it.
Signed out, Patent Center shows no search box and the plugin cannot work.

```bash
browser-session-ctl open https://patentcenter.uspto.gov/   # prints the tab id
browser-session-ctl --tab <id> plugin.uspto track
```

## Methods

| Method | What it returns |
| --- | --- |
| `list [docket]` | Applications whose attorney docket number matches. `*` is a wildcard and the default. |
| `lookup <number>` | Title, status, dates and application data. |
| `status <number>` | Status, the latest transactions and the maintenance fees. |
| `track [number …]` | Status in brief and the next maintenance fee for each number, or for everything `list` finds. |
| `fees [number]` | Fee payment history and the maintenance fee schedule. |
| `history [number] [limit]` | Transaction history, newest first. |
| `documents [number] [limit]` | Documents in the file wrapper. Downloads nothing. |
| `continuity [number]` | Parent and child applications. |

`<number>` is a patent number (`10000000`, `10,000,000`, `US10000000B2`) or an
application number (`16/123,456`). Without one, a method reads the application on screen.

## Things to know

- **Maintenance fee dates are calculated** from the grant date (due 3.5, 7.5 and 11.5
  years after it, payable from six months before, with a six-month surcharge period).
  Whether a fee was paid comes from the fee payment history. Weekend and holiday
  rollover is not applied, so check the official date before relying on the last day.
- A command has 30 seconds. `track` stops before that and returns `remaining`; run it
  again with those numbers.
- `list` searches by docket number, the only list Patent Center's search box offers.
- To see changes over time, keep the output of `track` and compare it with a later run.
