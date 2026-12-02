/* Markdown to HTML for the markdown editor's preview: markdown-it (CommonMark + tables, strikethrough, linkify),
   footnotes, and DOMPurify to sanitise the result (raw HTML is allowed in documents). */
export { default as MarkdownIt } from 'markdown-it';
export { default as footnote } from 'markdown-it-footnote';
export { default as DOMPurify } from 'dompurify';
