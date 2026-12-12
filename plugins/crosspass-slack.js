// @requires slack
// Built-in plugin: drive CrossPass's Slack integration from the Slack web client.
//
//   browser-session-ctl -p alice plugin.crosspass-slack command "Bob Debuggins"
//   browser-session-ctl -p alice plugin.crosspass-slack links
//   browser-session-ctl -p alice plugin.crosspass-slack links --scheme crosspass-alt
//
// This is the slack plugin plus the CrossPass slash command. `command` types
// "/crosspass" into a DM and submits it; Slack answers with an ephemeral message
// holding the Create New Share button. `links` reads every crosspass:// URL in the
// open conversation and rewrites it to another scheme (default crosspass-alt) so an
// alt build of the desktop app, which the server never addresses, can be handed the
// same link.
class Plugin extends globalThis.__bscPluginExports.slack {
  help() {
    const h = super.help();
    return {
      ...h,
      namespace: "crosspass-slack",
      note: "slack plugin plus the CrossPass slash command and crosspass:// link rewriting",
      methods: {
        ...h.methods,
        command: "command <who> [<slash command>] [--replace] — run a slash command (default /crosspass) in that DM and wait for the reply. Returns the links found.",
        rewrite: "rewrite [--scheme <name>] — turn on live rewriting: every crosspass:// link/button in Slack (now and as messages arrive) points at <name>:// instead (default crosspass-alt), so clicking it opens the alt app.",
        restore: "restore — turn rewriting off and put the original crosspass:// hrefs back.",
        links: "links [--scheme <name>] — crosspass:// URLs in the open conversation, each {original, url, label}. url uses --scheme (default crosspass-alt).",
      },
    };
  }

  parseArgs(args) {
    const valued = new Set(["limit", "scheme"]);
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

  rewriteScheme(url, scheme) {
    return url.replace(/^crosspass:\/\//, scheme + "://");
  }

  foundLinks(scheme) {
    const seen = new Set();
    const out = [];
    for (const a of document.querySelectorAll("a[href^='crosspass://'], a[data-bsc-crosspass-original]")) {
      const original = a.getAttribute("data-bsc-crosspass-original") || a.getAttribute("href");
      if (seen.has(original)) continue;
      seen.add(original);
      out.push({ original, url: this.rewriteScheme(original, scheme), label: bsc.clean(a.innerText) });
    }
    return out;
  }

  links(...args) {
    this.requireSlack();
    const { flags } = this.parseArgs(args);
    const scheme = flags.scheme || "crosspass-alt";
    const found = this.foundLinks(scheme);
    return { scheme, count: found.length, links: found };
  }

  rewriteAnchors(scheme) {
    let changed = 0;
    for (const a of document.querySelectorAll("a[href^='crosspass://']")) {
      if (!a.hasAttribute("data-bsc-crosspass-original")) a.setAttribute("data-bsc-crosspass-original", a.getAttribute("href"));
      a.setAttribute("href", this.rewriteScheme(a.getAttribute("data-bsc-crosspass-original"), scheme));
      changed += 1;
    }
    return changed;
  }

  rewrite(...args) {
    this.requireSlack();
    const { flags } = this.parseArgs(args);
    const scheme = flags.scheme || "crosspass-alt";
    const state = globalThis.__bscCrosspassRewrite;
    if (state) state.observer.disconnect();
    const apply = () => {
      for (const a of document.querySelectorAll("a[href^='crosspass://']")) {
        if (!a.hasAttribute("data-bsc-crosspass-original")) a.setAttribute("data-bsc-crosspass-original", a.getAttribute("href"));
        a.setAttribute("href", a.getAttribute("href").replace(/^crosspass:\/\//, scheme + "://"));
      }
    };
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true });
    globalThis.__bscCrosspassRewrite = { observer, scheme };
    const rewritten = this.rewriteAnchors(scheme);
    return { rewriting: true, scheme, rewritten, note: "links Slack adds later are rewritten too; run restore to undo" };
  }

  restore() {
    const state = globalThis.__bscCrosspassRewrite;
    if (state) state.observer.disconnect();
    globalThis.__bscCrosspassRewrite = null;
    let restored = 0;
    for (const a of document.querySelectorAll("a[data-bsc-crosspass-original]")) {
      a.setAttribute("href", a.getAttribute("data-bsc-crosspass-original"));
      a.removeAttribute("data-bsc-crosspass-original");
      restored += 1;
    }
    return { rewriting: false, restored };
  }

  async command(...args) {
    const { words, flags } = this.parseArgs(args);
    const slash = words.slice(1).join(" ") || "/crosspass";
    if (!/^\/[a-z0-9_-]+( |$)/i.test(slash)) throw new Error("Not a slash command: " + JSON.stringify(slash));
    const dm = await this.openDm(words[0]);
    const before = new Set(this.foundLinks("crosspass").map((l) => l.original));
    await this.typeIntoComposer(slash, !!flags.replace);
    if (this.currentConversationId() !== dm.id) throw new Error("The open conversation changed while typing. Not sent.");
    const button = document.querySelector("[data-qa='texty_send_button']");
    if (!button || button.getAttribute("aria-disabled") === "true") throw new Error("Slack's send button is not enabled. Not sent.");
    await bsc.reactClick(button);
    const scheme = flags.scheme || "crosspass-alt";
    const fresh = await bsc.waitFor(() => {
      const f = this.foundLinks(scheme).filter((l) => !before.has(l.original));
      return f.length ? f : null;
    }, 40, 250);
    if (!fresh) {
      throw new Error("Ran " + slash + " but no new crosspass:// link appeared as an href. The button may open its URL on click instead; look at the tab.");
    }
    return { ran: slash, dm, scheme, count: fresh.length, links: fresh };
  }
}
