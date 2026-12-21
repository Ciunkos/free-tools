/* vendor.mjs: builds each tool's third-party libraries into browser ES modules in tools/<tool>/vendor/.
   Pinned npm versions (package-lock), shared code split into chunks so a page loads only what it needs.
   Output is committed; run again after updating a library: node scripts/vendor.mjs [converter|markdown-editor] */
import { build } from 'esbuild';
import { rmSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const licence = (out, p) => {
  const dir = 'node_modules/' + p, v = JSON.parse(readFileSync(dir + '/package.json', 'utf8')).version;
  for (const f of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE.MIT']) if (existsSync(dir + '/' + f)) { copyFileSync(dir + '/' + f, `${out}/LICENSE-${p.replace('@', '').replace('/', '-')}.txt`); break; }
  return v;
};

/* Monaco without its language servers (TypeScript, CSS, HTML, JSON workers, LSP client): the editor's own features from
   editor.main.js plus every basic tokenizer (each registered up front, loaded on first use as its own chunk). */
const MONACO_MAIN = 'node_modules/monaco-editor/esm/vs/editor/editor.main.js';
const monacoLite = {
  name: 'monaco-lite',
  setup(b) {
    b.onResolve({ filter: /^virtual:monaco$/ }, () => ({ path: 'monaco', namespace: 'virtual' }));
    /* Monaco carries its own copy of DOMPurify (esm/vs/base/browser/dompurify/dompurify.js, 3.4.17 in 0.58.0, with open
       advisories). Its sanitizer imports that file's default export, the same shape as the dompurify package, so the import
       goes to the patched version this repo already depends on, and the bundle keeps one DOMPurify instead of two. */
    b.onResolve({ filter: /\/dompurify\/dompurify\.js$/ }, (a) => (/monaco-editor/.test(a.importer) ? b.resolve('dompurify', { resolveDir: process.cwd(), kind: 'import-statement' }) : null));
    b.onLoad({ filter: /.*/, namespace: 'virtual' }, () => ({
      contents: readFileSync(MONACO_MAIN, 'utf8').split('\n').filter((l) => !/monaco-lsp-client|languages\/features\/|^export \{ __src_languages_features|^export \{ index as lsp/.test(l)).join('\n'),
      resolveDir: dirname(MONACO_MAIN), loader: 'js'
    }));
    /* KaTeX ships each font as woff2, woff and ttf; every browser that runs Monaco reads woff2, so only those are copied. */
    b.onLoad({ filter: /katex\.min\.css$/ }, (a) => ({ contents: readFileSync(a.path, 'utf8').replace(/,url\([^)]*\.(?:woff|ttf)\) format\("(?:woff|truetype)"\)/g, ''), loader: 'css' }));
  }
};

const TARGETS = {
  converter: {
    out: 'tools/converter/vendor',
    entries: { media: 'scripts/vendor-entries/media.mjs', mp3: 'scripts/vendor-entries/mp3.mjs', gif: 'scripts/vendor-entries/gif.mjs', heic: 'scripts/vendor-entries/heic.mjs' },
    pkgs: [['mediabunny', 'MPL-2.0'], ['@mediabunny/mp3-encoder', 'MPL-2.0'], ['gifenc', 'MIT'], ['gifuct-js', 'MIT'], ['libheif-js', 'LGPL-3.0']],
    title: 'Vendored converter libraries',
    note: 'libheif-js (LGPL-3.0) is a separate file (heic.mjs, loaded only for HEIC images) so it can be replaced; its source is at https://github.com/catdad-experiments/libheif-js.'
  },
  'markdown-editor': {
    out: 'tools/markdown-editor/vendor',
    entries: {
      monaco: 'scripts/vendor-entries/monaco.mjs', 'editor.worker': 'node_modules/monaco-editor/esm/vs/editor/editor.worker.js',
      md: 'scripts/vendor-entries/md.mjs', katex: 'scripts/vendor-entries/katex.mjs', mermaid: 'scripts/vendor-entries/mermaid.mjs'
    },
    plugins: [monacoLite],
    loader: { '.ttf': 'file', '.woff': 'file', '.woff2': 'file' },
    pkgs: [['monaco-editor', 'MIT'], ['markdown-it', 'MIT'], ['markdown-it-footnote', 'MIT'], ['dompurify', 'MPL-2.0 OR Apache-2.0'], ['katex', 'MIT'], ['mermaid', 'MIT']],
    title: 'Vendored markdown editor libraries',
    note: 'Monaco is built without its TypeScript, CSS, HTML and JSON language servers; editor.worker.js is its one web worker. katex.js and mermaid.js load only when a document has math or a diagram.'
  },
  'send-files': {
    out: 'tools/send-files/vendor',
    entries: { zod: 'scripts/vendor-entries/zod.mjs', zip: 'scripts/vendor-entries/zip.mjs', qr: 'scripts/vendor-entries/qr.mjs', jsqr: 'scripts/vendor-entries/jsqr.mjs' },
    pkgs: [['zod', 'MIT'], ['client-zip', 'MIT'], ['qrcode-generator', 'MIT'], ['jsqr', 'Apache-2.0']],
    title: 'Vendored send-files libraries',
    note: 'jsqr.js loads only when the camera reads a code in a browser without BarcodeDetector; zip.js only when files are saved as a .zip.'
  }
};

const only = process.argv[2];
if (only && !TARGETS[only]) { console.error('unknown target ' + only + ', one of: ' + Object.keys(TARGETS).join(', ')); process.exit(1); }
for (const [name, t] of Object.entries(TARGETS)) {
  if (only && name !== only) continue;
  rmSync(t.out, { recursive: true, force: true });
  mkdirSync(t.out, { recursive: true });
  await build({
    entryPoints: t.entries, outdir: t.out, bundle: true, splitting: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none',
    chunkNames: 'chunk-[hash]', assetNames: '[name]-[hash]', external: ['worker_threads', 'fs', 'path', 'crypto'], logLevel: 'warning',
    plugins: t.plugins || [], loader: t.loader || {}
  });
  const lines = t.pkgs.map(([p, l]) => `- ${p} ${licence(t.out, p)} (${l})`);
  writeFileSync(`${t.out}/README.md`, `# ${t.title}\n\nBuilt by \`node scripts/vendor.mjs ${name}\` from the pinned npm packages, unmodified apart from bundling and minifying:\n\n${lines.join('\n')}\n\n${t.note}\n`);
  console.log(`vendor ${name}:`, lines.join(', '));
}
