// Built-in plugin: look up patents and applications in USPTO Patent Center.
//
//   browser-session-ctl --tab <id> plugin.uspto lookup 10000000
//
// Read-only. It works the site the way a person does (search box, links, tabs) and
// reads what is on screen; it never calls Patent Center's data endpoints itself.
// The tab must be on patentcenter.uspto.gov and signed in: signed out, Patent
// Center shows no search box.
//
// The sidecar gives a command 30 seconds, so every method stays well inside that
// (see `track`, which stops early and says what is left).

const TABS = {
  documents: { label: "Documents & Transactions", path: "/ifw/docs" },
  continuity: { label: "Continuity", path: "/continuity" },
  fees: { label: "Fee payment history", path: "/fee-history" },
  data: { label: "Application Data", path: null },
};

// Maintenance fees of a utility patent, in months after grant: the window opens,
// the fee is due without surcharge, and the patent expires if still unpaid.
const MAINTENANCE = [
  { year: 3.5, codes: /^[123]551\b/, opens: 36, due: 42, expires: 48 },
  { year: 7.5, codes: /^[123]552\b/, opens: 84, due: 90, expires: 96 },
  { year: 11.5, codes: /^[123]553\b/, opens: 132, due: 138, expires: 144 },
];

class Plugin {
  help() {
    return {
      namespace: "uspto",
      note: "USPTO Patent Center, read-only, through the page itself. Open https://patentcenter.uspto.gov/ and sign in first. <number> is a patent number (10000000, 10,000,000, US10000000B2) or an application number (16/123,456); left out, it means the application on screen.",
      methods: {
        list: "list [docket] — applications whose attorney docket number matches (* is a wildcard; default *).",
        lookup: "lookup <number> — title, status, dates and application data.",
        status: "status <number> — status, latest transactions and maintenance fees: what was paid and what is next.",
        track: "track [number …] — status in brief for each number (default: every application list finds). Stops before the command times out and returns `remaining`.",
        fees: "fees [number] — fee payment history and the maintenance fee schedule.",
        history: "history [number] [limit] — transaction history, newest first (default 25).",
        documents: "documents [number] [limit] — documents in the file wrapper, newest first (default 25). Downloads nothing.",
        continuity: "continuity [number] — parent and child applications.",
      },
    };
  }

  // --- page helpers ------------------------------------------------------------

  text(el) {
    return bsc.clean(el ? el.textContent : "");
  }

  byText(selector, label) {
    return [...document.querySelectorAll(selector)].find((e) => this.text(e) === label && bsc.isDisplayed(e));
  }

  async need(fn, what, ms = 8000) {
    const got = await bsc.waitFor(fn, Math.ceil(ms / 250), 250);
    if (!got) throw new Error(`timed out waiting for ${what}`);
    return got;
  }

  searchBox() {
    return document.querySelector("#TxtBox_bibData_search_input");
  }

  async searchPage() {
    if (location.hostname !== "patentcenter.uspto.gov") {
      throw new Error("this tab is not on Patent Center: open https://patentcenter.uspto.gov/ first");
    }
    // Start from a fresh page, so a previous search's results are never read as this one's.
    if (location.pathname === "/search" && document.querySelector("table")) {
      const home = await this.need(() => this.byText("a", "Home"), 'the "Home" menu link');
      bsc.fireClick(home);
      await this.need(() => location.pathname === "/" && !document.querySelector("table"), "the home page");
    }
    if (location.pathname !== "/search") {
      const link = await this.need(() => this.byText("a", "Search"), 'the "Search" menu link (signed in to Patent Center?)');
      bsc.fireClick(link);
    }
    return this.need(() => location.pathname === "/search" && this.searchBox(), "the search box");
  }

  async search(type, query) {
    const input = await this.searchPage();
    const group = input.closest(".input-group");
    const toggle = group.querySelector("button.dropdown-toggle");
    if (this.text(toggle) !== type) {
      bsc.fireClick(toggle);
      const item = await this.need(() => [...group.querySelectorAll(".dropdown-item")].find((e) => this.text(e) === type), `the "${type}" search type`);
      bsc.fireClick(item);
      await this.need(() => this.text(toggle) === type, `the search type to change to "${type}"`);
    }
    // The form can clear the box just after the type changes, submitting an empty
    // query. Check where the site went, and submit again if the query was lost.
    for (let attempt = 0; attempt < 3; attempt++) {
      await bsc.sleep(600);
      const box = this.searchBox();
      if (!box) return;
      bsc.fill(box, query);
      await bsc.sleep(200);
      bsc.fireClick(box.closest(".input-group").querySelector("button[type='submit']"));
      const docket = type === "Attorney docket #";
      const accepted = await bsc.waitFor(
        () => location.pathname !== "/search" || (docket && new URLSearchParams(location.search).get("query") === query),
        docket ? 8 : 24, 250);
      if (accepted) return;
      // A number nobody has leaves the page as it was, with the query still in the box.
      if (!docket && this.searchBox()?.value === query) throw new Error(`nothing found for ${type} ${query}`);
    }
    throw new Error(`the search form did not take "${query}"`);
  }

  parseNumber(value) {
    const raw = String(value).trim().toUpperCase();
    if (raw.includes("/")) return { type: "Application #", number: raw.replace(/[^0-9]/g, "") };
    const number = raw.replace(/^US/, "").replace(/[\s,]/g, "").replace(/(\d)[AB]\d$/, "$1");
    if (!/^(D|RE|PP)?\d+$/.test(number)) throw new Error(`not a patent or application number: ${value}`);
    // Eight bare digits could be either; application numbers in use are far above patent numbers.
    return { type: /^\d+$/.test(number) && +number >= 14000000 ? "Application #" : "Patent #", number };
  }

  appPath() {
    return (location.pathname.match(/^\/applications\/([^/]+)/) || [])[1] || null;
  }

  header() {
    const body = bsc.clean(document.body.innerText);
    const pick = (re) => (body.match(re) || [])[1] || null;
    return {
      application: pick(/Application # ([\d/,]+)/),
      patent: pick(/Patent # ([A-Z]*[\d,]+)/),
      docket: pick(/Attorney Docket ?# ?(\S+?)(?: ?Edit| Patent #| Issued| Filing)/),
      title: this.text([...document.querySelectorAll("h1,h2,h3,h4")].find((h) => /^\d\d\/[\d,]+ \|/.test(this.text(h)))?.parentElement)
        .replace(/^.*?\|[^:]*:\s*/, "").replace(/(Private|Public) view.*$/, "").trim() || null,
      filed: pick(/Filing or 371 \(c\) date ?(\d\d\/\d\d\/\d{4})/),
      issued: pick(/Issued ?- ?(\d\d\/\d\d\/\d{4})/),
      status: pick(/\bStatus ?(.+?\d\d\/\d\d\/\d{4})/),
    };
  }

  // Shows an application: by searching for it, unless it is already on screen.
  async open(value) {
    if (value === undefined) {
      if (!this.appPath()) throw new Error("no application on screen: give a patent or application number");
    } else {
      const { type, number } = this.parseNumber(value);
      const shown = this.appPath() && this.header();
      const same = shown && String(type === "Patent #" ? shown.patent : shown.application).replace(/[/,]/g, "") === number;
      if (!same) {
        await this.search(type, number);
        await this.need(() => this.appPath(), `application ${value} to open (no such number, or not visible to you)`, 10000);
      }
    }
    await this.need(() => this.header().status, "the application header", 10000);
    return this.header();
  }

  tables() {
    return [...document.querySelectorAll("table")].map((table) => {
      const head = [...table.querySelectorAll("thead th")].map((th) => this.text(th).replace(/ ?north ?south/g, "").trim());
      const rows = [...table.querySelectorAll("tbody tr")].map((tr) => [...tr.cells].map((c) => this.text(c)));
      return { table, head, rows: rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]).filter(([h]) => h && h !== "info_outline"))) };
    });
  }

  findTable(...columns) {
    return this.tables().find((t) => columns.every((c) => t.head.includes(c)));
  }

  async tab(name) {
    const { label, path } = TABS[name];
    if (path && location.pathname.includes(path)) return;
    const link = await this.need(() => this.byText("a", label), `the "${label}" tab`);
    bsc.fireClick(link);
    if (path) await this.need(() => location.pathname.includes(path), `the "${label}" tab to open`);
  }

  // --- application list --------------------------------------------------------

  async list(docket = "*") {
    await this.search("Attorney docket #", docket);
    const found = await bsc.waitFor(() => {
      if (this.appPath() && this.header().status) return "one";
      const t = this.findTable("Application #");
      return t && t.rows.length ? "many" : null;
    }, 48, 250);
    if (!found) return { docket, total: 0, applications: [], note: "nothing on screen for that docket number" };
    if (found === "one") return { docket, total: 1, applications: [this.header()] };
    let rows = this.findTable("Application #").rows;
    for (let same = 0, i = 0; same < 4 && i < 20; i++) {
      await bsc.sleep(250);
      const next = this.findTable("Application #")?.rows || [];
      same = JSON.stringify(next) === JSON.stringify(rows) ? same + 1 : 0;
      rows = next;
    }
    return { docket, total: rows.length, applications: rows };
  }

  // --- one application ---------------------------------------------------------

  async lookup(number) {
    const header = await this.open(number);
    await this.tab("data");
    const labels = ["Application type", "Examiner", "Group art unit", "Class/subclass", "AIA (first inventor to file)", "Entity status", "Earliest publication #", "Earliest publication date", "Assignee for publication", "Intl. registration # (Hague)", "Intl. registration publication date", "Confirmation #", "Correspondence address", "Inventors", "Applicants"];
    const lines = await this.need(() => {
      const t = document.body.innerText;
      const from = t.indexOf("Application type");
      return from >= 0 && t.slice(from, t.indexOf("Receive updates", from))
        .replace(/(Intl\. registration|Assignee for publication|Earliest publication)/g, "\n$1").split(/\n|\t/).map((l) => l.trim()).filter(Boolean);
    }, "the application data");
    const data = {};
    let key = null;
    for (const raw of lines) {
      // Labels can share a line with the previous value, and editable ones end in "Edit".
      const line = raw.replace(/ ?Edit$/, "");
      const label = labels.find((l) => line.startsWith(l));
      if (label) {
        key = label;
        data[key] = line.slice(label.length).trim();
      } else if (key && line) {
        data[key] = `${data[key]} ${line}`.trim();
      }
    }
    delete data["Correspondence address"];
    for (const [k, v] of Object.entries(data)) if (v === "" || v === "-") delete data[k];
    return { ...header, data, url: location.href };
  }

  async readFees() {
    await this.tab("fees");
    const table = await this.need(() => this.findTable("Fee Code") || /No (fee|data|record)/i.test(document.body.innerText), "the fee history");
    return table === true ? [] : table.rows.map((r) => ({ date: r["Accounting Date"], fee: r["Fee Code"], total: r.Total, method: r["Payment Method"] }));
  }

  // Dates are worked out from the grant date; which fees are paid comes from the history.
  maintenance(header, payments, today = new Date()) {
    if (!header.issued) return { note: "not granted: no maintenance fees yet" };
    if (/^(D|PP)/.test(header.patent || "")) return { note: "design and plant patents have no maintenance fees" };
    const [month, day, year] = header.issued.split("/").map(Number);
    const after = (months) => new Date(Date.UTC(year, month - 1 + months, day)).toISOString().slice(0, 10);
    const now = today.toISOString().slice(0, 10);
    const schedule = MAINTENANCE.map((m) => {
      const paid = payments.find((p) => m.codes.test(p.fee));
      const row = { year: m.year, opens: after(m.opens), due: after(m.due), expires: after(m.expires) };
      if (paid) return { ...row, state: "paid", paidOn: paid.date, amount: paid.total };
      const state = now < row.opens ? "not yet open" : now <= row.due ? "open" : now <= row.expires ? "late: surcharge applies" : "missed";
      return { ...row, state };
    });
    return { schedule, next: schedule.find((s) => s.state !== "paid") || null };
  }

  async fees(number) {
    const header = await this.open(number);
    const payments = await this.readFees();
    return { ...header, maintenance: this.maintenance(header, payments), payments };
  }

  async readHistory() {
    await this.tab("documents");
    let table = this.findTable("Transaction Description");
    if (!table) {
      const sub = await this.need(() => this.byText("a,button,[role=tab]", "Transactions"), "the Transactions sub-tab");
      bsc.fireClick(sub);
      table = await this.need(() => {
        const t = this.findTable("Transaction Description");
        return t && t.rows.some((r) => r.Date) ? t : null;
      }, "the transaction history");
    }
    return table.rows;
  }

  async history(number, limit = "25") {
    const header = await this.open(number);
    const rows = await this.readHistory();
    return { ...header, total: rows.length, transactions: rows.slice(0, +limit) };
  }

  async documents(number, limit = "25") {
    const header = await this.open(number);
    await this.tab("documents");
    if (!this.findTable("Doc code")) {
      const sub = this.byText("a,button,[role=tab]", "Documents");
      if (sub) bsc.fireClick(sub);
    }
    // The table first holds a "No Data Available" row, then the documents.
    const table = await this.need(() => {
      const t = this.findTable("Doc code");
      return t && t.rows.some((r) => r["Doc code"]) ? t : null;
    }, "the document list");
    const rows = table.rows.map((r) => ({ date: r["Mail room date"], code: r["Doc code"], description: r["Doc description"], pages: r.Pages }));
    return { ...header, shown: Math.min(rows.length, +limit), listed: rows.length, documents: rows.slice(0, +limit) };
  }

  async continuity(number) {
    const header = await this.open(number);
    await this.tab("continuity");
    const related = () => this.tables()
      .filter((t) => t.head.includes("Parent application #"))
      .flatMap((t) => t.rows.filter((r) => r["Parent application #"]));
    // Nothing to wait for on an application with no relatives, so give up quietly.
    await bsc.waitFor(() => related().length, 24, 250);
    await bsc.sleep(500);
    return { ...header, related: related() };
  }

  async status(number) {
    const header = await this.open(number);
    const payments = await this.readFees();
    const transactions = await this.readHistory();
    return { ...header, maintenance: this.maintenance(header, payments), latest: transactions.slice(0, 5) };
  }

  async track(...numbers) {
    const started = Date.now();
    let queue = numbers;
    if (!queue.length) {
      const { applications } = await this.list();
      queue = applications.map((a) => a.application || a["Application #"]).filter(Boolean);
    }
    const results = [];
    let slowest = 0;
    while (queue.length) {
      // Leave room for one more application before the 30 s limit.
      if (results.length && Date.now() - started + slowest > 24000) break;
      const from = Date.now();
      const [number, ...rest] = queue;
      try {
        const header = await this.open(number);
        const m = this.maintenance(header, await this.readFees());
        results.push({ ...header, nextFee: m.next || m.note || "none left" });
      } catch (e) {
        results.push({ number, error: e.message });
      }
      queue = rest;
      slowest = Math.max(slowest, Date.now() - from);
    }
    return queue.length ? { results, remaining: queue } : { results };
  }
}
