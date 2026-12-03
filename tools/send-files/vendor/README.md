# Vendored send-files libraries

Built by `node scripts/vendor.mjs send-files` from the pinned npm packages, unmodified apart from bundling and minifying:

- zod 4.6.7 (MIT)
- client-zip 2.5.1 (MIT)
- qrcode-generator 2.0.4 (MIT)
- jsqr 1.4.0 (Apache-2.0)

jsqr.js loads only when the camera reads a code in a browser without BarcodeDetector; zip.js only when files are saved as a .zip.
