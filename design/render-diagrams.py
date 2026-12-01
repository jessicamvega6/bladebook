#!/usr/bin/env python3
"""
Extract every ```mermaid block from docs/architecture.md and emit a small page plus one
file per diagram, where they render as diagrams instead of syntax.

    python3 design/render-diagrams.py

Writes design/architecture-diagrams/:
    index.html            the page: navigation, zoom, the colour theme once, and the list
    diagrams/<slug>.mmd   one file per diagram, its source lifted verbatim from the doc

The page fetches each .mmd file and renders it with Mermaid (pinned, from cdnjs). The
"Source" view shows the same file's text, so nothing is stored twice. Slugs come from the
section heading plus a number within that section, so adding a diagram elsewhere doesn't
rename the others, and a republish only has to send the files that changed.

Re-run it whenever architecture.md changes; the diagram source is never edited by hand.
Files for diagrams that no longer exist are deleted. To view it locally, serve the folder
(python3 -m http.server -d design/architecture-diagrams): browsers block fetch() on file://.
"""
import io
import os
import re
import html
import json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "docs", "architecture.md")
OUT_DIR = os.path.join(ROOT, "design", "architecture-diagrams")
DIAG_DIR = os.path.join(OUT_DIR, "diagrams")
MERMAID_JS = "https://cdnjs.cloudflare.com/ajax/libs/mermaid/11.9.0/mermaid.min.js"
# Subresource Integrity: the browser refuses the file if cdnjs ever serves different bytes. Change it with the
# version (cdnjs lists it: https://api.cdnjs.com/libraries/mermaid/<version>?fields=sri).
MERMAID_SRI = "sha512-OAr6bl1pt/FD0oVcuPzJ9VIMso+HQhHoodVI7mnDst19p8rNkNiraPLsDCYVhit3Mjd6B7AUHFsoDhq3dDeI7g=="

KIND = {
    "flowchart": "Flowchart",
    "erDiagram": "Entity relationships",
    "sequenceDiagram": "Sequence",
}


# Mermaid's built-in themes were all either too low-contrast ('forest', 'neutral')
# or too dark to sit on a light plate. This is 'base' plus an explicit palette drawn
# from design/theme-forest.md: pale fills, Graphite text, Hunter Green borders — so
# every label clears a comfortable contrast margin against what sits behind it.
# fontSize is the real size lever: mermaid lays out from text metrics, so raising it
# enlarges the whole diagram proportionally instead of stretching it.
_TV = {
    "fontFamily": "IBM Plex Sans, system-ui, sans-serif",
    "fontSize": "18px",
    # flowchart / generic
    "primaryColor": "#D6F7DD",       # --edit-wash
    "primaryTextColor": "#20241F",   # near-Graphite, max contrast on the pale fill
    "primaryBorderColor": "#2F633E",  # Hunter Green
    "secondaryColor": "#E4EDE8",
    "secondaryTextColor": "#20241F",
    "secondaryBorderColor": "#4A5651",
    "tertiaryColor": "#FFFAFB",      # Snow
    "tertiaryTextColor": "#20241F",
    "tertiaryBorderColor": "#4A5651",
    "lineColor": "#3D4643",
    "textColor": "#20241F",
    "mainBkg": "#D6F7DD",
    "nodeBorder": "#2F633E",
    "clusterBkg": "#F1F6F3",
    "clusterBorder": "#7E8A86",
    "titleColor": "#20241F",
    "edgeLabelBackground": "#FFFAFB",
    # sequence
    "actorBkg": "#D6F7DD",
    "actorBorder": "#2F633E",
    "actorTextColor": "#20241F",
    "actorLineColor": "#6E7A76",
    "signalColor": "#20241F",
    "signalTextColor": "#20241F",
    "labelBoxBkgColor": "#E4EDE8",
    "labelBoxBorderColor": "#2F633E",
    "labelTextColor": "#20241F",
    "loopTextColor": "#20241F",
    "noteBkgColor": "#FBF1D6",
    "noteBorderColor": "#B08900",
    "noteTextColor": "#20241F",
    "activationBkgColor": "#B6ECC3",
    "activationBorderColor": "#2F633E",
    "sequenceNumberColor": "#FFFAFB",
    # entity relationship
    "attributeBackgroundColorOdd": "#FFFAFB",
    "attributeBackgroundColorEven": "#EFF5F1",
}
# Given to mermaid.initialize once in index.html, instead of a directive per diagram.
THEME_JSON = json.dumps(_TV)


def collect(md):
    """Return [(heading, blurb, kind, source)] for each mermaid block, in document order."""
    lines = md.split("\n")
    out = []
    i = 0
    while i < len(lines):
        if lines[i].strip() == "```mermaid":
            start = i + 1
            j = start
            while j < len(lines) and lines[j].strip() != "```":
                j += 1
            source = "\n".join(lines[start:j]).rstrip()

            # nearest preceding markdown heading
            heading = "Untitled"
            for k in range(i, -1, -1):
                if lines[k].startswith("#"):
                    heading = lines[k].lstrip("#").strip()
                    break

            # first prose paragraph after the block, as a caption
            blurb = ""
            k = j + 1
            while k < len(lines) and not lines[k].strip():
                k += 1
            if k < len(lines):
                cand = lines[k].strip()
                if cand and not cand.startswith(("#", "|", "```", "-", ">", "*")):
                    buf = []
                    while k < len(lines) and lines[k].strip():
                        buf.append(lines[k].strip())
                        k += 1
                    blurb = " ".join(buf)

            first = source.split("\n", 1)[0].strip()
            kind = next((v for k2, v in KIND.items() if first.startswith(k2)), "Diagram")
            out.append((heading, blurb, kind, source))
            i = j
        i += 1
    return out


def strip_md(s, limit=260):
    """Very small markdown-to-text pass — these captions are one paragraph each."""
    s = re.sub(r"\*\*(.+?)\*\*", r"\1", s)
    s = re.sub(r"\*(.+?)\*", r"\1", s)
    s = re.sub(r"`(.+?)`", r"\1", s)
    s = re.sub(r"\[(.+?)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > limit:
        cut = s[:limit].rsplit(" ", 1)[0]
        s = cut + "…"
    return s


def slugify(heading):
    s = re.sub(r"[^a-z0-9]+", "-", heading.lower()).strip("-")
    return s[:48].rstrip("-") or "diagram"


def build(items):
    """Return (index_html, {filename: source})."""
    seen, files, manifest = {}, {}, []
    for heading, blurb, kind, source in items:
        base = slugify(heading)
        seen[base] = seen.get(base, 0) + 1
        name = base if seen[base] == 1 else "%s-%d" % (base, seen[base])
        files[name + ".mmd"] = source + "\n"
        manifest.append({"f": name + ".mmd", "h": heading, "k": kind, "c": strip_md(blurb) if blurb else ""})
    data = json.dumps(manifest, ensure_ascii=False, indent=0).replace("</", "<\\/")
    page = (PAGE.replace("<!--DATA-->", data)
                .replace("<!--THEME-->", THEME_JSON)
                .replace("<!--MERMAID-->", MERMAID_JS)
                .replace("<!--MERMAID_SRI-->", MERMAID_SRI)
                .replace("<!--COUNT-->", str(len(items))))
    return page, files


PAGE = """<title>BladeBook Architecture Diagrams</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Serif:wght@600;700&display=swap">

<style>
:root{
  --ground:#EDF3F0; --ground-2:#E7EEEA; --panel:#FFFAFB; --sunk:#DBE3DE;
  --line:#748181; --line-soft:#869292;
  --ink:#2B2C28; --ink-2:#494F4A; --ink-3:#5B635D; --ink-4:#66706C;
  --edit:#2F633E; --edit-ink:#19552D; --edit-line:#257E41;
  --other-line:#339953; --other-ink:#345F40;
  --shadow:0 1px 2px rgba(43,44,40,.06), 0 10px 30px -14px rgba(43,44,40,.22);
}
:root:not([data-theme="light"]){
  @media (prefers-color-scheme: dark){
    --ground:#171B19; --ground-2:#1E2321; --panel:#232927; --sunk:#161A18;
    --line:#5D6867; --line-soft:#4C5654;
    --ink:#E8EEEA; --ink-2:#B9C3BD; --ink-3:#9AA6A0; --ink-4:#828E88;
    --edit:#8AE5A1; --edit-ink:#A8EFBB; --edit-line:#3E9159;
    --other-line:#4AA167; --other-ink:#9EE3B2;
    --shadow:0 1px 2px rgba(0,0,0,.4), 0 10px 30px -14px rgba(0,0,0,.7);
  }
}
:root[data-theme="dark"]{
  --ground:#171B19; --ground-2:#1E2321; --panel:#232927; --sunk:#161A18;
  --line:#5D6867; --line-soft:#4C5654;
  --ink:#E8EEEA; --ink-2:#B9C3BD; --ink-3:#9AA6A0; --ink-4:#828E88;
  --edit:#8AE5A1; --edit-ink:#A8EFBB; --edit-line:#3E9159;
  --other-line:#4AA167; --other-ink:#9EE3B2;
  --shadow:0 1px 2px rgba(0,0,0,.4), 0 10px 30px -14px rgba(0,0,0,.7);
}

*{box-sizing:border-box}
body{
  margin:0; background:var(--ground); color:var(--ink);
  font-family:"IBM Plex Sans",ui-sans-serif,system-ui,sans-serif;
  font-size:16px; line-height:1.6; -webkit-font-smoothing:antialiased;
}
.wrap{max-width:1180px; margin:0 auto; padding:56px 28px 110px}

.eyebrow{
  font-family:"IBM Plex Mono",ui-monospace,monospace;
  font-size:.72rem; font-weight:500; letter-spacing:.14em; text-transform:uppercase;
  color:var(--ink-3); margin:0 0 16px;
}
h1{
  font-family:"IBM Plex Serif",Georgia,serif; font-weight:700;
  font-size:clamp(2.1rem,4.4vw,3rem); line-height:1.08; letter-spacing:-.02em;
  margin:0 0 14px; text-wrap:balance;
}
.lede{font-size:1.08rem; color:var(--ink-2); max-width:66ch; margin:0 0 34px}
.lede strong{color:var(--ink); font-weight:600}
.lede code{
  font-family:"IBM Plex Mono",ui-monospace,monospace; font-size:.86em;
  background:var(--sunk); padding:1px 5px; border-radius:4px; color:var(--ink-2);
}

nav{
  display:flex; flex-wrap:wrap; gap:8px; margin:0 0 52px;
  padding:0 0 30px; border-bottom:1px solid var(--line-soft);
}
nav a{
  display:inline-flex; align-items:baseline; gap:8px;
  font-size:.82rem; color:var(--ink-2); text-decoration:none;
  background:var(--panel); border:1px solid var(--line-soft);
  border-radius:999px; padding:6px 15px 6px 11px;
}
nav a:hover{border-color:var(--edit); color:var(--edit-ink)}
nav a:focus-visible{outline:2px solid var(--edit-line); outline-offset:2px}
nav .i{
  font-family:"IBM Plex Mono",ui-monospace,monospace;
  font-size:.68rem; color:var(--ink-4); font-weight:600;
}

figure{margin:0 0 66px; scroll-margin-top:24px}
figcaption{
  display:flex; align-items:baseline; gap:12px; flex-wrap:wrap; margin:0 0 8px;
}
figcaption .num{
  font-family:"IBM Plex Mono",ui-monospace,monospace;
  font-size:.75rem; font-weight:600; color:var(--edit-ink);
}
figcaption .ttl{font-size:1.22rem; font-weight:600; letter-spacing:-.01em}
figcaption .kind{
  font-family:"IBM Plex Mono",ui-monospace,monospace;
  font-size:.62rem; font-weight:600; letter-spacing:.11em; text-transform:uppercase;
  color:var(--ink-3); border:1px solid var(--line-soft);
  border-radius:4px; padding:2px 7px;
}
.cap{
  font-size:.9rem; color:var(--ink-3); max-width:74ch; margin:0 0 16px;
}

/* Diagrams sit on a fixed light plate in both themes — mermaid draws its own
   palette and reads as a printed plate rather than inheriting the page ground. */
.plate{
  background:#FFFAFB; border:1px solid var(--line-soft); border-radius:12px;
  box-shadow:var(--shadow); padding:26px 22px;
  overflow-x:auto;
}
.plate .dia{margin:0; min-width:min-content; font-family:"IBM Plex Sans",sans-serif}
.plate .err{font-family:"IBM Plex Mono",ui-monospace,monospace; font-size:.8rem; color:#8A2A1B}
/* Mermaid writes an inline max-width onto the SVG that pins it at its natural
   size — often far smaller than the plate. Override it and drive width from the
   zoom control instead; the viewBox keeps every diagram proportional. */
.plate svg{
  max-width:none !important;
  width:calc(100% * var(--dscale,1)) !important;
  height:auto !important;
  display:block; margin:0 auto;
}

.zoom{
  display:flex; align-items:center; gap:6px; margin:0 0 26px;
  font-family:"IBM Plex Mono",ui-monospace,monospace; font-size:.72rem;
}
.zoom .lbl{
  letter-spacing:.11em; text-transform:uppercase; color:var(--ink-3);
  margin-right:4px;
}
.zoom button{
  font:inherit; cursor:pointer; color:var(--ink-2);
  background:var(--panel); border:1px solid var(--line-soft);
  border-radius:6px; padding:5px 13px;
}
.zoom button:hover{border-color:var(--edit); color:var(--edit-ink)}
.zoom button:focus-visible{outline:2px solid var(--edit-line); outline-offset:2px}
.zoom button[aria-pressed="true"]{
  background:var(--edit); border-color:var(--edit); color:#FFFAFB; font-weight:600;
}
.zoom .hint{color:var(--ink-4); margin-left:8px; text-transform:none; letter-spacing:0}

details{margin:12px 0 0}
summary{
  font-family:"IBM Plex Mono",ui-monospace,monospace;
  font-size:.72rem; letter-spacing:.09em; text-transform:uppercase;
  color:var(--ink-4); cursor:pointer; padding:5px 0; width:max-content;
}
summary:hover{color:var(--edit-ink)}
summary:focus-visible{outline:2px solid var(--edit-line); outline-offset:3px}
pre.src{
  margin:8px 0 0; padding:15px 17px; overflow-x:auto;
  background:var(--sunk); border:1px solid var(--line-soft); border-radius:8px;
  font-family:"IBM Plex Mono",ui-monospace,monospace;
  font-size:.74rem; line-height:1.65; color:var(--ink-2);
}

.foot{
  margin-top:20px; padding-top:20px; border-top:1px solid var(--line-soft);
  font-family:"IBM Plex Mono",ui-monospace,monospace;
  font-size:.72rem; color:var(--ink-4);
  display:flex; gap:20px; flex-wrap:wrap;
}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style>

<div class="wrap">
  <p class="eyebrow">BladeBook · generated from docs/architecture.md</p>
  <h1>Architecture Diagrams</h1>
  <p class="lede">All <!--COUNT--> mermaid diagrams from <code>architecture.md</code>, rendered.
  <strong>Nothing here is hand-drawn</strong> — each one is lifted verbatim from the document,
  so re-running <code>design/render-diagrams.py</code> after an edit regenerates this page
  rather than letting it drift. Every diagram keeps its source one click away.</p>
  <noscript><p class="lede">This page needs JavaScript to load and draw the diagrams.</p></noscript>

  <nav id="nav"></nav>

  <div class="zoom" role="group" aria-label="Diagram size">
    <span class="lbl">Size</span>
    <button type="button" data-s="1" aria-pressed="false">Fit</button>
    <button type="button" data-s="1.5" aria-pressed="true">150%</button>
    <button type="button" data-s="2" aria-pressed="false">200%</button>
    <button type="button" data-s="3" aria-pressed="false">300%</button>
    <span class="hint">above Fit, plates scroll sideways</span>
  </div>

<div id="figs"></div>

  <p class="foot">
    <span>regenerate: python3 design/render-diagrams.py</span>
    <span>source of truth: docs/architecture.md</span>
  </p>
</div>

<script src="<!--MERMAID-->" integrity="<!--MERMAID_SRI-->" crossorigin="anonymous" referrerpolicy="no-referrer"></script>
<script>
(function () {
  var ITEMS = <!--DATA-->;
  var TV = <!--THEME-->;
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };

  var nav = document.getElementById('nav'), figs = document.getElementById('figs');
  nav.innerHTML = ITEMS.map(function (it, i) {
    return '<a href="#d' + (i + 1) + '"><span class="i">' + pad(i + 1) + '</span>' + esc(it.h) + '</a>';
  }).join('');
  figs.innerHTML = ITEMS.map(function (it, i) {
    return '<figure id="d' + (i + 1) + '"><figcaption><span class="num">' + pad(i + 1) +
      '</span><span class="ttl">' + esc(it.h) + '</span><span class="kind">' + esc(it.k) +
      '</span></figcaption>' + (it.c ? '<p class="cap">' + esc(it.c) + '</p>' : '') +
      '<div class="plate"><div class="dia">Loading…</div></div>' +
      '<details><summary>Source</summary><pre class="src"><code></code></pre></details></figure>';
  }).join('');

  var nat = { useMaxWidth: false };
  if (window.mermaid) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base',
      themeVariables: TV, flowchart: nat, sequence: nat, er: nat, state: nat });
  }
  var figEls = figs.querySelectorAll('figure');
  // One at a time, in order: mermaid's renderer isn't safe to run in parallel.
  ITEMS.reduce(function (chain, it, i) {
    return chain.then(function () {
      var fig = figEls[i], dia = fig.querySelector('.dia');
      return fetch('diagrams/' + encodeURIComponent(it.f))
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(function (src) {
          fig.querySelector('code').textContent = src;
          if (!window.mermaid) throw new Error('Mermaid did not load');
          return mermaid.render('m' + (i + 1), src).then(function (out) { dia.innerHTML = out.svg; });
        })
        .catch(function (e) {
          dia.innerHTML = '<p class="err">Could not draw ' + esc(it.f) + ': ' + esc(e.message || e) + '</p>';
        });
    });
  }, Promise.resolve());

  var root = document.documentElement;
  var btns = Array.prototype.slice.call(document.querySelectorAll('.zoom button'));

  function apply(scale, pressed) {
    root.style.setProperty('--dscale', scale);
    btns.forEach(function (b) {
      b.setAttribute('aria-pressed', String(b === pressed));
    });
    try { localStorage.setItem('bb-dscale', scale); } catch (e) {}
  }

  btns.forEach(function (b) {
    b.addEventListener('click', function () { apply(b.dataset.s, b); });
  });

  var saved = null;
  try { saved = localStorage.getItem('bb-dscale'); } catch (e) {}
  var start = btns.filter(function (b) { return b.dataset.s === saved; })[0]
           || btns.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; })[0]
           || btns[0];
  apply(start.dataset.s, start);
})();
</script>
"""

if __name__ == "__main__":
    md = io.open(SRC, encoding="utf-8").read()
    items = collect(md)
    page, files = build(items)
    os.makedirs(DIAG_DIR, exist_ok=True)
    io.open(os.path.join(OUT_DIR, "index.html"), "w", encoding="utf-8").write(page)
    changed, removed = [], []
    for name, src in files.items():
        path = os.path.join(DIAG_DIR, name)
        old = io.open(path, encoding="utf-8").read() if os.path.exists(path) else None
        if old != src:
            io.open(path, "w", encoding="utf-8").write(src)
            changed.append(name)
    for name in sorted(os.listdir(DIAG_DIR)):
        if name.endswith(".mmd") and name not in files:
            os.remove(os.path.join(DIAG_DIR, name))
            removed.append(name)
    print("Wrote %s — %d diagrams" % (os.path.relpath(OUT_DIR, ROOT), len(items)))
    for n, (h, _, k, _) in enumerate(items, 1):
        print("  %02d  %-20s %s" % (n, k, h))
    print("\nChanged or new: %s" % (", ".join(changed) or "none"))
    print("Removed:        %s" % (", ".join(removed) or "none"))
    print("Republish index.html plus the changed files; map removed ones to null.")
