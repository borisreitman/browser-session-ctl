// Built-in plugin: read the member list of a Meetup group (www.meetup.com/<group>/members/).
//
//   browser-session-ctl --tab <id> plugin.meetup members go [--group <slug>]
//   browser-session-ctl --tab <id> plugin.meetup members list [--limit N]
//
// Read-only. It reads only what the page itself renders for the signed-in user.
// Meetup shows a free account just a few members and puts the rest behind
// "See full list" (a paid feature); this plugin does not click that or work
// around it, so `members list` returns `gated: true` when the gate is shown.
// A member row exposes: display name (often a first name or screen name),
// profile URL (/members/<id>/), role, joined date and last-visit text.
// Navigating unloads the page, so `members go` only schedules the navigation.
class Plugin {
  help() {
    return {
      namespace: "meetup",
      methods: {
        help: "Show this message.",
        members:
          "members <go|list> — go [--group SLUG] navigates this tab to the group's all-members page (default: the group in the current URL); list [--limit N] returns {group, total, count, gated, members:[{name, url, id, role, joined, lastVisit}]} from the rows on screen.",
        status: "status — url, group slug, member total shown, and whether the full-list gate is displayed.",
      },
    };
  }

  clean(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  slug() {
    const m = location.pathname.match(/^\/([^/]+)\//);
    return m && !["members", "home", "messages", "find"].includes(m[1]) ? m[1] : null;
  }

  total() {
    const m = document.body.innerText.match(/(\d[\d,]*)\s+members/);
    return m ? Number(m[1].replace(/,/g, "")) : null;
  }

  gated() {
    return /See full list|unlock additional features/i.test(document.body.innerText);
  }

  status() {
    return { url: location.href, group: this.slug(), total: this.total(), gated: this.gated() };
  }

  async members(sub, ...args) {
    const flags = {};
    for (let i = 0; i < args.length; i += 1) {
      if (String(args[i]).startsWith("--")) { flags[String(args[i]).slice(2)] = String(args[i + 1] || ""); i += 1; }
    }
    if (sub === "go") {
      const slug = flags.group || this.slug();
      if (!slug) throw new Error("members go: pass --group <slug> (the part after meetup.com/)");
      const url = `https://www.meetup.com/${slug}/members/?op=all`;
      setTimeout(() => location.assign(url), 50);
      return { navigating: true, url };
    }
    if (sub === "list") {
      const limit = flags.limit ? Number(flags.limit) : 1000;
      const anchors = await bsc.waitFor(() => {
        const a = [...document.querySelectorAll("a[href*='/members/']")].filter((x) => /\/members\/\d+/.test(x.getAttribute("href")));
        return a.length ? a : null;
      }, 40, 250);
      if (!anchors) return { group: this.slug(), total: this.total(), count: 0, gated: this.gated(), members: [] };
      const seen = new Set();
      const members = [];
      for (const a of anchors) {
        const id = (a.getAttribute("href").match(/\/members\/(\d+)/) || [])[1];
        if (!id || seen.has(id)) continue;
        seen.add(id);
        let row = a;
        for (let i = 0; i < 6 && row.parentElement; i += 1) {
          row = row.parentElement;
          if (/Joined/.test(row.innerText) && row.querySelectorAll("a[href*='/members/']").length === 1) break;
        }
        const text = this.clean(row.innerText);
        const name = this.clean(a.innerText);
        members.push({
          name,
          id,
          url: `https://www.meetup.com/members/${id}/`,
          role: (text.match(/\b(Member|Organizer|Co-organizer|Assistant organizer|Event organizer)\b/) || [null])[0],
          joined: (text.match(/Joined ([A-Z][a-z]{2} \d{1,2}, \d{4})/) || [null, null])[1],
          lastVisit: (text.match(/Last visit (.*?)(?= {2,}|$)/) || [null, null])[1],
        });
        if (members.length >= limit) break;
      }
      return { group: this.slug(), total: this.total(), count: members.length, gated: this.gated(), members };
    }
    throw new Error("members: expected go|list");
  }
}
