// Built-in plugin: the buyer's side of Google Play (play.google.com/store):
// who is signed in, and the order history with its order ids. Read-only.
//
//   browser-session-ctl --profile <name> nav https://play.google.com/store/account/orderhistory
//   browser-session-ctl --profile <name> plugin.google-play orders <filter>
//
// For the developer's side (Play Console) see play-console.js.

const ORDER_HISTORY = "https://play.google.com/store/account/orderhistory";
const ORDER_ID = /GP[A-Z]\.\d{4}-\d{4}-\d{4}-\d{5}(\.\.\d+)?/;
const DATE = /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/;
const HIDDEN_WARNING =
  "Chrome reports this tab as hidden (window covered or minimized). The order list can be read, but dialogs may stay at Loading. Bring the window into view first.";

class Plugin {
  help() {
    return {
      namespace: "google-play",
      note: "Read-only: nothing here clicks a button or sends anything.",
      methods: {
        help: "Show this message.",
        status: "status — the page, the signed-in account and how many order rows it shows.",
        orders: `orders [filter] — the order history rows whose title, date or order id contains <filter>. Needs the tab on ${ORDER_HISTORY}.`,
      },
    };
  }

  // ---- reading the page ------------------------------------------------------

  account() {
    const button = document.querySelector('[aria-label^="Google Account:"]');
    const m = /Google Account:\s*([\s\S]*?)\s*\(([^()\s]+@[^()\s]+)\)/.exec(button?.getAttribute("aria-label") || "");
    return m ? { name: bsc.clean(m[1]), email: m[2] } : null;
  }

  // The result, with a warning while the tab is not visible.
  result(value) {
    return document.visibilityState === "hidden" ? { ...value, warning: HIDDEN_WARNING } : value;
  }

  requirePlay() {
    if (location.hostname !== "play.google.com" || !location.pathname.startsWith("/store")) {
      throw new Error(`This tab is not on Google Play (${location.href}). Run: nav ${ORDER_HISTORY}`);
    }
  }

  requireOrders() {
    this.requirePlay();
    if (!location.pathname.startsWith("/store/account/orderhistory")) {
      throw new Error(`This tab is not on the order history (${location.href}). Run: nav ${ORDER_HISTORY}`);
    }
  }

  // The history has one element with data-item-type for each purchase.
  rows() {
    return [...document.querySelectorAll("div[data-item-type]")].filter((row) => bsc.isDisplayed(row));
  }

  reportButton(row) {
    return row.querySelector('button[data-label="Report a problem"], button[data-order-id]');
  }

  // A row's visible lines are its title, date and price, with "Refunded" among them for a refunded order. Only a row
  // that can still be reported carries its order id.
  order(row) {
    const lines = row.innerText.split("\n").map((line) => bsc.clean(line)).filter(Boolean);
    const dateAt = lines.findIndex((line) => DATE.test(line));
    const button = this.reportButton(row);
    return {
      title: lines[0] || null,
      date: dateAt >= 0 ? lines[dateAt] : null,
      price: lines.slice(dateAt + 1).find((line) => /\d[.,]\d\d/.test(line)) || null,
      refunded: lines.includes("Refunded"),
      orderId: ORDER_ID.exec(button?.getAttribute("data-order-id") || "")?.[0] || null,
      canReport: Boolean(button),
      icon: row.querySelector("img")?.src || null,
    };
  }

  // ---- commands ----------------------------------------------------------------

  status() {
    this.requirePlay();
    return this.result({
      url: location.href,
      title: document.title,
      account: this.account(),
      orderRows: this.rows().length,
    });
  }

  async orders(...words) {
    this.requireOrders();
    await bsc.waitFor(() => this.rows().length, 40, 250);
    const filter = words.join(" ").toLowerCase();
    const all = this.rows().map((row) => this.order(row));
    const orders = all.filter((o) => !filter || [o.title, o.date, o.orderId].some((v) => v?.toLowerCase().includes(filter)));
    return this.result({ account: this.account()?.email || null, total: all.length, orders });
  }
}
