// @requires bbpress
// Built-in plugin: read and post on hbletter.com (HBL) threads.
//
//   browser-session-ctl --tab <id> plugin.hbl thread > thread.json
//
// Also posts: see post, compose and submit.
//
// HBL is bbPress with a custom "hbl-post-card" theme, so this is the bbpress plugin
// with HBL's selectors. Everything else (DOM -> Markdown, page walking, the
// stop-when-no-new-post rule, status/posts/thread) is inherited. The `// @requires`
// line above makes the CLI bundle plugins/bbpress.js into this plugin's generated file.
//
// HBL specifics: the header card prints the author's email; it is deliberately not
// captured. The topic page's ".bbp-pagination" links describe the forum's topic
// list, not the replies (see bbpress.js), which `thread` already ignores.
class Plugin extends globalThis.__bscPluginExports.bbpress {
  help() {
    const h = super.help();
    const methods = {
      ...h.methods,
      post: "post <threadUrl> <paragraph> [<paragraph> …] [--html] [--dry-run] — publish a reply in that thread, from any hbletter.com tab. --html sends each argument as markup, unescaped and unwrapped (the server still filters it). --dry-run shows what would be sent.",
      edit: "edit <editUrl> <paragraph> [<paragraph> …] [--html] [--dry-run] — replace a post's text without opening it, with no edit log. --html as in post.",
      compose: "compose <paragraph> [<paragraph> …] — replace the text in this page's reply or edit form, one paragraph per argument. Does not submit.",
      editor: "editor — what the form holds now: {mode, paragraphs, html, textarea}.",
      editLink: "editLink <postId> — the edit page URL of a post shown here (nav to it, then compose or submit).",
      submit: "submit — press the form's Submit button. Publishes. On an edit form, the keep-a-log box is unchecked first.",
    };
    return { ...h, methods, namespace: "hbl", note: "bbpress plugin with hbletter.com selectors, plus posting" };
  }

  selectors() {
    return {
      author: ".hbl-post-card__author",
      date: ".hbl-post-card__date",
      title: ".hbl-post-card__title",
    };
  }

  // The forum a post belongs to, from the "bbp-parent-forum-<id>" class on its card.
  extra(card) {
    const m = String(card.className).match(/\bbbp-parent-forum-(\d+)\b/);
    return m ? { forumId: m[1] } : {};
  }

  // --- posting (TipTap editor over a hidden textarea) -------------------------

  form() {
    const form = document.querySelector("form#new-post");
    const prose = form && form.querySelector(".ProseMirror[contenteditable='true']");
    const textarea = form && form.querySelector("textarea.bbp-the-content");
    if (!prose || !textarea) throw new Error("no reply or edit form with a ready editor on this page");
    return { form, prose, textarea };
  }

  editor() {
    const { form, prose, textarea } = this.form();
    const log = this.logBox(form);
    return {
      mode: (form.querySelector("#bbp_post_action") || {}).value || null,
      keepLog: log ? log.checked : null,
      url: location.href,
      paragraphs: [...prose.children].map((e) => e.textContent).filter(Boolean),
      html: prose.innerHTML,
      textarea: textarea.value,
    };
  }

  // "Keep a log of this edit" (edit forms only; ticked by default).
  logBox(form) {
    return form.querySelector("input[name='bbp_log_reply_edit'], input[name='bbp_log_topic_edit']");
  }

  unlog(form) {
    const box = this.logBox(form);
    if (box && box.checked) box.click();
  }

  paragraphsHtml(paragraphs) {
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return paragraphs.map((t) => `<p>${esc(t)}</p>`).join("");
  }

  // Sends the thread's own reply form with fetch, so no navigation is needed
  // (a plugin does not survive one) and the current tab is left as it is.
  async post(threadUrl, ...args) {
    const dryRun = args.includes("--dry-run");
    const raw = args.includes("--html");
    const paragraphs = args.filter((a) => a !== "--dry-run" && a !== "--html");
    if (!threadUrl || !paragraphs.length) throw new Error("usage: post <threadUrl> <paragraph> [<paragraph> …] [--html] [--dry-run]");
    const url = new URL(threadUrl, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/forums/topic/")) {
      throw new Error(`not a thread on ${location.origin}: ${url.href}`);
    }
    url.hash = "";
    const load = await fetch(url.href, { credentials: "include" });
    if (!load.ok) throw new Error(`thread page answered ${load.status}`);
    const doc = new DOMParser().parseFromString(await load.text(), "text/html");
    const form = doc.querySelector("form#new-post");
    if (!form || (form.querySelector("#bbp_post_action") || {}).value !== "bbp-new-reply") {
      throw new Error("no reply form (signed out, or the thread is closed)");
    }
    const data = new URLSearchParams(new FormData(form));
    data.set("bbp_reply_content", raw ? paragraphs.join("\n") : this.paragraphsHtml(paragraphs));
    data.set("bbp_reply_submit", "");
    if (dryRun) {
      return { dryRun: true, url: url.href, topicId: data.get("bbp_topic_id"), title: data.get("bbp_reply_title"), content: data.get("bbp_reply_content") };
    }
    const before = new Set(this.parse(doc).map((p) => p.id));
    const res = await fetch(url.href, { method: "POST", body: data, credentials: "include" });
    const after = new DOMParser().parseFromString(await res.text(), "text/html");
    const error = after.querySelector(".bbp-template-notice.error");
    if (!res.ok || error) throw new Error(`not posted: ${error ? this.clean(error.textContent) : `HTTP ${res.status}`}`);
    const id = (res.url.match(/#post-(\d+)/) || [])[1]
      || this.parse(after).map((p) => p.id).find((x) => !before.has(x));
    // A held or spam-filtered reply comes back without error and without a post.
    if (!id) throw new Error(`sent, but no new post seen at ${res.url}; check the thread before retrying`);
    return { posted: true, id, url: res.url };
  }

  // Sends a post's own edit form with fetch, like post. The keep-a-log box is
  // left out of the request, which is what unticking it does.
  async edit(editUrl, ...args) {
    const dryRun = args.includes("--dry-run");
    const raw = args.includes("--html");
    const paragraphs = args.filter((a) => a !== "--dry-run" && a !== "--html");
    if (!editUrl || !paragraphs.length) throw new Error("usage: edit <editUrl> <paragraph> [<paragraph> …] [--html] [--dry-run]");
    const url = new URL(editUrl, location.href);
    if (url.origin !== location.origin || !/^\/forums\/(reply|topic)\/[^/]+\/edit\/?$/.test(url.pathname)) {
      throw new Error(`not an edit page on ${location.origin}: ${url.href}`);
    }
    const load = await fetch(url.href, { credentials: "include" });
    if (!load.ok) throw new Error(`edit page answered ${load.status}`);
    const doc = new DOMParser().parseFromString(await load.text(), "text/html");
    const form = doc.querySelector("form#new-post");
    const action = form && (form.querySelector("#bbp_post_action") || {}).value;
    const kind = (String(action).match(/^bbp-edit-(reply|topic)$/) || [])[1];
    if (!kind) throw new Error("no edit form (signed out, or not yours to edit)");
    const data = new URLSearchParams(new FormData(form));
    data.delete(`bbp_log_${kind}_edit`);
    data.set("bbp_reply_content" in Object.fromEntries(data) ? "bbp_reply_content" : "bbp_topic_content",
      raw ? paragraphs.join("\n") : this.paragraphsHtml(paragraphs));
    data.set(`bbp_${kind}_submit`, "");
    if (dryRun) return { dryRun: true, url: url.href, action, fields: [...data.keys()] };
    const res = await fetch(url.href, { method: "POST", body: data, credentials: "include" });
    const after = new DOMParser().parseFromString(await res.text(), "text/html");
    const error = after.querySelector(".bbp-template-notice.error");
    if (!res.ok || error) throw new Error(`not saved: ${error ? this.clean(error.textContent) : `HTTP ${res.status}`}`);
    // A saved edit redirects away from the edit page.
    if (new URL(res.url).pathname === url.pathname) throw new Error("sent, but still on the edit page; check the post");
    return { edited: true, url: res.url };
  }

  // Goes through the editor's own paste handling, so its state and the textarea
  // update as they do for a person. Setting innerHTML would bypass both.
  async compose(...paragraphs) {
    if (!paragraphs.length) throw new Error("compose needs at least one paragraph");
    const { form, prose } = this.form();
    this.unlog(form);
    prose.focus();
    document.execCommand("selectAll");
    await bsc.sleep(100);
    const data = new DataTransfer();
    data.setData("text/html", this.paragraphsHtml(paragraphs));
    data.setData("text/plain", paragraphs.join("\n\n"));
    prose.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    await bsc.sleep(500);
    return this.editor();
  }

  editLink(postId) {
    const a = [...document.querySelectorAll("a.bbp-reply-edit-link, a.bbp-topic-edit-link")]
      .find((x) => (x.closest(`#post-${postId}, .post-${postId}`)));
    if (!a) throw new Error(`no edit link for post ${postId} on this page`);
    return { url: a.href };
  }

  submit() {
    const { form } = this.form();
    const button = form.querySelector("button[type='submit']");
    if (!button) throw new Error("no submit button");
    this.unlog(form);
    setTimeout(() => button.click(), 100);
    return { submitting: true, from: location.href };
  }
}
