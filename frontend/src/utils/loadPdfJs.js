/**
 * pdfjs-dist v5 + Vite requirements:
 *  1. pdfjs-dist must be in optimizeDeps.exclude (see vite.config.js) so Vite
 *     does not pre-bundle it — its internal ESM worker breaks when rewritten.
 *  2. workerSrc must be set via `new URL(..., import.meta.url)` so Vite
 *     resolves and hashes the worker asset at build time.
 *  3. pdfjs-dist must not be imported statically to avoid a TDZ crash
 *     ("Cannot access 'controller' before initialization") on unrelated routes.
 */
let cached = null;

export async function loadPdfJs() {
  if (cached) return cached;
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
  cached = pdfjs;
  return pdfjs;
}
