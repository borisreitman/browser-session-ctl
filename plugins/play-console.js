// Built-in plugin: get around Google Play Console (play.google.com/console),
// prepare a release and, on request, publish it.
//
//   browser-session-ctl --profile <name> plugin.play-console status
//   browser-session-ctl --profile <name> plugin.play-console apps
//   browser-session-ctl --profile <name> plugin.play-console app app.example.android --keep
//   browser-session-ctl --profile <name> plugin.play-console go license testing
//   browser-session-ctl --profile <name> plugin.play-console go "Testing > Internal testing"
//   browser-session-ctl --profile <name> plugin.play-console tab Testers
//   browser-session-ctl --profile <name> plugin.play-console read
//   browser-session-ctl --profile <name> plugin.play-console builds
//   browser-session-ctl --profile <name> plugin.play-console testers <version code> --members
//   browser-session-ctl --profile <name> plugin.play-console members <email list name>
//   browser-session-ctl --profile <name> plugin.play-console prepare
//   browser-session-ctl --profile <name> plugin.play-console upload /path/to/app-release.aab
//   browser-session-ctl --profile <name> plugin.play-console release
//   browser-session-ctl --profile <name> plugin.play-console next
//   browser-session-ctl --profile <name> plugin.play-console stats
//   browser-session-ctl --profile <name> plugin.play-console publish <version code>
//   browser-session-ctl --profile <name> plugin.play-console save
//
// Play Console is AngularDart, like Google Ads, so this drives plain DOM events
// (bsc.fireClick). To get around, it clicks console links, tabs and the app
// switcher. It changes things only on a release: `prepare` presses "Create new
// release" (or "Edit release"), `upload`, `name` and `notes` fill the form,
// `save` presses "Save as draft" and `next` presses "Next" to reach the preview.
// Only `publish`, run on its own with the version code that was reviewed, presses
// "Save and publish", there and in the confirmation that follows. No other dialog
// is answered, and nothing discards or deletes. `members` opens an email list's
// edit panel, reads it and closes it without saving.
//
// Two things shape the code:
//   * bsc.angular.whenStable() never reports stable here, so settle() waits for
//     the URL, the spinners and the size of the page content instead.
//   * A covered or minimized window makes the tab "hidden". Chrome then slows
//     timers (see sleep()) and the console renders tables and some headings
//     late or not at all, so reads carry a warning.

// Pages that are not in the sidebar: they are tiles on "Manage account".
// slug -> names accepted by `go`.
const ACCOUNT_PAGES = {
  home: ["home", "all apps"],
  "manage-account": ["manage account"],
  account: ["account details"],
  "users-and-permissions": ["users and permissions"],
  "activity-log": ["activity log"],
  "manage-email-lists": ["tester groups", "email lists"],
  notifications: ["email notifications"],
  orders: ["play apps order management", "order management", "orders", "refunds"],
  "download-reports/reviews": ["review reports"],
  "download-reports/statistics": ["statistics reports"],
  "download-reports/financial": ["financial report downloads"],
  "android-developer-verification": ["android developer verification"],
  "app-transfer": ["app transfer"],
  benchmarksettings: ["benchmark settings", "peer groups"],
  "manage-game-services": ["game services"],
  "linked-accounts": ["linked accounts"],
  "catalog-settings": ["catalog settings"],
  "alternative-billing": ["alternative billing"],
  "billing-choice": ["billing choice"],
  "external-content-links": ["external content links"],
  "external-offers": ["external offers"],
  "external-payments": ["external payments"],
  invoices: ["invoices"],
  "license-tester": ["license testing", "license testers"],
  paymentssettings: ["payments settings"],
  "transaction-tax-rates": ["transaction tax rates"],
};

const HIDDEN_WARNING =
  "Chrome reports this tab as hidden (window covered or minimized), so tables and some headings may not have rendered. Bring the window into view and run this again.";

class Plugin {
  help() {
    return {
      namespace: "play-console",
      note: "Navigates, reads, prepares releases and publishes them. Only prepare, upload, name, notes, next, save and publish change anything. publish releases to testers or users: run it only when a person has approved the stats. The only dialog answered is publish's own confirmation; nothing discards or deletes. The tab must already be signed in to Play Console.",
      methods: {
        help: "Show this message.",
        status: "status — the current page, developer account, app, sidebar section, tabs and any open dialog.",
        apps: "apps — every app in this developer account: name, package, status, last update.",
        app: "app <name|package> [--keep] — switch apps. Lands on the app's dashboard; --keep reopens the sidebar section you were in.",
        menu: "menu [filter] — the sidebar tree as breadcrumb + page slug.",
        pages: "pages — account-level pages (License testing, Order management, ...) that `go` also accepts.",
        go: 'go <destination> — open a page by sidebar label, breadcrumb ("Testing > Internal testing"), page slug (tracks/internal-testing) or account page name (license testing). App pages use the app shown in the sidebar.',
        tab: "tab <name> — select a tab on the current page, e.g. tab Testers.",
        read: "read — the current page's headings, tabs, tables, links and text.",
        follow: "follow <text> — open the console link whose label, slug or table row matches <text>, e.g. follow example_product.",
        back: "back — browser back, then wait for the page.",
        builds: "builds — Latest releases and bundles: each track's latest release and version code, and the latest app bundles.",
        testers: "testers [<version code>] [--members] — who can test: the email lists (selected or not), Google Groups and join links. With a version code, for every track whose latest release is that build; without, for the track page you are on. --members also reads the addresses of the selected lists.",
        members: "members <list name> — the addresses in an email list. Run on a track's Testers tab (testers leaves you there).",
        prepare: 'prepare — on a track page, open the release form: presses "Create new release" (this starts a draft) or "Edit release".',
        upload: "upload <absolute path.aab> — on the release form, add an app bundle. Returns once the upload starts; poll `release` until busy is false. An uploaded version code cannot be used again.",
        release: "release — the release form: bundles added, upload progress, release name and notes, and which buttons are enabled.",
        name: "name <text> — set the release name.",
        notes: "notes <text|@file:path> — set the release notes. Text without language tags such as <en-US> goes in <en-US>.",
        next: 'next — once the upload has finished and the bundle is listed, press "Next" and read the "Preview and confirm" step. While the upload is running it returns waiting: true; run it again. Stops there.',
        stats: "stats — on Preview and confirm: new and left-out bundles, supported devices by form factor, download size and time, errors and warnings, release notes. Reads only, apart from opening the collapsed messages.",
        publish: 'publish <version code> — approve the release on Preview and confirm: presses "Save and publish", which releases it. Refused unless the code matches the new bundle and the page shows no errors. Also accepts the "Publish change on Google Play?" confirmation; any other dialog is left for a person.',
        save: 'save — press "Save as draft". Does not send the release to testers or users.',
      },
    };
  }

  // ---- waiting -------------------------------------------------------------

  // A hidden tab throttles a chain of timers to as little as one per minute.
  // Scheduling each timer from a message handler restarts the chain, which
  // keeps the worst case near one second.
  sleep(ms) {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => setTimeout(resolve, ms);
      channel.port2.postMessage(0);
    });
  }

  // Every command has 30s in the sidecar, so all waits of one call share this.
  begin() {
    this.deadline = Date.now() + 25000;
  }

  async until(fn, ms = 8000) {
    const end = Math.min(Date.now() + ms, this.deadline);
    for (;;) {
      const value = fn();
      if (value) return value;
      if (Date.now() >= end) return null;
      await this.sleep(250);
    }
  }

  outlet() {
    return document.querySelector("page-router-outlet") || document.body;
  }

  busy() {
    return [...document.querySelectorAll("material-spinner")].some((s) => bsc.isDisplayed(s));
  }

  // Wait until there is no spinner and the content stops changing size.
  async settle(ms = 10000) {
    let last = -1;
    let same = 0;
    const ok = await this.until(() => {
      const size = this.outlet().textContent.length;
      same = size === last && !this.busy() ? same + 1 : 0;
      last = size;
      return same >= 2;
    }, ms);
    return Boolean(ok);
  }

  // ---- reading the shell ---------------------------------------------------

  // textContent without the icon ligature names ("arrow_right_alt").
  label(el) {
    if (!el) return "";
    const copy = el.cloneNode(true);
    for (const icon of copy.querySelectorAll("material-icon, console-icon")) icon.remove();
    return bsc.clean(copy.textContent);
  }

  parsePath(path = location.pathname) {
    const m = /^\/console(?:\/u\/\d+)?\/developers\/(\d+)(?:\/app\/(\d+))?\/?(.*)$/.exec(path.split("?")[0]);
    return m ? { developerId: m[1], appId: m[2] || null, page: m[3] } : null;
  }

  requireConsole() {
    if (location.hostname !== "play.google.com" || !this.parsePath()) {
      throw new Error(`This tab is not a Play Console developer page (${location.href}). Open https://play.google.com/console and sign in first.`);
    }
  }

  sidebarApp() {
    return document.querySelector('[debug-id="app-selector-nav-item-link"]')?.getAttribute("aria-label") || null;
  }

  entries() {
    return [...document.querySelectorAll("navigation-item")].map((item) => {
      const crumbs = [];
      for (let el = item; el; el = el.parentElement?.closest("navigation-item")) {
        crumbs.unshift(el.firstElementChild?.getAttribute("aria-label") || "");
      }
      const link = item.firstElementChild?.querySelector(":scope > a[href]") || null;
      const where = link ? this.parsePath(link.getAttribute("href")) : null;
      return {
        label: crumbs[crumbs.length - 1],
        crumb: crumbs.filter(Boolean).join(" > "),
        page: where?.page || null,
        appId: where?.appId || null,
        link,
      };
    }).filter((e) => e.label);
  }

  // The sidebar entry that contains the current page (longest slug prefix).
  section() {
    const here = this.parsePath();
    if (!here) return null;
    return (
      this.entries()
        .filter((e) => e.page && e.appId === here.appId && (here.page === e.page || here.page.startsWith(`${e.page}/`)))
        .sort((a, b) => b.page.length - a.page.length)[0] || null
    );
  }

  tabEls() {
    return [...this.outlet().querySelectorAll('[role="tab"]')];
  }

  tabList() {
    return this.tabEls().map((t) => ({ name: this.label(t), selected: t.getAttribute("aria-selected") === "true" }));
  }

  // A dialog on top of the page, e.g. a "discard unsaved changes?" prompt. It is
  // reported and left for a person to answer.
  openDialog() {
    const d = [...document.querySelectorAll("material-dialog")].find((x) => bsc.isDisplayed(x) && this.label(x));
    return d ? this.label(d).slice(0, 300) : null;
  }

  summary(settled) {
    const here = this.parsePath();
    const out = {
      title: document.title,
      page: here?.page ?? null,
      developerId: here?.developerId ?? null,
      appId: here?.appId ?? null,
      sidebarApp: this.sidebarApp(),
      section: this.section()?.crumb || null,
      tabs: this.tabList(),
      url: location.pathname + location.search,
    };
    const dialog = this.openDialog();
    if (dialog) out.dialog = dialog;
    if (settled === false) out.settled = false;
    if (document.visibilityState === "hidden") out.warning = HIDDEN_WARNING;
    return out;
  }

  async status() {
    this.requireConsole();
    return this.summary();
  }

  menu(...parts) {
    this.requireConsole();
    const want = bsc.clean(parts.join(" ")).toLowerCase();
    return this.entries()
      .filter((e) => !want || e.crumb.toLowerCase().includes(want) || (e.page || "").includes(want))
      .map((e) => ({ menu: e.crumb, page: e.page }));
  }

  pages() {
    return Object.entries(ACCOUNT_PAGES).map(([page, names]) => ({ page, names }));
  }

  // ---- navigating ----------------------------------------------------------

  resolve(query) {
    const norm = (s) => bsc.clean(String(s).replace(/\s*>\s*/g, " > ")).toLowerCase();
    const want = norm(query);
    const nav = this.entries().filter((e) => e.page);
    const account = Object.entries(ACCOUNT_PAGES).map(([page, names]) => ({ page, names, crumb: names[0], account: true }));
    const levels = [
      nav.filter((e) => e.page === want || norm(e.crumb) === want),
      account.filter((e) => e.page === want),
      nav.filter((e) => norm(e.label) === want),
      account.filter((e) => e.names.includes(want)),
      nav.filter((e) => norm(e.crumb).endsWith(` > ${want}`)),
      [...nav, ...account].filter((e) => norm(e.crumb).includes(want) || e.page.includes(want) || e.names?.some((n) => n.includes(want))),
    ];
    const hit = levels.find((l) => l.length);
    if (!hit) throw new Error(`No page matches "${query}". See the menu and pages methods.`);
    if (hit.length > 1) {
      throw new Error(`"${query}" matches several pages: ${hit.map((e) => `${e.crumb} [${e.page}]`).join("; ")}`);
    }
    return hit[0];
  }

  // Click a console link and wait for its path.
  async visit(link) {
    const path = new URL(link.getAttribute("href"), location.href).pathname;
    bsc.fireClick(link);
    const arrived = await this.until(() => location.pathname === path || location.pathname.startsWith(`${path}/`) || this.openDialog());
    if (!arrived) throw new Error(`Clicked the link to ${path} but the page stayed at ${location.pathname}.`);
    return this.settle();
  }

  accountLink(page) {
    const { developerId } = this.parsePath();
    return [...document.querySelectorAll("a[href]")].find((a) => {
      const where = this.parsePath(a.getAttribute("href"));
      return where && where.developerId === developerId && !where.appId && where.page === page;
    });
  }

  async openAccountPage(page) {
    let link = this.accountLink(page);
    if (!link) {
      const manage = this.accountLink("manage-account");
      if (!manage) throw new Error('No "Manage account" link in the sidebar.');
      await this.visit(manage);
      link = await this.until(() => this.accountLink(page), 3000);
    }
    if (!link) {
      // Some tiles sit in a collapsed panel ("Play apps settings").
      for (const toggle of this.outlet().querySelectorAll('button[aria-expanded="false"][aria-label^="Expand"]')) bsc.fireClick(toggle);
      link = await this.until(() => this.accountLink(page), 5000);
    }
    if (!link) throw new Error(`"Manage account" has no link to ${page}. This account may not have that page.`);
    return this.visit(link);
  }

  async goTo(query) {
    const target = this.resolve(query);
    return target.account ? this.openAccountPage(target.page) : this.visit(target.link);
  }

  async go(...parts) {
    this.requireConsole();
    this.begin();
    const query = bsc.clean(parts.join(" "));
    if (!query) throw new Error("usage: go <destination>");
    return this.summary(await this.goTo(query));
  }

  async back() {
    this.requireConsole();
    this.begin();
    const before = location.href;
    history.back();
    await this.until(() => location.href !== before, 5000);
    return this.summary(await this.settle());
  }

  async tab(...parts) {
    this.requireConsole();
    this.begin();
    const want = bsc.clean(parts.join(" ")).toLowerCase();
    await this.until(() => this.tabEls().length, 3000);
    const name = (t) => this.label(t).toLowerCase();
    const el = this.tabEls().find((t) => name(t) === want) || this.tabEls().find((t) => want && name(t).includes(want));
    if (!el) throw new Error(`No tab "${want}". Tabs here: ${this.tabList().map((t) => t.name).join(", ") || "none"}`);
    bsc.fireClick(el);
    await this.until(() => el.getAttribute("aria-selected") === "true", 5000);
    return this.summary(await this.settle());
  }

  // ---- switching apps ------------------------------------------------------

  appRows(scope) {
    return [...scope.querySelectorAll('tr[debug-id="table-row"]')].map((row) => {
      const get = (id) => this.label(row.querySelector(`[debug-id="${id}"]`)) || null;
      return {
        name: get("app-title"),
        package: get("app-package-name"),
        status: get("status-label") || get("app-state-label"),
        lastUpdated: (get("app-last-updated") || get("app-metadata") || "").replace(/^Last updated /, "") || null,
        // The switcher has an arrow button; Home has a dashboard link.
        open: row.querySelector('[debug-id="arrow-button"] button, a[href$="/app-dashboard"]'),
      };
    }).filter((r) => r.package);
  }

  switchDialog() {
    return [...document.querySelectorAll("material-dialog")].find(
      (d) => d.querySelector('[debug-id="app-cards-table"]') && bsc.isDisplayed(d)
    );
  }

  async openSwitcher() {
    if (this.switchDialog()) return this.switchDialog();
    const allApps = () => [...document.querySelectorAll('[debug-id="all-apps-button"]')].find((b) => bsc.isDisplayed(b));
    if (!allApps()) {
      const selector = document.querySelector('[debug-id="app-selector-nav-item-link"]');
      if (!selector) return null;
      bsc.fireClick(selector);
    }
    const button = await this.until(allApps, 3000);
    if (!button) return null;
    bsc.fireClick(button);
    return this.until(() => this.switchDialog() && this.appRows(this.switchDialog()).length && this.switchDialog(), 4000);
  }

  async closeSwitcher() {
    const close = this.switchDialog()?.querySelector('[debug-id="close-icon-button"] button');
    if (!close) return;
    bsc.fireClick(close);
    await this.until(() => !this.switchDialog(), 3000);
  }

  // The "Switch apps" dialog leaves you where you are; Home is the fallback for
  // when the sidebar has no app selector or the dialog does not open.
  async appList() {
    if (this.parsePath().page !== "home") {
      const dialog = await this.openSwitcher();
      if (dialog) return { via: "switcher", scope: dialog, rows: this.appRows(dialog) };
      const home = this.accountLink("home");
      if (!home) throw new Error("No app switcher and no Home link on this page.");
      await this.visit(home);
    }
    await this.until(() => this.appRows(this.outlet()).length, 8000);
    return { via: "home", scope: this.outlet(), rows: this.appRows(this.outlet()) };
  }

  publicApp({ open, ...app }) {
    return app;
  }

  async apps() {
    this.requireConsole();
    this.begin();
    const list = await this.appList();
    const out = { sidebarApp: this.sidebarApp(), count: list.rows.length, apps: list.rows.map((r) => this.publicApp(r)) };
    if (list.via === "switcher") await this.closeSwitcher();
    if (document.visibilityState === "hidden") out.warning = HIDDEN_WARNING;
    return out;
  }

  matchApps(rows, want) {
    const levels = [
      rows.filter((r) => r.package.toLowerCase() === want),
      rows.filter((r) => r.name?.toLowerCase() === want),
      rows.filter((r) => r.name?.toLowerCase().includes(want) || r.package.toLowerCase().includes(want)),
    ];
    return levels.find((l) => l.length) || [];
  }

  async app(...parts) {
    this.requireConsole();
    this.begin();
    const keep = parts.includes("--keep");
    const query = bsc.clean(parts.filter((p) => p !== "--keep").join(" "));
    if (!query) throw new Error("usage: app <name|package> [--keep]");
    const want = query.toLowerCase();
    const previous = keep && this.parsePath().appId ? this.section()?.page : null;

    const list = await this.appList();
    let matches = this.matchApps(list.rows, want);
    // A long list may not render every row: ask the list's search box.
    const search = list.scope.querySelector("console-search-input input");
    if (!matches.length && search) {
      bsc.fill(search, query, { typing: true });
      await this.until(() => this.matchApps(this.appRows(list.scope), want).length, 4000);
      matches = this.matchApps(this.appRows(list.scope), want);
    }
    if (matches.length !== 1) {
      const seen = (matches.length ? matches : list.rows).map((r) => `${r.name} (${r.package})`).join("; ");
      if (list.via === "switcher") await this.closeSwitcher();
      throw new Error(`${matches.length ? "Several apps match" : "No app matches"} "${query}". ${matches.length ? "Matches" : "Apps"}: ${seen}`);
    }

    const target = matches[0];
    bsc.fireClick(target.open);
    const arrived = await this.until(
      () => !this.switchDialog() && this.parsePath()?.appId && this.sidebarApp() === target.name,
      8000
    );
    if (!arrived) throw new Error(`Chose ${target.package} but the console did not switch to it (now at ${location.pathname}).`);
    let settled = await this.settle(6000);

    // The dashboard prints the package name: check it is the one asked for.
    const shown = this.label(this.outlet().querySelector('[debug-id="app-package-name"]'));
    if (shown && shown !== target.package) throw new Error(`Expected ${target.package} but the page shows ${shown}.`);

    let note;
    if (previous && previous !== "app-dashboard") {
      const entry = this.entries().find((e) => e.page === previous && e.appId === this.parsePath().appId);
      if (entry) settled = await this.visit(entry.link);
      else note = `This app's sidebar has no ${previous} page, so it stays on the dashboard.`;
    }
    return { app: this.publicApp(target), ...(note ? { note } : {}), ...this.summary(settled) };
  }

  // ---- reading -------------------------------------------------------------

  tables(root = this.outlet()) {
    return [...root.querySelectorAll('[role="grid"], table')].map((table) => {
      const columns = [...table.querySelectorAll('[role="columnheader"], th')].map((c) => this.label(c));
      const rows = [...table.querySelectorAll('[role="row"], tr')]
        .filter((r) => !r.querySelector('[role="columnheader"], th'))
        .map((r) => [...r.children].map((c) => this.label(c)))
        .filter((cells) => cells.some(Boolean) && cells.join() !== columns.join());
      return { columns, rows: rows.slice(0, 100) };
    }).filter((t) => t.columns.length || t.rows.length);
  }

  consoleLinks() {
    return [...this.outlet().querySelectorAll("a[href]")]
      .map((a) => {
        const where = this.parsePath(a.getAttribute("href"));
        if (!where) return null;
        // An arrow link has no words of its own: describe it by its row.
        const own = this.label(a) || a.getAttribute("aria-label") || "";
        const row = this.label(a.closest('tr, [role="row"]'));
        return { text: own || row.slice(0, 120), row, page: where.page, el: a };
      })
      .filter(Boolean);
  }

  async read() {
    this.requireConsole();
    this.begin();
    const settled = await this.settle(8000);
    const headings = [...this.outlet().querySelectorAll('[debug-id="header-text"]')].map((h) => this.label(h)).filter(Boolean);
    return {
      ...this.summary(settled),
      headings,
      tables: this.tables(),
      links: this.consoleLinks().map(({ text, page }) => ({ text, page })),
      text: this.pageText().slice(0, 5000),
    };
  }

  // The visible text, minus the lines that are only an icon's ligature name.
  pageText() {
    const icons = new Set([...this.outlet().querySelectorAll("material-icon")].map((i) => bsc.clean(i.textContent)));
    return this.outlet()
      .innerText.split("\n")
      .filter((line) => line.trim() && !icons.has(line.trim()))
      .join("\n");
  }

  async follow(...parts) {
    this.requireConsole();
    this.begin();
    const want = bsc.clean(parts.join(" ")).toLowerCase();
    if (!want) throw new Error("usage: follow <text>");
    const find = () => {
      const links = this.consoleLinks();
      const levels = [
        links.filter((l) => l.text.toLowerCase() === want || l.page === want || l.page.split("/").pop() === want),
        links.filter((l) => l.text.toLowerCase().includes(want) || l.row.toLowerCase().includes(want) || l.page.toLowerCase().includes(want)),
      ];
      const hit = levels.find((l) => l.length);
      return hit ? [...new Map(hit.map((l) => [l.el.getAttribute("href"), l])).values()] : null;
    };
    const hit = await this.until(find, 5000);
    if (!hit) {
      const hidden = document.visibilityState === "hidden" ? ` ${HIDDEN_WARNING}` : "";
      throw new Error(`No console link matches "${want}" on this page. Run read to list them.${hidden}`);
    }
    if (hit.length > 1) throw new Error(`"${want}" matches several links: ${hit.map((l) => `${l.text} [${l.page}]`).join("; ")}`);
    return this.summary(await this.visit(hit[0].el));
  }

  // ---- builds and testers --------------------------------------------------

  // A table's rows as objects keyed by column, each with the console page its
  // first link leads to. Cells line up with the headers; row actions trail.
  linkedRows(table) {
    const columns = [...table.querySelectorAll('[role="columnheader"], th')].map((c) => this.label(c));
    return [...table.querySelectorAll('[role="row"], tr')]
      .filter((r) => !r.querySelector('[role="columnheader"], th'))
      .map((row) => {
        const cells = [...row.children].map((c) => this.label(c));
        const link = row.querySelector("a[href]");
        return {
          values: Object.fromEntries(columns.map((name, i) => [name, cells[i] ?? ""]).filter(([name]) => name)),
          link,
          page: link ? this.parsePath(link.getAttribute("href"))?.page ?? null : null,
        };
      })
      .filter((r) => Object.values(r.values).some(Boolean));
  }

  tableWith(...columns) {
    return [...this.outlet().querySelectorAll('[role="grid"], table')].find((t) => {
      const names = [...t.querySelectorAll('[role="columnheader"], th')].map((c) => this.label(c));
      return columns.every((c) => names.includes(c));
    });
  }

  async readOverview() {
    if (this.parsePath().page !== "releases/overview") await this.goTo("releases/overview");
    const find = () => {
      const table = this.tableWith("Track", "Latest version");
      return table && this.linkedRows(table).length ? table : null;
    };
    const table = await this.until(find, 8000);
    if (!table) {
      const hidden = document.visibilityState === "hidden" ? ` ${HIDDEN_WARNING}` : "";
      throw new Error(`The table of latest releases did not appear.${hidden}`);
    }
    await this.settle(4000);
    const releases = this.linkedRows(find()).map(({ values: v, page, link }) => ({
      release: v.Release,
      versionCode: /^\d+$/.test(v["Latest version"]) ? v["Latest version"] : null,
      track: v.Track,
      status: v["Release status"],
      updated: v["Last updated"],
      installBase: v["Install base"],
      page,
      link,
    }));
    const bundleTable = this.tableWith("Version code", "Version name");
    const bundles = (bundleTable ? this.linkedRows(bundleTable) : []).map(({ values: v }) => ({
      versionCode: v["Version code"],
      versionName: v["Version name"],
      uploaded: v.Uploaded,
      installBase: v["Install base"],
      status: v["Release status"],
    }));
    return { releases, bundles };
  }

  publicRelease({ link, ...release }) {
    return release;
  }

  async builds() {
    this.requireConsole();
    this.begin();
    const { releases, bundles } = await this.readOverview();
    const out = { sidebarApp: this.sidebarApp(), releases: releases.map((r) => this.publicRelease(r)), bundles };
    if (document.visibilityState === "hidden") out.warning = HIDDEN_WARNING;
    return out;
  }

  emailListRows() {
    return [...this.outlet().querySelectorAll('[role="row"]')]
      .map((row) => {
        const name = this.label(row.querySelector('[essfield="listName"][role="gridcell"]'));
        const users = this.label(row.querySelector('[essfield="numberOfUsers"][role="gridcell"]'));
        const box = row.querySelector('[role="checkbox"]');
        return name ? { name, users: Number(users.replace(/\D/g, "")), selected: box?.getAttribute("aria-checked") === "true" } : null;
      })
      .filter(Boolean);
  }

  // The Testers tab of the track page that is open.
  async readTesters() {
    const tab = await this.until(() => this.tabEls().find((t) => this.label(t) === "Testers"), 5000);
    if (!tab) throw new Error('No "Testers" tab here. Open a testing track first, e.g. go internal testing.');
    if (tab.getAttribute("aria-selected") !== "true") bsc.fireClick(tab);
    // Every kind of track has a join link or a choice of who can test.
    const ready = () =>
      tab.getAttribute("aria-selected") === "true" &&
      (this.emailListRows().length || this.outlet().querySelector('material-radio, button[aria-label^="Copy link: "]'));
    const shown = await this.until(ready, 8000);
    await this.settle(5000);
    if (!shown) {
      const hidden = document.visibilityState === "hidden" ? ` ${HIDDEN_WARNING}` : "";
      throw new Error(`The Testers tab did not show its content.${hidden}`);
    }
    const choices = [...this.outlet().querySelectorAll("material-radio")]
      .filter((r) => bsc.isDisplayed(r))
      .map((r) => {
        const input = r.querySelector('input[type="radio"]');
        return { label: this.label(r), selected: Boolean(input?.checked) || input?.getAttribute("aria-checked") === "true" };
      });
    const groups = this.outlet().querySelector("google-group-picker");
    const links = [...this.outlet().querySelectorAll('button[aria-label^="Copy link: "]')].map((b) => ({
      label: this.label(b.closest("console-form-row")?.querySelector('[debug-id="form-row-title-text"]')) || null,
      url: b.getAttribute("aria-label").slice("Copy link: ".length),
    }));
    const out = {
      trackPage: this.parsePath().page,
      ...(choices.length ? { choices } : {}),
      emailLists: this.emailListRows(),
      ...(groups && bsc.isDisplayed(groups)
        ? { googleGroups: [...groups.querySelectorAll("material-chip")].map((c) => this.label(c)) }
        : {}),
      links,
    };
    if (document.visibilityState === "hidden") out.warning = HIDDEN_WARNING;
    return out;
  }

  // The side panel that shows one email list.
  listPanel() {
    const body = document.querySelector('email-list[debug-id="update-email-list-component"]');
    return body && bsc.isDisplayed(body) ? body.closest('[role="dialog"]') : null;
  }

  // Open an email list's panel, read the addresses and close it. Nothing in the
  // panel is typed into or pressed except "Close".
  async readList(name) {
    if (this.listPanel()) throw new Error("An email list panel is already open. Close it in the browser first.");
    const want = `edit email list ${name}`.toLowerCase();
    const find = () =>
      [...this.outlet().querySelectorAll("button[aria-label]")].find(
        (b) => b.getAttribute("aria-label").toLowerCase() === want
      );
    const button = await this.until(find, 5000);
    if (!button) {
      const names = this.emailListRows().map((l) => l.name).join(", ");
      throw new Error(`No email list "${name}" on this page. ${names ? `Lists: ${names}` : "Run testers on a track page first."}`);
    }
    const row = this.emailListRows().find((l) => l.name.toLowerCase() === name.toLowerCase());
    bsc.fireClick(button);
    const prefix = "Remove email address ";
    const addresses = () =>
      [...(this.listPanel()?.querySelectorAll(`button[aria-label^="${prefix}"]`) || [])].map((b) =>
        b.getAttribute("aria-label").slice(prefix.length)
      );
    let last = -1;
    await this.until(() => {
      const n = addresses().length;
      const done = n > 0 && (n === row?.users || n === last);
      last = n;
      return done;
    }, 6000);
    const members = addresses();
    const close = this.listPanel()?.querySelector('button[aria-label="Close"]');
    if (close) bsc.fireClick(close);
    const closed = await this.until(() => !this.listPanel(), 5000);
    if (!members.length) throw new Error(`The panel of "${name}" showed no addresses.`);
    const notes = [];
    if (row && row.users !== members.length) notes.push(`The table counts ${row.users} users but the panel listed ${members.length}.`);
    if (!closed) notes.push("The panel did not close. Close it in the browser, without saving.");
    return { list: row?.name || name, count: members.length, members, ...(notes.length ? { note: notes.join(" ") } : {}) };
  }

  async members(...parts) {
    this.requireConsole();
    this.begin();
    const name = bsc.clean(parts.join(" "));
    if (!name) throw new Error("usage: members <email list name>");
    return this.readList(name);
  }

  async addMembers(testers) {
    for (const list of testers.emailLists.filter((l) => l.selected)) {
      if (this.deadline - Date.now() < 6000) {
        list.note = `Out of time: run members ${list.name}`;
        continue;
      }
      const { members, note } = await this.readList(list.name);
      Object.assign(list, { members, ...(note ? { note } : {}) });
    }
    return testers;
  }

  async testers(...parts) {
    this.requireConsole();
    this.begin();
    const withMembers = parts.includes("--members");
    const rest = parts.filter((p) => p !== "--members");
    const code = rest[0];
    if (rest.length > 1 || (code && !/^\d+$/.test(code))) throw new Error("usage: testers [<version code>] [--members]");
    const joined = "The console lists who may test, not who has joined.";
    if (!code) {
      const testers = await this.readTesters();
      if (withMembers) await this.addMembers(testers);
      return { sidebarApp: this.sidebarApp(), ...testers, note: joined };
    }

    const { releases, bundles } = await this.readOverview();
    const bundle = bundles.find((b) => b.versionCode === code) || null;
    const serving = releases.filter((r) => r.versionCode === code);
    const out = { sidebarApp: this.sidebarApp(), versionCode: code, bundle, tracks: [] };
    if (!serving.length) {
      out.note = `No track's latest release lists version code ${code}${bundle ? ` (bundle status: ${bundle.status})` : ""}. It may have been replaced, or never released; see the track's release history.`;
      return out;
    }
    for (const wanted of serving) {
      const { release, track, status, updated, installBase } = wanted;
      const entry = { track, release, status, updated, installBase };
      out.tracks.push(entry);
      if (wanted.track === "Production") {
        entry.note = "Production has no tester list: it is offered to users in the track's countries.";
        continue;
      }
      if (this.deadline - Date.now() < 10000) {
        entry.note = "Out of time: open this track and run testers.";
        continue;
      }
      // Overview -> release details -> its track -> Testers.
      const current = (await this.readOverview()).releases.find((r) => r.page === wanted.page);
      if (!current?.link) throw new Error(`The release of ${wanted.track} is no longer in the overview.`);
      await this.visit(current.link);
      const trackPage = wanted.page.split("/releases/")[0];
      const back = await this.until(() => this.consoleLinks().find((l) => l.page === trackPage), 6000);
      if (!back) throw new Error(`The release page has no link to its track (${trackPage}).`);
      await this.visit(back.el);
      const testers = await this.readTesters();
      if (withMembers) await this.addMembers(testers);
      Object.assign(entry, testers);
    }
    out.note = joined;
    if (document.visibilityState === "hidden") out.warning = HIDDEN_WARNING;
    return out;
  }

  // ---- preparing a release -------------------------------------------------

  // A button (or a link drawn as one) on the page, by its exact label.
  button(text) {
    return [...this.outlet().querySelectorAll("button, a[href]")].find(
      (b) => bsc.isDisplayed(b) && this.label(b).toLowerCase() === text.toLowerCase()
    );
  }

  enabled(button) {
    return Boolean(button) && !button.disabled && button.getAttribute("aria-disabled") !== "true";
  }

  nameField() {
    return this.outlet().querySelector('[debug-id="version-form-row"] input');
  }

  notesField() {
    return this.outlet().querySelector('[debug-id="whats-new-form-row"] textarea, material-input[debug-id="whats-new"] textarea');
  }

  requireReleaseForm() {
    this.requireConsole();
    if (!/\/releases\/\d+\/prepare$/.test(this.parsePath().page) || !this.nameField()) {
      throw new Error("This is not a release form. Open a track (e.g. go internal testing) and run prepare.");
    }
  }

  releaseState() {
    const outlet = this.outlet();
    const uploader = outlet.querySelector("artifact-uploader");
    const added = outlet.querySelector('[debug-id="added-artifacts-table"]');
    const busy = Boolean(
      uploader && [...uploader.querySelectorAll("material-progress, material-spinner")].some((e) => bsc.isDisplayed(e))
    );
    const out = {
      page: this.parsePath().page,
      busy,
      // The upload box's own words: progress, processing or what went wrong.
      uploader: uploader ? this.label(uploader).slice(0, 500) : null,
      bundles: added && bsc.isDisplayed(added) ? this.tables(added).flatMap((t) => t.rows) : [],
      name: this.nameField()?.value ?? null,
      notes: this.notesField()?.value ?? null,
      canSave: this.enabled(this.button("Save as draft")),
      canContinue: this.enabled(this.button("Next")),
    };
    const dialog = this.openDialog();
    if (dialog) out.dialog = dialog;
    if (document.visibilityState === "hidden") out.warning = HIDDEN_WARNING;
    return out;
  }

  async release() {
    this.requireReleaseForm();
    return this.releaseState();
  }

  async prepare() {
    this.requireConsole();
    this.begin();
    if (!/\/releases\/\d+\/prepare$/.test(this.parsePath().page)) {
      // With a saved draft, "Create new release" is there but disabled.
      const find = () => this.button("Edit release") || this.button("Create new release");
      const button = await this.until(find, 5000);
      if (!button) throw new Error('No "Create new release" or "Edit release" button here. Open a track first, e.g. go internal testing.');
      if (!this.enabled(button)) throw new Error(`"${this.label(button)}" is disabled on this page.`);
      bsc.fireClick(button);
    }
    const arrived = await this.until(() => /\/releases\/\d+\/prepare$/.test(this.parsePath().page) && this.nameField(), 15000);
    if (!arrived) throw new Error(`The release form did not open (now at ${location.pathname}).`);
    await this.settle(6000);
    return this.releaseState();
  }

  async upload(...parts) {
    this.requireReleaseForm();
    this.begin();
    const file = parts.join(" ").trim();
    if (!/\.aab$/i.test(file)) throw new Error("usage: upload <absolute path.aab>");
    const selector = 'artifact-uploader input[type="file"][accept=".aab"]';
    const before = this.releaseState().uploader;
    await bsc.setFiles({ selector, files: [file] });
    const started = await this.until(() => {
      const now = this.releaseState();
      return now.busy || now.uploader !== before;
    }, 10000);
    const state = this.releaseState();
    if (!started) state.note = "The file was handed to the page, but the upload box has not changed. Run release again before retrying.";
    return state;
  }

  async fillField(field, text) {
    bsc.fill(field, text, { typing: true, change: true });
    field.dispatchEvent(new FocusEvent("blur"));
    await this.sleep(500);
    if (field.value !== text) throw new Error(`The field did not keep the text; it now reads "${field.value}".`);
    return this.releaseState();
  }

  async name(...parts) {
    this.requireReleaseForm();
    this.begin();
    const text = bsc.clean(parts.join(" "));
    if (!text) throw new Error("usage: name <text>");
    return this.fillField(this.nameField(), text);
  }

  async notes(...parts) {
    this.requireReleaseForm();
    this.begin();
    let text = parts.join(" ").trim();
    if (!text) throw new Error("usage: notes <text|@file:path>");
    const field = this.notesField();
    if (!field) throw new Error("No release notes field on this page.");
    if (!/<[a-z]{2,3}(-[A-Za-z0-9]+)?>/.test(text)) text = `<en-US>\n${text}\n</en-US>`;
    return this.fillField(field, text);
  }

  async next() {
    this.requireReleaseForm();
    this.begin();
    // Accepted means: nothing uploading, a bundle listed and "Next" enabled.
    const ready = await this.until(() => {
      const s = this.releaseState();
      return !s.busy && s.bundles.length && s.canContinue;
    }, 12000);
    if (!ready) {
      const state = this.releaseState();
      if (state.busy) return { pressed: false, waiting: true, ...state };
      throw new Error(
        `Not pressing Next: ${state.bundles.length ? '"Next" is disabled' : "no app bundle is listed"}. The upload box says: ${state.uploader}`
      );
    }
    const form = location.pathname;
    bsc.fireClick(this.button("Next"));
    const moved = await this.until(() => location.pathname !== form || this.openDialog(), 10000);
    let settled = await this.settle(6000);
    // Errors and warnings are collapsed: open them so the text includes them.
    const more = this.outlet().querySelector('button[aria-label="Show more validation details"]');
    if (more) {
      bsc.fireClick(more);
      settled = await this.settle(4000);
    }
    return {
      pressed: true,
      moved: Boolean(moved) && location.pathname !== form,
      ...this.summary(settled),
      text: this.pageText().slice(0, 5000),
    };
  }

  async save() {
    this.requireReleaseForm();
    this.begin();
    if (this.releaseState().busy) throw new Error("An upload is still in progress. Wait until release shows busy: false.");
    const button = this.button("Save as draft");
    if (!button) throw new Error('No "Save as draft" button on this page.');
    if (!this.enabled(button)) throw new Error('"Save as draft" is disabled: there may be nothing new to save.');
    bsc.fireClick(button);
    // The button goes back to disabled once the console has the changes.
    const saved = await this.until(() => !this.enabled(this.button("Save as draft")) || this.openDialog(), 15000);
    await this.settle(5000);
    return { saved: Boolean(saved) && !this.openDialog(), ...this.releaseState() };
  }

  // ---- the preview of a release --------------------------------------------

  // An element by its debug-id on the page.
  part(id) {
    return this.outlet().querySelector(`[debug-id="${id}"]`);
  }

  // A table's rows as objects keyed by column. Rows carry extra cells for row
  // actions (empty, or "Details"), which are left out.
  records(root) {
    if (!root) return [];
    return this.tables(root).flatMap(({ columns, rows }) => {
      const names = columns.filter(Boolean);
      return rows
        .map((cells) => cells.filter((c) => c && c !== "Details"))
        .filter((cells) => cells.length === names.length)
        .map((cells) => Object.fromEntries(names.map((name, i) => [name, cells[i]])));
    });
  }

  // The "Release delivery" cards. The change is quoted as shown: the page marks
  // its direction, if at all, only with an icon.
  scorecards() {
    return [...this.outlet().querySelectorAll("console-scorecard")]
      .filter((card) => bsc.isDisplayed(card))
      .map((card) => {
        const comparison = card.querySelector('[id^="console-scorecard-description"]');
        const compared = this.label(comparison);
        return {
          label: this.label(card.querySelector('[debug-id="label-tooltip"] [role="button"]')),
          value: this.label(card.querySelector('[aria-describedby^="console-scorecard-label"]')) || null,
          ...(compared ? { change: this.label(comparison.previousElementSibling) || null, comparedWith: compared } : {}),
        };
      });
  }

  validations() {
    return [...this.outlet().querySelectorAll("single-validation")].map((v) => ({
      level: this.label(v.querySelector('[debug-id="validation-header"]')),
      message: this.label(v.querySelector('[debug-id="validation-description"]')),
    }));
  }

  async stats() {
    this.requireConsole();
    this.begin();
    if (!/\/releases\/\d+\/review$/.test(this.parsePath().page)) {
      throw new Error('This is not the "Preview and confirm" step. On the release form, run next.');
    }
    await this.until(() => this.part("added-artifacts-table"), 8000);
    const settled = await this.settle(6000);
    // Messages are not all in the page until their section is opened.
    const closed = [...this.outlet().querySelectorAll('button[aria-label="Show more validation details"]')];
    for (const button of closed) bsc.fireClick(button);
    if (closed.length) await this.settle(4000);

    const notes = this.part("whats-new-section")?.querySelector("whats-new-expandable");
    const publish = this.part("main-button");
    const out = {
      page: this.parsePath().page,
      release: this.label(this.outlet().querySelector('[debug-id="header-text"]')),
      newBundles: this.records(this.part("added-artifacts-table")),
      keptBundles: this.records(this.part("retained-artifacts-table")),
      leftOutBundles: this.records(this.part("deactivated-artifacts-table")),
      devices: this.records(this.part("supported-device-changes-section")),
      delivery: this.scorecards(),
      messages: this.validations(),
      // null: the page shows its "no release notes" placeholder.
      notes: !notes || notes.querySelector("empty-state") ? null : this.label(notes),
      publishButton: publish ? { label: this.label(publish), enabled: this.enabled(publish) } : null,
    };
    if (settled === false) out.settled = false;
    const dialog = this.openDialog();
    if (dialog) out.dialog = dialog;
    if (document.visibilityState === "hidden") out.warning = HIDDEN_WARNING;
    return out;
  }

  // ---- publishing ----------------------------------------------------------

  // The console's own "are you sure" for publishing. No other dialog is answered.
  confirmDialog() {
    return [...document.querySelectorAll("material-dialog")].find(
      (d) => bsc.isDisplayed(d) && /^Publish changes? on Google Play\?/.test(this.label(d))
    );
  }

  // Releasing cannot be taken back, so this takes the version codes a person
  // reviewed and refuses unless the page, read again now, still agrees.
  async publish(...codes) {
    this.requireConsole();
    if (!codes.length || !codes.every((c) => /^\d+$/.test(c))) {
      throw new Error("usage: publish <version code> (the new bundle's, as stats shows it; list each if there are several)");
    }
    const seen = await this.stats();
    const refuse = (why) => {
      throw new Error(`Not publishing: ${why}`);
    };
    if (seen.warning) refuse(seen.warning);
    if (seen.settled === false) refuse("the page is still loading. Run stats again.");
    // A confirmation left open by an earlier try is picked up where it stopped.
    if (seen.dialog && !this.confirmDialog()) refuse(`a dialog is open: ${seen.dialog}`);

    // "50 (1.1.0)" -> "50"
    const found = seen.newBundles.map((b) => /^\d+/.exec(b.Version || "")?.[0]);
    const same = found.length && found.length === codes.length && found.every((c) => codes.includes(c));
    if (!same) refuse(`the new bundles here are ${found.join(", ") || "none"}, not ${codes.join(", ")}.`);

    const errors = seen.messages.filter((m) => /error/i.test(m.level));
    const errorBox = this.part("errors-expandable");
    if (errors.length || (errorBox && bsc.isDisplayed(errorBox))) {
      refuse(`the page reports errors. ${errors.map((m) => m.message).join(" ")}`.trim());
    }

    const button = this.part("main-button");
    const label = this.label(button);
    if (label !== "Save and publish") refuse(`expected a "Save and publish" button, found ${label ? `"${label}"` : "none"}.`);
    if (!this.enabled(button)) refuse('"Save and publish" is disabled.');

    const preview = location.pathname;
    const moved = () => location.pathname !== preview;
    if (!this.confirmDialog()) {
      bsc.fireClick(button);
      await this.until(() => moved() || this.openDialog(), 8000);
    }
    const confirmation = this.confirmDialog();
    if (confirmation) {
      const yes = [...confirmation.querySelectorAll("button")].filter(
        (b) => bsc.isDisplayed(b) && this.label(b) === label && this.enabled(b)
      );
      if (yes.length === 1) {
        bsc.fireClick(yes[0]);
        await this.until(() => !this.confirmDialog() && (moved() || this.openDialog()), 10000);
      }
    }
    const settled = await this.settle(5000);
    const dialog = this.openDialog();
    const left = moved();
    return {
      pressed: label,
      versionCodes: found,
      // True when the console moved on from the preview and no dialog is open.
      published: left && !dialog,
      ...(dialog ? { note: "A dialog is open. Read it and answer it in the browser." } : {}),
      ...(!left && !dialog ? { note: "The page did not change. Check it in the browser before trying again." } : {}),
      ...this.summary(settled),
      text: this.pageText().slice(0, 2000),
    };
  }
}
