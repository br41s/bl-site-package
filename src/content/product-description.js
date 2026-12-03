import { marked } from "marked";
import sanitizeHtml from "sanitize-html";

marked.setOptions({ breaks: true });

// Some distributor descriptions carry a link whose href is literally wrapped in
// quotes — `'https://www.hp.com/learn/ds/'`, sometimes after a stray `/`.
// Browsers and Google read that as a path on this site and the link 404s. Only
// an href that *starts* that way is touched: optional whitespace, an optional
// `/`, one or more quotes (raw, or `%22` / `%27`), the real URL, then any
// trailing quotes and whitespace. A URL with an apostrophe in the middle is
// left alone.
const QUOTED_HREF = /^\s*\/?(?:'|"|%22|%27)+(.*?)(?:'|"|%22|%27)*\s*$/;

// Markdown → sanitized HTML for a product sheet's description. The allowlist is
// deliberately narrower than format-content.js (no images, no classes): this
// text comes from the distributor's feed, not from an agent or the panel.
//
// The repair runs in transformTags, which sanitize-html applies before its
// scheme check, so `'javascript:alert(1)'` is unwrapped and then rejected
// rather than slipping through as a live javascript: href.
export function formatDescription(text) {
  if (!text) return "";
  return sanitizeHtml(marked.parse(text), {
    allowedTags: [
      "p", "br", "h2", "h3", "h4", "ul", "ol", "li", "strong", "em",
      "a", "table", "thead", "tbody", "tr", "td", "th", "blockquote",
    ],
    allowedAttributes: {
      a: ["href", "rel", "target"],
    },
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href;
        if (!href) return { tagName, attribs };
        const match = href.match(QUOTED_HREF);
        if (!match) return { tagName, attribs };
        return { tagName, attribs: { ...attribs, href: match[1] } };
      },
    },
  });
}
