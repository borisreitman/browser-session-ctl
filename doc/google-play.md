# Google Play (buyer's side)

`plugins/google-play.js` reads **play.google.com/store**: who is signed in, and the order history with the order id of
each purchase. It is read-only. For the developer's side, see [play-console.md](play-console.md).

The tab must already be signed in.

```bash
browser-session-ctl --profile <name> nav https://play.google.com/store/account/orderhistory
browser-session-ctl --profile <name> plugin.google-play status
browser-session-ctl --profile <name> plugin.google-play orders
browser-session-ctl --profile <name> plugin.google-play orders <filter>      # title, date or order id
```

## Orders

Each order has `title`, `date`, `price`, `refunded`, `orderId`, `canReport` and `icon` (the image's address).

- **The order id comes from the row's "Report a problem" button.** A row without one, such as a refunded order, has
  `orderId: null` and `canReport: false`.
- The history does not name the app. Two apps' products with the same title look alike; search the order id in Play
  Console's order management, if you own the apps, to tell them apart.
- Only the rows the page shows are read.

## Hidden tabs

When another window covers Chrome or it is minimized, the tab reports `hidden` and results carry a `warning`. The order
list could still be read. The "Report a problem" dialog, opened with the core `click` command, stayed at "Loading…" in
that state. The plugin does not drive that dialog.
