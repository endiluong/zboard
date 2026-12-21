// Markdown and plain text, turned into safe HTML for the reader (TextReader.jsx) and the card preview.
// Loaded only when a text file is shown (text.js, loadMarkdown), so the parser and the highlighter are
// not in the app's first download.
//
// Anyone with a password that can add cards can upload a file, so a file is treated as hostile: the
// HTML that comes out of marked (which passes raw HTML through, as GitHub does) is cleaned by a
// DOMPurify of its own (the notes' one, util.js, keeps its own rules). No scripts, event handlers,
// styles, frames, forms or media; links and pictures only to http(s) (links also mailto: and #), links
// open in a new tab without the opener or a referrer, pictures without a referrer. Classes are kept
// only for the code colours, ids and data-* attributes never (they could pass for ZBoard's own: a
// data-card-id inside a card would confuse the board).
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import ini from 'highlight.js/lib/languages/ini';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { escapeHtml } from './util.js';

// The languages notes and guides use most; others show as plain code. Aliases come with them
// (js, ts, sh, html, yml, toml, …).
for (const [name, lang] of Object.entries({ bash, css, diff, ini, javascript, json, markdown, python, shell, sql, typescript, xml, yaml })) hljs.registerLanguage(name, lang);

const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    code({ text, lang }) {
      const name = (lang || '').trim().split(/\s+/)[0].toLowerCase();
      const known = name && hljs.getLanguage(name);
      let body;
      try {
        body = known ? hljs.highlight(text, { language: name, ignoreIllegals: true }).value : escapeHtml(text);
      } catch {
        body = escapeHtml(text);
      }
      const cls = known ? ` class="hljs language-${name.replace(/[^\w-]/g, '')}"` : ' class="hljs"';
      return `<pre><code${cls}>${body}\n</code></pre>\n`;
    },
  },
});

const purify = DOMPurify(window);
const SAFE_LINK = /^(?:https?:|mailto:|#)/i;
// DOMPurify checks every attribute's value with this, not only addresses: plain values (align="right",
// type="checkbox") must pass, and so do relative addresses; the hook below then keeps a link only to
// SAFE_LINK and a picture only to http(s).
const NO_SCHEME_BUT_WEB = /^(?:(?:https?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;
const SAFE_CLASS = /^(?:hljs(?:-[\w-]+)?|language-[\w-]+)$/;
purify.addHook('uponSanitizeAttribute', (node, data) => {
  if (data.attrName === 'class') {
    data.attrValue = data.attrValue
      .split(/\s+/)
      .filter((c) => SAFE_CLASS.test(c))
      .join(' ');
    if (!data.attrValue) data.keepAttr = false;
  }
});
purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    let href = node.getAttribute('href');
    if (href && !SAFE_LINK.test(href.trim())) {
      node.removeAttribute('href');
      href = null;
    }
    if (href && !href.startsWith('#')) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    } else node.removeAttribute('target');
  } else if (node.tagName === 'IMG') {
    if (!/^https?:/i.test(node.getAttribute('src') || '')) return node.remove();
    node.setAttribute('loading', 'lazy');
    node.setAttribute('decoding', 'async');
    node.setAttribute('referrerpolicy', 'no-referrer');
  } else if (node.tagName === 'INPUT') {
    // Only the ticks of a task list, and never clickable.
    if (node.getAttribute('type') !== 'checkbox') return node.remove();
    node.setAttribute('disabled', '');
  }
});
const CONFIG = {
  USE_PROFILES: { html: true }, // no SVG or MathML
  FORBID_TAGS: ['style', 'form', 'button', 'select', 'option', 'textarea', 'video', 'audio', 'source', 'track', 'picture', 'iframe', 'frame', 'object', 'embed', 'dialog', 'template', 'meta', 'link', 'base'],
  FORBID_ATTR: ['style', 'id', 'name', 'srcset', 'role', 'tabindex', 'autofocus', 'form', 'formaction', 'action', 'ping', 'background', 'poster'],
  ALLOW_DATA_ATTR: false,
  ALLOWED_URI_REGEXP: NO_SCHEME_BUT_WEB,
};

export function renderMarkdown(src) {
  return purify.sanitize(marked.parse(String(src), { async: false }), CONFIG);
}

// Plain text: kept as written (line breaks and runs of spaces), in the reading font, wrapped.
export function renderPlain(src) {
  return `<div class="txt-body">${escapeHtml(String(src))}</div>`;
}
