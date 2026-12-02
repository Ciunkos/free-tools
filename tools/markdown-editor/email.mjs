/* email.mjs: the preview as HTML other apps keep. Gmail, Outlook and Slack drop classes and stylesheets, so "Copy for
   email" writes inline styles, in sizes relative to the compose window's own font (em), with no font family or colour
   on the text so it blends with the rest of the message. Task boxes become ☐/☑, math becomes its TeX in monospace,
   diagrams become PNG images. Also the clean semantic HTML for "Copy HTML" and the HTML export. */

const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
const STYLE = {
  H1: 'font-size:1.6em;font-weight:700;line-height:1.25;margin:1em 0 .5em',
  H2: 'font-size:1.35em;font-weight:700;line-height:1.3;margin:1em 0 .5em',
  H3: 'font-size:1.15em;font-weight:700;line-height:1.35;margin:1em 0 .4em',
  H4: 'font-size:1em;font-weight:700;margin:1em 0 .4em', H5: 'font-size:1em;font-weight:700;margin:1em 0 .4em', H6: 'font-size:.9em;font-weight:700;margin:1em 0 .4em',
  P: 'margin:0 0 .9em;line-height:1.5',
  UL: 'margin:0 0 .9em;padding-left:1.6em', OL: 'margin:0 0 .9em;padding-left:1.6em', LI: 'margin:.2em 0;line-height:1.5',
  BLOCKQUOTE: 'margin:0 0 .9em;padding:.1em 0 .1em 1em;border-left:3px solid #d0d0cc;color:#555',
  PRE: `margin:0 0 .9em;padding:12px 14px;background:#f5f5f3;border-radius:8px;font-family:${MONO};font-size:.88em;line-height:1.5;white-space:pre-wrap;word-break:break-word;color:#1f2328`,
  CODE: `font-family:${MONO};font-size:.9em;background:#f2f2ef;padding:.1em .35em;border-radius:4px;color:#1f2328`,
  A: 'color:#1f4fd1;text-decoration:underline',
  TABLE: 'border-collapse:collapse;margin:0 0 .9em', TH: 'border:1px solid #d9d9d4;padding:6px 10px;text-align:left;font-weight:700;background:#f6f6f3', TD: 'border:1px solid #d9d9d4;padding:6px 10px',
  HR: 'border:0;border-top:1px solid #d9d9d4;margin:1.2em 0', IMG: 'max-width:100%;height:auto', DEL: '', S: '', DETAILS: 'margin:0 0 .9em', SUMMARY: 'font-weight:600'
};

/** The preview shows headings as role="heading" elements (one h1 per page); copies get real h1 to h6 back. */
function realHeadings(root) {
  for (const el of root.querySelectorAll('[role="heading"][aria-level]')) {
    const h = document.createElement('h' + el.getAttribute('aria-level'));
    for (const a of el.attributes) if (!['role', 'aria-level', 'data-h'].includes(a.name)) h.setAttribute(a.name, a.value);
    h.append(...el.childNodes);
    el.replaceWith(h);
  }
  return root;
}

/** A copy of the preview without the editor's bookkeeping (data-line, highlight spans), math as MathML, diagrams as SVG. */
function cleaned(doc) {
  const c = realHeadings(doc.cloneNode(true));
  for (const el of c.querySelectorAll('.code-copy, .mermaid-error-hint')) el.remove();
  for (const el of c.querySelectorAll('.math[data-tex]')) {
    const ml = el.querySelector('math');
    if (ml) el.replaceChildren(ml); else el.textContent = el.dataset.tex;
  }
  for (const code of c.querySelectorAll('pre code')) code.textContent = code.textContent;
  for (const el of [c, ...c.querySelectorAll('*')]) {
    for (const a of [...el.attributes]) if (a.name.startsWith('data-')) el.removeAttribute(a.name);
  }
  return c;
}

/** Semantic HTML of the document, for "Copy HTML". */
export function cleanHtml(doc) {
  return cleaned(doc).innerHTML.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

async function svgToPng(svg) {
  const r = svg.getBoundingClientRect(), w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height)), k = 2;
  const s = svg.cloneNode(true);
  s.setAttribute('width', w); s.setAttribute('height', h);
  s.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(s));
  const img = new Image(); img.src = url; await img.decode();
  const cv = Object.assign(document.createElement('canvas'), { width: w * k, height: h * k });
  const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.scale(k, k); x.drawImage(img, 0, 0, w, h);
  return { src: cv.toDataURL('image/png'), w, h };
}

/** The document as inline-styled HTML for Gmail, Outlook, Slack, Google Docs, Notion. */
export async function emailHtml(doc, { mermaidAlt = 'Diagram' } = {}) {
  /* Diagrams are measured in the live preview (the copy is not laid out). */
  const pngs = [];
  for (const svg of doc.querySelectorAll('.mermaid svg')) { try { pngs.push(await svgToPng(svg)); } catch { pngs.push(null); } }
  const c = realHeadings(doc.cloneNode(true));
  [...c.querySelectorAll('.mermaid')].forEach((m, i) => {
    const p = pngs[i];
    if (p) m.replaceWith(Object.assign(document.createElement('img'), { src: p.src, width: p.w, height: p.h, alt: mermaidAlt }));
    else { const pre = document.createElement('pre'); pre.textContent = m.dataset.src || m.textContent; m.replaceWith(pre); }
  });
  for (const el of c.querySelectorAll('.math')) {
    const tex = el.dataset.tex || el.textContent, disp = el.classList.contains('math-display');
    const code = document.createElement(disp ? 'pre' : 'code'); code.textContent = tex;
    el.replaceWith(code);
  }
  for (const box of c.querySelectorAll('input[type="checkbox"]')) box.replaceWith(document.createTextNode(box.checked || box.hasAttribute('checked') ? '☑ ' : '☐ '));
  for (const el of c.querySelectorAll('.footnote-backref, .code-copy')) el.remove();
  for (const code of c.querySelectorAll('pre code')) code.textContent = code.textContent;
  for (const el of c.querySelectorAll('*')) {
    let st = STYLE[el.tagName];
    if (el.tagName === 'CODE' && el.parentElement?.tagName === 'PRE') st = '';
    const align = el.style?.textAlign;
    for (const a of [...el.attributes]) if (!['href', 'src', 'alt', 'width', 'height', 'colspan', 'rowspan', 'title'].includes(a.name)) el.removeAttribute(a.name);
    const css = [st, align ? 'text-align:' + align : ''].filter(Boolean).join(';');
    if (css) el.setAttribute('style', css);
  }
  /* Task items: the ☐/☑ replaces the bullet. */
  for (const li of c.querySelectorAll('li')) if (/^[☐☑] /.test(li.textContent)) li.style.listStyle = 'none';
  return `<div>${c.innerHTML.replace(/\n{2,}/g, '\n')}</div>`;
}

/**
 * Put rich text on the clipboard: text/html plus text/plain in one item. Must be called inside the click or key
 * handler; the HTML may be a promise (Safari needs the ClipboardItem created synchronously, with promised data).
 * Falls back to copying a selected hidden copy of the HTML (execCommand), which every browser supports.
 */
export async function writeRich({ html, text }) {
  const htmlP = Promise.resolve(html);
  try {
    if (typeof ClipboardItem !== 'function' || !navigator.clipboard?.write) throw new Error('no ClipboardItem');
    await navigator.clipboard.write([new ClipboardItem({
      'text/html': htmlP.then((h) => new Blob([h], { type: 'text/html' })),
      'text/plain': new Blob([text], { type: 'text/plain' })
    })]);
    return true;
  } catch {
    const h = await htmlP;
    const box = Object.assign(document.createElement('div'), { contentEditable: 'true' });
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;left:-9999px;top:0;white-space:normal';
    box.innerHTML = h;
    document.body.append(box);
    const sel = getSelection(), range = document.createRange();
    range.selectNodeContents(box); sel.removeAllRanges(); sel.addRange(range);
    let ok = false;
    try { ok = document.execCommand('copy'); } finally { sel.removeAllRanges(); box.remove(); }
    return ok;
  }
}

/** Plain text on the clipboard. */
export async function writeText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t = Object.assign(document.createElement('textarea'), { value: text }); t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t); t.select();
    try { return document.execCommand('copy'); } finally { t.remove(); }
  }
}

export { cleaned };
