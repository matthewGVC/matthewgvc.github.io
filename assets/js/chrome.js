/* Injects shared masthead + footer.
   There is no nav: the lockup and the footer are the way back. The workspace's Tools page is Matt's alone, so they
   go to the workspace until the page knows it is him, and only then to All tools (toolsAreYours below).
   Pages still set data-nav; it is unused but harmless.
   Dereferences document.body at execution — load as a classic script at the end of <body>. */
(function () {
  if (document.querySelector(".masthead")) return;
  const root = document.body.dataset.root || "";

  const mast = document.createElement("header");
  mast.className = "masthead";
  mast.innerHTML = `
    <a class="mast-lockup" href="${root}workspace/">
      <span class="monogram" id="mast-monogram"></span><span class="mast-label">Workspace</span>
    </a>`;
  document.body.prepend(mast);

  /* May this person open the Tools page? A tool's own gate has already asked (tool-gate.js); any other page asks
     who-sees.js, the rule the Tools page itself uses. Nobody signed in, or no answer: no. */
  function toolsAreYours() {
    if (document.querySelector('script[src*="tool-gate.js"]')) {
      const gate = window.GVC_TOOL_GATE;   // none in an automated browser
      return new Promise(done => {
        (function look() {
          if (gate && gate.state() === "checking") return requestAnimationFrame(look);
          done(!!gate && gate.state() === "open");
        })();
      });
    }
    try { if (!localStorage.getItem("gvc.props.session")) return Promise.resolve(false); } catch (e) { return Promise.resolve(false); }
    const need = [["GVC_SUPABASE", "supabase-config"], ["GVC_PROPS", "property-library"], ["GVC_SEES", "who-sees"]];
    return need.reduce((before, [name, file]) => before.then(() => window[name] || new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = root + "assets/js/" + file + ".js"; s.onload = ok; s.onerror = no;
      document.head.append(s);
    })), Promise.resolve())
      .then(() => window.GVC_PROPS.signedIn() && window.GVC_PROPS.whoAmI().then(w => window.GVC_SEES.of(w).tools));
  }
  function showTools() {
    document.querySelectorAll(".masthead .mast-lockup, .site-foot .right a").forEach(a => {
      const label = a.querySelector(".mast-label") || a;
      if (label.textContent !== "Workspace") return;   // the page gave the link a way back of its own (the Cheat Sheet)
      label.textContent = "All tools";
      a.href = root + "workspace/tools/";
    });
  }
  // after the page's own scripts have loaded
  const ask = () => toolsAreYours().then(yes => { if (yes) showTools(); }).catch(() => { /* the workspace link stays */ });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ask); else ask();

  // Inline the monogram SVG so motion.js can animate its paths.
  fetch(root + "assets/logos/monogram.svg")
    .then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
    .then(svg => {
      const slot = document.getElementById("mast-monogram");
      if (slot) { slot.innerHTML = svg; document.dispatchEvent(new Event("monogram-ready")); }
    })
    .catch(err => console.warn("monogram failed to load", err)); // masthead works without the mark

  // Builder tools are full-height apps: the panel and the preview scroll
  // independently and the page itself never does, so they opt out of the footer.
  if (document.body.dataset.foot === "none") return;

  const foot = document.createElement("footer");
  foot.className = "site-foot";
  foot.innerHTML = `
    <span class="left">The GVC Team, Douglas Elliman</span>
    <span class="right"><a href="${root}workspace/">Workspace</a></span>`;
  document.body.append(foot);
})();
