# Vendored markdown editor libraries

Built by `node scripts/vendor.mjs markdown-editor` from the pinned npm packages, unmodified apart from bundling and minifying:

- monaco-editor 0.58.0 (MIT)
- markdown-it 15.0.3 (MIT)
- markdown-it-footnote 4.0.0 (MIT)
- dompurify 3.5.1 (MPL-2.0 OR Apache-2.0)
- katex 0.19.1 (MIT)
- mermaid 12.4.1 (MIT)

Monaco is built without its TypeScript, CSS, HTML and JSON language servers; editor.worker.js is its one web worker. katex.js and mermaid.js load only when a document has math or a diagram.
