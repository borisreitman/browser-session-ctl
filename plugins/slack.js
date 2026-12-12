// Built-in plugin: Slack web client (app.slack.com/client/<team>/<conversation>).
//
//   browser-session-ctl plugin.slack status
//   browser-session-ctl plugin.slack dms
//   browser-session-ctl plugin.slack whois "Jane Example"
//   browser-session-ctl plugin.slack open "Jane Example"
//   browser-session-ctl plugin.slack thread --limit 10
//   browser-session-ctl plugin.slack draft "Jane Example" "text, not sent"
//   browser-session-ctl plugin.slack send "Jane Example" "hello"
//
// Slack's web client is React 19, so clicks go through bsc.reactClick. The composer is
// a Quill editor (a contenteditable, not an <input>): bsc.fill cannot write to it, so
// text goes in with document.execCommand("insertText"), which Quill treats as typing.
// Direct messages are the rows of the sidebar's "Direct messages" section
// (data-qa-channel-sidebar-channel-type="im"); the row id is the conversation id
// ("D..."), and the avatar URL carries the other person's user id ("U...").
//
// Two people can share one display name, so a name that matches more than one DM is an
// error that lists the candidates (conversation id, user id); pass the conversation id
// ("D...") or the user id ("U...") instead, and use `whois` to read each one's email.
//
// `send` posts a message and is the only method that does. It needs an explicit
// recipient (it never sends to "whatever is open"), checks the right conversation is
// open, refuses text starting with "/" (Slack would run it as a slash command), and
// only reports success once the message shows up in the conversation.
//
// The tab must be visible: in a hidden tab (window covered by another) Slack stops
// rendering, and the plugin says so instead of guessing.
class Plugin {
  help() {
    return {
      namespace: "slack",
      methods: {
        help: "Show this message.",
        status: "status — url, workspace, signed-in user, the open conversation, composer draft.",
        dms: "dms [--unread] — direct messages in the sidebar: {id, name, userId, unread, you, url}. Only rows the sidebar has rendered (it scrolls).",
        whois: "whois <who> — open the DM's profile panel: {name, email, presence, localTime}. Use it to tell apart two people with one display name.",
        open: "open <who> — switch to a DM (client-side, no reload). <who> is a name, a conversation id (D...) or a user id (U...).",
        thread: "thread [<who>] [--limit N] — messages loaded in the open DM (or <who>): [{ts, iso, author, text}]. Only what Slack has rendered (the newest screenful).",
        draft: "draft <who> <text...> [--replace] — type text into that DM's composer WITHOUT sending. Refuses if the composer already holds text unless --replace.",
        clear: "clear <who> — empty that DM's composer (discard a draft).",
        send: "send <who> <text...> — post a DM. Needs an explicit recipient; refuses a name that matches several DMs, text starting with \"/\", and a composer that already holds text. Returns the posted message once it appears. Use @file:<path> or @- for long or multi-line text.",
      },
    };
  }

  // ---------------------------------------------------------------- helpers

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  parseArgs(args) {
    const valued = new Set(["limit"]);
    const bools = new Set(["unread", "replace"]);
    const flags = {};
    const words = [];
    for (let i = 0; i < args.length; i += 1) {
      const a = String(args[i]);
      if (a.startsWith("--") && valued.has(a.slice(2))) {
        flags[a.slice(2)] = String(args[i + 1] === undefined ? "" : args[i + 1]);
        i += 1;
      } else if (a.startsWith("--") && bools.has(a.slice(2))) {
        flags[a.slice(2)] = true;
      } else {
        words.push(a);
      }
    }
    return { words, flags };
  }

  requireSlack() {
    if (!/(^|\.)slack\.com$/.test(location.hostname) || !/^\/client\//.test(location.pathname)) {
      throw new Error("Not in the Slack web client (" + location.href + "). Open https://app.slack.com/client/ first.");
    }
    if (document.hidden) {
      throw new Error(
        "This tab is hidden (its window is covered or minimized), so Slack is not rendering. Bring the Chrome window with the Slack tab to the front and retry."
      );
    }
  }

  teamId() {
    const m = location.pathname.match(/^\/client\/(T[0-9A-Z]+)/);
    return m ? m[1] : null;
  }

  currentConversationId() {
    const m = location.pathname.match(/^\/client\/T[0-9A-Z]+\/([A-Z][0-9A-Z]+)/);
    return m ? m[1] : null;
  }

  me() {
    const b = [...document.querySelectorAll("button[aria-label^='User: ']")][0];
    return b ? bsc.clean(b.getAttribute("aria-label").replace(/^User:\s*/, "")) : null;
  }

  composer() {
    return document.querySelector("[data-qa='texty_input']");
  }

  composerText() {
    const c = this.composer();
    if (!c || c.classList.contains("ql-blank")) return "";
    return c.innerText.replace(/\n+$/, "");
  }

  // ------------------------------------------------------------ DM sidebar

  dmRows() {
    return [...document.querySelectorAll("[data-qa='channel-sidebar-channel'][data-qa-channel-sidebar-channel-type='im']")];
  }

  parseDm(row) {
    const id = row.getAttribute("data-qa-channel-sidebar-channel-id");
    const lines = (row.innerText || "").split("\n").map((s) => bsc.clean(s)).filter(Boolean);
    const you = row.getAttribute("data-qa-channel-sidebar-is-you") === "true";
    const img = row.querySelector("img[src*='slack-edge.com']");
    const u = img && (img.getAttribute("src") || "").match(/-(U[0-9A-Z]+)-/);
    const badge = lines.length > 1 && /^\d+$/.test(lines[lines.length - 1]) ? Number(lines[lines.length - 1]) : 0;
    return {
      id,
      name: lines[0] || null,
      userId: u ? u[1] : null,
      unread: badge,
      you,
      url: this.teamId() ? "https://app.slack.com/client/" + this.teamId() + "/" + id : null,
    };
  }

  dms(...args) {
    this.requireSlack();
    const { flags } = this.parseArgs(args);
    let list = this.dmRows().map((r) => this.parseDm(r));
    if (flags.unread) list = list.filter((d) => d.unread > 0);
    return { count: list.length, dms: list };
  }

  // Resolve <who> to exactly one DM row. Never guesses between several.
  resolveDm(who) {
    const q = bsc.clean(who || "");
    if (!q) throw new Error("Say who: a name, a conversation id (D...) or a user id (U...).");
    const all = this.dmRows().map((row) => ({ row, ...this.parseDm(row) }));
    let hits = all.filter((d) => d.id === q || d.userId === q);
    if (!hits.length) {
      const lower = q.toLowerCase();
      hits = all.filter((d) => (d.name || "").replace(/\s*you$/i, "").toLowerCase() === lower);
      if (!hits.length) hits = all.filter((d) => (d.name || "").toLowerCase().includes(lower));
    }
    if (!hits.length) {
      throw new Error(
        'No DM in the sidebar matches "' + q + '" (rendered: ' + all.map((d) => d.name).join(", ") + "). Scroll the sidebar or pass a conversation id."
      );
    }
    if (hits.length > 1) {
      throw new Error(
        'More than one DM matches "' + q + '": ' + hits.map((d) => d.name + " (dm " + d.id + ", user " + d.userId + ")").join("; ") +
          ". Pass a conversation id (D...) or user id (U...); `whois` shows each one's email."
      );
    }
    return hits[0];
  }

  // Open a DM and wait until Slack has actually switched the pane to it.
  async openDm(who) {
    this.requireSlack();
    const dm = this.resolveDm(who);
    if (this.currentConversationId() !== dm.id) await bsc.reactClick(dm.row);
    const switched = await bsc.waitFor(() => {
      if (this.currentConversationId() !== dm.id) return null;
      const header = document.querySelector("[data-qa='view_header']");
      const first = header && bsc.clean(header.innerText.split("\n")[0]);
      const stale = [...document.querySelectorAll("[data-qa='message_container'][data-msg-channel-id]")].some(
        (m) => m.getAttribute("data-msg-channel-id") !== dm.id
      );
      return first && !stale && this.composer() ? true : null;
    }, 40, 250);
    if (!switched) throw new Error("Slack did not switch to the DM " + dm.id + " (" + dm.name + ").");
    return { id: dm.id, name: bsc.clean((dm.name || "").replace(/\s*you$/i, "")), userId: dm.userId, you: dm.you };
  }

  async open(who) {
    const dm = await this.openDm(who);
    return { opened: true, dm, url: location.href };
  }

  // ----------------------------------------------------------------- reads

  status() {
    const onSlack = /(^|\.)slack\.com$/.test(location.hostname);
    const header = document.querySelector("[data-qa='view_header']");
    const title = document.title.match(/^(.*?) \((Channel|DM|Group DM)\) - (.*) - Slack/);
    return {
      url: location.href,
      onSlack,
      hidden: document.hidden,
      ...(document.hidden ? { warning: "tab is hidden; Slack is not rendering" } : {}),
      team: this.teamId(),
      workspace: title ? title[3] : null,
      me: this.me(),
      conversation: {
        id: this.currentConversationId(),
        name: title ? title[1] : header ? bsc.clean(header.innerText.split("\n")[0]) : null,
        kind: title ? title[2] : null,
      },
      draft: this.composerText() || null,
    };
  }

  messageText(container) {
    const content = container.querySelector("[data-qa='message_content']");
    if (!content) return "";
    // innerText on a detached clone loses line breaks, so walk the live nodes.
    const skip = "[hidden], [data-qa='message_sender'], a[data-ts], [data-qa^='aria-labelledby']";
    const block = /^(DIV|P|LI|UL|OL|PRE|BLOCKQUOTE)$/;
    let out = "";
    const walk = (n) => {
      if (n.nodeType === 3) out += n.nodeValue;
      else if (n.nodeType === 1 && !n.matches(skip)) {
        if (n.tagName === "BR") out += "\n";
        else {
          if (block.test(n.tagName) && out && !out.endsWith("\n")) out += "\n";
          n.childNodes.forEach(walk);
          if (block.test(n.tagName) && !out.endsWith("\n")) out += "\n";
        }
      }
    };
    walk(content);
    return out.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  readMessages() {
    const out = [];
    let author = null;
    for (const c of document.querySelectorAll("[data-qa='message_container']")) {
      const sender = c.querySelector("[data-qa='message_sender_name']");
      if (sender) author = bsc.clean(sender.innerText);
      const ts = c.getAttribute("data-msg-ts");
      // A message still being sent carries a placeholder id, not "<seconds>.<micros>".
      if (!ts || !/^\d+\.\d+$/.test(ts)) continue;
      out.push({
        ts,
        iso: new Date(Number(ts) * 1000).toISOString(),
        author,
        text: this.messageText(c),
      });
    }
    return out;
  }

  async thread(...args) {
    this.requireSlack();
    const { words, flags } = this.parseArgs(args);
    const dm = words.length ? await this.openDm(words.join(" ")) : null;
    let messages = this.readMessages();
    if (flags.limit) messages = messages.slice(-Number(flags.limit));
    return { conversation: dm ? dm.id : this.currentConversationId(), count: messages.length, messages };
  }

  async whois(...args) {
    const dm = await this.openDm(args.join(" "));
    const opener = [...document.querySelectorAll("button")].find((b) => /^View Profile$/i.test(bsc.clean(b.innerText)));
    if (!opener) throw new Error("No 'View Profile' button in this DM's intro (scroll to the top of the conversation).");
    await bsc.reactClick(opener);
    const panel = await bsc.waitFor(() => {
      const text = (document.body.innerText.match(/(?:^|\n)Profile\n(?!Today)[\s\S]*?Contact information[\s\S]*?Email Address\n\S+/) || [])[0];
      return text || null;
    }, 30, 250);
    if (!panel) throw new Error("The profile panel did not open.");
    const lines = panel.split("\n").map((s) => bsc.clean(s)).filter(Boolean);
    const at = (label) => lines[lines.indexOf(label) + 1] || null;
    return {
      dm: dm.id,
      userId: dm.userId,
      name: lines[1] || null,
      presence: lines[2] || null,
      localTime: (lines.find((l) => /local time$/.test(l)) || "").replace(/ local time$/, "") || null,
      email: at("Email Address"),
    };
  }

  // ----------------------------------------------------------------- write

  // Put text into the (empty or replaced) composer without sending.
  async typeIntoComposer(text, replace) {
    const c = this.composer();
    if (!c) throw new Error("No message composer on this page.");
    const existing = this.composerText();
    if (existing && !replace) {
      throw new Error("The composer already holds text (" + JSON.stringify(existing.slice(0, 60)) + "). Send or clear it, or pass --replace.");
    }
    c.focus();
    if (existing) {
      document.execCommand("selectAll");
      document.execCommand("delete");
    }
    text.split("\n").forEach((line, i) => {
      if (i > 0) document.execCommand("insertParagraph");
      if (line) document.execCommand("insertText", false, line);
    });
    const typed = await bsc.waitFor(() => (this.composerText() ? true : null), 20, 100);
    if (!typed) throw new Error("The composer did not take the text.");
    return this.composerText();
  }

  messageArg(words) {
    const text = words.join(" ").replace(/\r\n/g, "\n").replace(/\n+$/, "");
    if (!text.trim()) throw new Error("No message text given.");
    return text;
  }

  async draft(...args) {
    const { words, flags } = this.parseArgs(args);
    const text = this.messageArg(words.slice(1));
    const dm = await this.openDm(words[0]);
    await this.typeIntoComposer(text, !!flags.replace);
    return { drafted: true, sent: false, dm, text: this.composerText() };
  }

  async clear(...args) {
    const dm = await this.openDm(args.join(" "));
    const c = this.composer();
    const had = this.composerText();
    if (had) {
      c.focus();
      document.execCommand("selectAll");
      document.execCommand("delete");
      const empty = await bsc.waitFor(() => (!this.composerText() ? true : null), 20, 100);
      if (!empty) throw new Error("Could not empty the composer.");
    }
    return { cleared: !!had, dm, was: had || null };
  }

  async send(...args) {
    const { words } = this.parseArgs(args);
    const text = this.messageArg(words.slice(1));
    if (text.startsWith("/")) {
      throw new Error('Text starting with "/" would run as a Slack slash command, not post as a message. Not sent.');
    }
    const dm = await this.openDm(words[0]);
    const before = new Set(this.readMessages().map((m) => m.ts));
    await this.typeIntoComposer(text, false);

    // Last look before posting: still the same conversation, composer holds exactly the text.
    if (this.currentConversationId() !== dm.id) throw new Error("The open conversation changed while typing. Not sent.");
    const button = document.querySelector("[data-qa='texty_send_button']");
    if (!button || button.getAttribute("aria-disabled") === "true") throw new Error("Slack's send button is not enabled. Not sent.");
    await bsc.reactClick(button);

    const want = bsc.clean(text.split("\n")[0]);
    const me = this.me();
    const posted = await bsc.waitFor(() => {
      if (this.currentConversationId() !== dm.id) return null;
      const m = this.readMessages().find((x) => !before.has(x.ts) && bsc.clean(x.text).startsWith(want));
      return m && !this.composerText() ? m : null;
    }, 40, 250);
    if (!posted) {
      throw new Error("Clicked send, but the message did not appear in the conversation. Check it in the tab before retrying (it may still have been posted).");
    }
    return { sent: true, dm, as: me, message: posted };
  }
}
