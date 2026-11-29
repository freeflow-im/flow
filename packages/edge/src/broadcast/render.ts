// Markdown → the HTML and plain text of an email FreeFlow sends for someone (docs/specs/people.md §10.2).
//
// One renderer for every message the suite sends on a person's behalf (email_members today, a list's newsletter later),
// so they all look the same. Mail clients drop <style> and <head>, so every rule is an inline style on its element. Raw
// HTML in the Markdown is shown as text, never passed through, and the sanitizer runs after the renderer with an
// allow-list: anything not named here is dropped.
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';

/** Inline styles for the rendered tags. `list-style` is spelled out, because a preview inside an app whose CSS reset
 * strips list markers would otherwise show lists the real email does not have. */
const INLINE: Record<string, string> = {
  h1: 'margin:0 0 12px;font-size:24px;line-height:1.25;font-weight:700;color:#111827',
  h2: 'margin:20px 0 10px;font-size:20px;line-height:1.3;font-weight:700;color:#111827',
  h3: 'margin:18px 0 8px;font-size:16px;line-height:1.35;font-weight:700;color:#111827',
  p: 'margin:0 0 14px;font-size:15px;line-height:1.6;color:#1f2937',
  ul: 'margin:0 0 14px;padding-left:22px;list-style:disc;font-size:15px;line-height:1.6;color:#1f2937',
  ol: 'margin:0 0 14px;padding-left:22px;list-style:decimal;font-size:15px;line-height:1.6;color:#1f2937',
  li: 'margin:0 0 6px',
  a: 'color:#4f46e5;text-decoration:underline',
  code: 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;background:#f3f4f6;padding:1px 4px;border-radius:4px',
  pre: 'margin:0 0 14px;padding:12px;background:#f3f4f6;border-radius:8px;overflow-x:auto;font-size:13px',
  blockquote: 'margin:0 0 14px;padding:2px 0 2px 14px;border-left:3px solid #e5e7eb;color:#4b5563',
  img: 'max-width:100%;height:auto;border-radius:8px;display:block',
  hr: 'border:0;border-top:1px solid #e5e7eb;margin:20px 0',
  table: 'border-collapse:collapse;margin:0 0 14px;font-size:14px',
  th: 'border:1px solid #e5e7eb;padding:6px 10px;text-align:left;background:#f9fafb',
  td: 'border:1px solid #e5e7eb;padding:6px 10px',
};

/** Only an absolute http(s) address can be fetched by a mail client: a relative one has nothing to resolve against. */
const fetchable = (src: string | undefined): boolean => typeof src === 'string' && /^https?:\/\//i.test(src);

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The Markdown as the email's inner HTML: rendered, sanitized and styled, without the page around it. */
export function renderMarkdown(markdown: string): string {
  const renderer = new marked.Renderer();
  renderer.html = ({ text }) => escapeHtml(text);
  const raw = marked.parse(markdown, { async: false, gfm: true, breaks: true, renderer }) as string;
  return sanitizeHtml(raw, {
    allowedTags: [
      'h1', 'h2', 'h3', 'h4', 'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'del', 's', 'code', 'pre', 'blockquote',
      'ul', 'ol', 'li', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
    ],
    allowedAttributes: { a: ['href', 'title', 'style', 'target', 'rel'], img: ['src', 'alt', 'title', 'width', 'height', 'style'], '*': ['style'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['http', 'https'], a: ['http', 'https', 'mailto'] },
    allowProtocolRelative: false,
    // Only the styles set below survive; a style written in the Markdown is dropped, not merged.
    allowedStyles: {},
    transformTags: {
      ...Object.fromEntries(Object.entries(INLINE).map(([tag, style]) => [tag, sanitizeHtml.simpleTransform(tag, { style })])),
      a: sanitizeHtml.simpleTransform('a', { style: INLINE.a!, target: '_blank', rel: 'noopener noreferrer' }),
    },
    nonTextTags: ['script', 'style', 'textarea', 'noscript', 'iframe', 'title'],
    // An image that cannot load is a broken-picture icon in the inbox: better to leave it out.
    exclusiveFilter: (frame: { tag: string; attribs: Record<string, string> }) => frame.tag === 'img' && !fetchable(frame.attribs.src),
  });
}

/** What a message says, and the line under it that says who sent it and why the reader got it. */
export interface EmailContent {
  markdown: string;
  footer: string;
  /** A link after the footer (an unsubscribe link): its words and its https address. */
  footerLink?: { text: string; url: string };
}

/** The email document around a body already rendered (renderMarkdown): the white card, then the footer and its link. */
export function emailPage(bodyHtml: string, footer: string, footerLink?: { text: string; url: string }): string {
  const link = footerLink && /^https?:\/\//i.test(footerLink.url)
    ? ` <a href="${escapeHtml(footerLink.url)}" style="color:#6b7280;text-decoration:underline">${escapeHtml(footerLink.text)}</a>`
    : '';
  return [
    '<!doctype html><html><body style="margin:0;padding:0;background:#f3f4f6">',
    '<div style="max-width:600px;margin:0 auto;padding:24px;background:#ffffff;',
    'font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Helvetica,Arial,sans-serif;color:#1f2937">',
    bodyHtml,
    '<hr style="border:0;border-top:1px solid #e5e7eb;margin:24px 0 12px">',
    `<p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;font-style:italic">${escapeHtml(footer)}${link}</p>`,
    '</div></body></html>',
  ].join('');
}

/** The whole email document: the rendered body on a white card, then the footer. */
export function renderEmailHtml({ markdown, footer, footerLink }: EmailContent): string {
  return emailPage(renderMarkdown(markdown), footer, footerLink);
}

/** The plain-text version: the Markdown as written, then the footer and its link's address. */
export function renderEmailText({ markdown, footer, footerLink }: EmailContent): string {
  return `${markdown}\n\n--\n${footer}${footerLink ? `\n${footerLink.text}: ${footerLink.url}` : ''}\n`;
}
