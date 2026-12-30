# Vendored QR renderer

`qrcode-generator-2.0.4.mjs` is the unmodified ES module from qrcode-generator 2.0.4 by Kazuhiko Arase, licensed under MIT. The copyright and licence reference are retained in the source header; the permission notice is included in `qrcode-generator-LICENSE.txt`.

Upstream: https://github.com/kazuhikoarase/qrcode-generator

npm tarball integrity: `sha512-mZSiP6RnbHl4xL2Ap5HfkjLnmxfKcPWpWe/c+5XxCuetEenqmNFf1FH/ftXPCtFG5/TDobjsjz6sSNL0Sr8Z9g==`

The renderer runs locally in the browser. It makes no network request to a third-party QR service. The communication URL contains only an opaque record reference; access is checked by the existing authenticated API and database record policies.

# PDF list renderer

`pdfmake-0.2.20.min.js` and `pdfmake-0.2.20-fonts.js` are the original browser bundle and Roboto virtual font system from the pdfmake 0.2.20 npm tarball. The pdfmake MIT licence and Roboto Apache licence accompany them.

Tarball integrity: `sha512-bGbxbGFP5p8PWNT3Phsu1ZcRLnRfF6jmnuKTkgmt6i5PZzSdX6JaB+NeTz9q+aocfW8SE9GUjL3o/5GroBqGcQ==`

The workspace loads these same-origin assets on demand and renders the filtered list locally.

# Supabase discussion client

`supabase-discussion.mjs` bundles @supabase/supabase-js 2.118.0 and its locked dependencies from the Edge Function package lock for browser use. The MIT copyright notices are retained in the bundle. It connects only to the application's configured Supabase project for private, authorised change signals. Message text is fetched through the authenticated workspace API.

# PDF page renderer

`pdfjs-4.10.38/` holds the unmodified minified build, worker and standard fonts from the pdfjs-dist 4.10.38 npm package by Mozilla, licensed under Apache-2.0. The Foxit and Liberation font licences accompany the fonts.

Tarball integrity: `sha512-/Y3fcFrXEAsMjJXeL9J8+ZG9U01LbuWaYypvDW2ycW1jL269L3js3DVBjDJ0Up9Np1uqDXsDrRihHANhZOlwdQ==`

It is loaded only when a Manager or Partner uploads a PDF to the shared library, to draw its pages in their own browser. Evaluation of code from PDF fonts and XFA forms are switched off, and it makes no request to another site. The character maps for Chinese, Japanese and Korean fonts are not included.
