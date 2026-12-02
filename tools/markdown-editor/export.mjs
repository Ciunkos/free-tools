/* export.mjs: the document as a standalone HTML file (preview styles inlined, math as MathML, diagrams as SVG), and
   PDF through the browser's own print dialog (print styles show only the preview). Nothing goes to a server. */
import { cleaned } from './email.mjs';

const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let css;
const previewCss = async () => (css ??= await fetch(new URL('./preview.css', import.meta.url)).then((r) => (r.ok ? r.text() : '')).catch(() => ''));

/** A complete HTML document for the preview, titled after the first heading or the file name. */
export async function htmlDocument(doc, { title, lang }) {
  const body = cleaned(doc).innerHTML.trim();
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)}</title>
<style>
${await previewCss()}
body { margin: 0; background: #fff }
.md-doc { margin: 0 auto; padding: 48px 24px 96px }
</style>
</head>
<body>
<article class="md-doc">
${body}
</article>
</body>
</html>
`;
}

/** Print the preview to PDF; the file name the browser suggests comes from the document title. */
export function printPdf(name) {
  const before = document.title;
  document.title = name.replace(/\.[a-z]+$/i, '');
  const back = () => { document.title = before; removeEventListener('afterprint', back); };
  addEventListener('afterprint', back);
  print();
  setTimeout(back, 1000);
}
