/* Offline Markdown + TeX rendering. See vendor/MANIFEST.json for dependency sources. */
(function () {
  'use strict';

  var ownScript = document.currentScript;
  var vendorBase = new URL('vendor/', ownScript ? ownScript.src : document.baseURI).href;
  var renderQueue = Promise.resolve();
  var serial = 0;
  var pendingElements = new WeakMap();

  // Load this file before tex-svg-full-3.2.2.js. Only the local safe component
  // is loaded on startup; TeX cannot load packages or supply HTML/URLs.
  window.MathJax = {
    loader: {paths: {mathjax: vendorBase.replace(/\/$/, '')}, load: ['ui/safe']},
    startup: {typeset: false},
    tex: {
      inlineMath: [['$', '$'], ['\\(', '\\)']],
      displayMath: [['$$', '$$'], ['\\[', '\\]']],
      processEscapes: false,
      processEnvironments: false,
      packages: ['base', 'ams', 'newcommand', 'configmacros', 'unicode',
        'boldsymbol', 'mathtools', 'cancel', 'bbox', 'color', 'cases',
        'braket', 'upgreek', 'textmacros', 'centernot', 'extpfeil', 'enclose'],
      maxBuffer: 100000,
      maxMacros: 10000,
      tags: 'none'
    },
    svg: {fontCache: 'local'},
    options: {
      enableMenu: false,
      skipHtmlTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code'],
      safeOptions: {
        allow: {URLs: 'none', classes: 'none', cssIDs: 'none', styles: 'none'}
      }
    }
  };

  function escapedAt(text, index) {
    var count = 0;
    while (index > 0 && text.charAt(--index) === '\\') count += 1;
    return count % 2 === 1;
  }

  function randomPrefix(text) {
    var prefix;
    do {
      var words = new Uint32Array(4);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(words);
      } else {
        for (var i = 0; i < words.length; i += 1) words[i] = Math.random() * 4294967296;
      }
      prefix = 'OPTMATH' + Array.from(words).map(function (word) { return word.toString(36); }).join('') + 'Q';
    } while (text.indexOf(prefix) !== -1);
    return prefix;
  }

  function matchingDelimiter(text, start, closing, inline) {
    var index = start;
    while ((index = text.indexOf(closing, index)) !== -1) {
      if (inline && /\n[\t ]*\n/.test(text.slice(start, index))) return -1;
      if (!escapedAt(text, index)) {
        // A single-dollar closing delimiter cannot be part of a $$ pair.
        if (closing !== '$' || (text.charAt(index - 1) !== '$' && text.charAt(index + 1) !== '$')) return index;
      }
      index += closing.length;
    }
    return -1;
  }

  function protectMath(markdown) {
    var prefix = randomPrefix(markdown);
    var formulas = [];
    var output = '';
    var index = 0;
    var fence = null;
    while (index < markdown.length) {
      var lineStart = index === 0 || markdown.charAt(index - 1) === '\n';
      if (lineStart) {
        var lineEnd = markdown.indexOf('\n', index);
        if (lineEnd === -1) lineEnd = markdown.length;
        var afterLine = lineEnd < markdown.length ? lineEnd + 1 : lineEnd;
        var line = markdown.slice(index, lineEnd);
        // Include nested blockquotes/list indentation when recognising fences.
        var match = line.match(/^(?:[\t ]*|(?:[\t ]*>[\t ]*)+)(`{3,}|~{3,})(.*)$/);
        if (match && (!fence || (match[1].charAt(0) === fence.character && match[1].length >= fence.length && /^\s*$/.test(match[2])))) {
          fence = fence ? null : {character: match[1].charAt(0), length: match[1].length};
          output += markdown.slice(index, afterLine);
          index = afterLine;
          continue;
        }
        if (fence) {
          output += markdown.slice(index, afterLine);
          index = afterLine;
          continue;
        }
      }
      if (fence) {
        output += markdown.charAt(index++);
        continue;
      }

      // Backtick runs only match a closing run of the same length, as in Markdown.
      if (markdown.charAt(index) === '`' && !escapedAt(markdown, index)) {
        var run = 1;
        while (markdown.charAt(index + run) === '`') run += 1;
        var candidate = index + run;
        var codeEnd = -1;
        while ((candidate = markdown.indexOf('`', candidate)) !== -1) {
          var closingRun = 1;
          while (markdown.charAt(candidate + closingRun) === '`') closingRun += 1;
          if (closingRun === run) { codeEnd = candidate + run; break; }
          candidate += closingRun;
        }
        if (codeEnd !== -1) {
          output += markdown.slice(index, codeEnd);
          index = codeEnd;
          continue;
        }
      }

      var opening = null;
      var closing = null;
      var display = false;
      if (!escapedAt(markdown, index)) {
        if (markdown.slice(index, index + 2) === '$$') { opening = '$$'; closing = '$$'; display = true; }
        else if (markdown.slice(index, index + 2) === '\\[') { opening = '\\['; closing = '\\]'; display = true; }
        else if (markdown.slice(index, index + 2) === '\\(') { opening = '\\('; closing = '\\)'; }
        else if (markdown.charAt(index) === '$') { opening = '$'; closing = '$'; }
      }
      if (opening) {
        var end = matchingDelimiter(markdown, index + opening.length, closing, opening === '$');
        if (end > index + opening.length) {
          var source = markdown.slice(index, end + closing.length);
          var token = prefix + formulas.length + 'END';
          formulas.push({token: token, source: source, display: display});
          output += token;
          index = end + closing.length;
          continue;
        }
      }
      output += markdown.charAt(index++);
    }
    return {markdown: output, formulas: formulas, prefix: prefix};
  }

  function restoreMath(element, protectedText) {
    var formulaMap = new Map(protectedText.formulas.map(function (item) { return [item.token, item]; }));
    var pattern = new RegExp(protectedText.prefix + '\\d+END', 'g');
    var walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    var mathNodes = [];
    nodes.forEach(function (node) {
      var isCode = Boolean(node.parentElement.closest('code, pre'));
      var value = node.nodeValue;
      pattern.lastIndex = 0;
      var match;
      var offset = 0;
      var fragment = document.createDocumentFragment();
      var found = false;
      while ((match = pattern.exec(value))) {
        var formula = formulaMap.get(match[0]);
        if (!formula) continue;
        found = true;
        fragment.appendChild(document.createTextNode(value.slice(offset, match.index)));
        if (isCode) {
          fragment.appendChild(document.createTextNode(formula.source));
        } else {
          var wrapper = document.createElement('span');
          wrapper.className = formula.display ? 'opt-math opt-math-display' : 'opt-math opt-math-inline';
          wrapper.dataset.texSource = formula.source;
          wrapper.textContent = formula.source;
          fragment.appendChild(wrapper);
          mathNodes.push(wrapper);
        }
        offset = pattern.lastIndex;
      }
      if (found) {
        fragment.appendChild(document.createTextNode(value.slice(offset)));
        node.replaceWith(fragment);
      }
    });
    return mathNodes;
  }

  function showMathError(wrapper, message) {
    wrapper.classList.add('opt-math-error');
    wrapper.replaceChildren();
    var source = document.createElement('code');
    source.className = 'opt-math-original';
    source.textContent = wrapper.dataset.texSource;
    var notice = document.createElement('span');
    notice.className = 'opt-math-error-notice';
    notice.textContent = '（公式未能排版，原式已保留）';
    notice.title = String(message || '无法识别的 TeX 语法');
    wrapper.append(source, notice);
  }

  function cleanGeneratedMath(wrapper) {
    wrapper.querySelectorAll('script, foreignObject, iframe, object, embed').forEach(function (node) { node.remove(); });
    wrapper.querySelectorAll('*').forEach(function (node) {
      Array.from(node.attributes).forEach(function (attribute) {
        var name = attribute.name.toLowerCase();
        if (/^on/.test(name) || ((name === 'href' || name === 'xlink:href') && !/^#[A-Za-z0-9_-]+$/.test(attribute.value))) {
          node.removeAttribute(attribute.name);
        }
      });
    });
  }

  async function typeset(mathNodes) {
    if (!mathNodes.length) return {mathCount: 0, mathErrors: 0};
    var mj = window.MathJax;
    if (!mj || !mj.startup || !mj.startup.promise) {
      mathNodes.forEach(function (node) { showMathError(node, '本地公式组件尚未加载'); });
      return {mathCount: mathNodes.length, mathErrors: mathNodes.length};
    }
    try {
      await mj.startup.promise;
      // MathJax 3.2.2 retains user definitions separately from built-in and
      // config macros. Clear those maps between documents, while allowing
      // definitions to be shared by formulas within one document.
      mj.startup.document.inputJax.forEach(function (jax) {
        if (!jax.parseOptions || !jax.parseOptions.handlers) return;
        ['new-Command', 'new-Delimiter', 'new-Environment'].forEach(function (name) {
          var map = jax.parseOptions.handlers.retrieve(name);
          if (map && map.map instanceof Map) map.map.clear();
        });
      });
      // Reset equation counters and labels before rendering a new document.
      mj.texReset();
      await mj.typesetPromise(mathNodes);
    } catch (error) {
      mathNodes.forEach(function (node) {
        if (!node.querySelector('mjx-container')) showMathError(node, error.message);
      });
    }
    var errors = 0;
    mathNodes.forEach(function (node) {
      var error = node.querySelector('[data-mjx-error], mjx-merror, [data-mml-node="merror"]');
      if (error) showMathError(node, error.getAttribute('data-mjx-error') || error.textContent);
      if (node.classList.contains('opt-math-error')) errors += 1;
      else cleanGeneratedMath(node);
    });
    return {mathCount: mathNodes.length, mathErrors: errors};
  }

  async function renderNow(element, markdown, requestId) {
    if (pendingElements.get(element) !== requestId) return {superseded: true};
    if (!window.marked || !window.DOMPurify) {
      element.textContent = markdown;
      return {mathCount: 0, mathErrors: 0, error: '本地 Markdown 组件尚未加载，已保留原文'};
    }
    if (window.MathJax && window.MathJax.typesetClear) window.MathJax.typesetClear([element]);
    var protectedText = protectMath(markdown);
    var html = window.marked.parse(protectedText.markdown, {gfm: true, breaks: false});
    element.innerHTML = window.DOMPurify.sanitize(html, {
      ALLOWED_TAGS: ['p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
        'blockquote', 'ul', 'ol', 'li', 'strong', 'em', 'del', 's', 'code',
        'pre', 'a', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
        'div', 'span', 'sup', 'sub', 'details', 'summary', 'kbd'],
      ALLOWED_ATTR: ['href', 'title', 'class', 'colspan', 'rowspan', 'start', 'align'],
      ALLOW_DATA_ATTR: false
    });
    element.querySelectorAll('a[href]').forEach(function (link) {
      link.rel = 'noopener noreferrer';
      // The source may contain Markdown links, but it cannot cause an automatic
      // network request. External links are only opened following a user click.
      if (/^https?:/i.test(link.getAttribute('href'))) link.target = '_blank';
    });
    var mathNodes = restoreMath(element, protectedText);
    var result = await typeset(mathNodes);
    element.dataset.mathCount = String(result.mathCount);
    element.dataset.mathErrors = String(result.mathErrors);
    return result;
  }

  window.OptRender = Object.freeze({
    render: function (element, markdown) {
      if (!(element instanceof Element)) return Promise.reject(new TypeError('OptRender.render requires a DOM element'));
      markdown = String(markdown == null ? '' : markdown);
      var requestId = ++serial;
      pendingElements.set(element, requestId);
      var task = renderQueue.catch(function () {}).then(function () { return renderNow(element, markdown, requestId); });
      renderQueue = task;
      return task;
    }
  });
}());
