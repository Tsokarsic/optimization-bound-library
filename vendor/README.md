# Offline rendering dependencies

All files in this directory are unmodified upstream distributions. `MANIFEST.json` records their exact versions, public download URLs, licenses, sizes, and SHA-256 hashes. JavaScript dependencies total approximately 2.3 MB. No CDN or external fonts are required at runtime.

Load these scripts in this order (ordinary scripts, or all with `defer`):

1. `vendor/marked-15.0.12.min.js`
2. `vendor/purify-3.3.1.min.js`
3. `render-math.js`
4. `vendor/tex-svg-full-3.2.2.js`
5. The page's application script

`render-math.js` configures MathJax before it starts. MathJax loads the included `vendor/ui/safe.js` locally. It uses SVG paths with a local font cache, so no web fonts are downloaded.

API: `await window.OptRender.render(element, markdown)` returns `{mathCount, mathErrors}`. Repeated calls on one element use the latest queued content. The renderer protects `$…$`, `$$…$$`, `\(…\)`, and `\[…\]` before Markdown parsing; sanitizes generated HTML; restores formulas with text nodes; and then calls MathJax's asynchronous typesetter. Fenced, indented, and inline code retain their original text and are not typeset. Escaped dollar signs remain literal. A malformed or unsupported formula is shown as its original TeX plus a visible notice.

TeX uses an explicit package list including AMS, Unicode, bold symbols, mathtools, cases, and common mathematical layout extensions. Dynamic package loading, raw HTML, and user-supplied formula URLs/styles are disabled. New command/environment/delimiter definitions are cleared between documents. The standalone `../render-test.html` exercises delimiters, code, redraws, malicious inputs, and error fallback.

Licenses: marked is MIT; DOMPurify offers Apache-2.0 or MPL-2.0; MathJax is Apache-2.0. The accompanying license files retain the full upstream notices.
