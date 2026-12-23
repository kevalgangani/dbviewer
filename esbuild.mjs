import * as esbuild from 'esbuild';
import { copyFile, cp, mkdir, rm } from 'node:fs/promises';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  minify: production,
  sourcemap: !production,
  logLevel: 'info',
};

const extension = {
  ...common,
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.js',
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  // vscode is provided by the host; the ssh2 native add-ons are optional and have JS fallbacks. unzipper (inside
  // exceljs) requires the AWS SDK only to open zip files stored in S3, which Data Studio never does.
  external: ['vscode', 'cpu-features', './crypto/build/Release/sshcrypto.node', '@aws-sdk/client-s3'],
  // DuckDB's native engine is downloaded on first use, so the bundle must not look for it in node_modules.
  alias: { '@duckdb/node-bindings': './src/duckdb/nodeBindings.ts' },
};

const webview = {
  ...common,
  entryPoints: ['webview-ui/main.tsx'],
  outfile: 'dist/webview.js',
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  loader: { '.css': 'css' },
  define: { 'process.env.NODE_ENV': production ? '"production"' : '"development"' },
};

// The PDF viewer is a bundle of its own, so that other pages don't load the PDF engine.
const pdfViewer = {
  ...webview,
  entryPoints: ['webview-ui/pdf.tsx'],
  outfile: 'dist/pdf.js',
  loader: { ...webview.loader, '.svg': 'dataurl', '.gif': 'dataurl' },
};

/** Files the PDF engine loads while it runs: its workers, character maps, fonts, image decoders and color profiles. */
async function copyPdfEngine() {
  const from = 'node_modules/pdfjs-dist';
  await mkdir('dist/pdfjs', { recursive: true });
  await Promise.all([
    copyFile(`${from}/LICENSE`, 'dist/pdfjs/LICENSE'),
    ...['pdf.worker.min.mjs', 'pdf.renderer.min.mjs'].map((name) => copyFile(`${from}/build/${name}`, `dist/pdfjs/${name}`)),
    ...['cmaps', 'standard_fonts', 'wasm', 'iccs'].map((name) => cp(`${from}/${name}`, `dist/pdfjs/${name}`, { recursive: true })),
  ]);
}

async function copyAssets() {
  if (production) {
    // Start clean so source maps from development builds are not packaged.
    await rm('dist', { recursive: true, force: true });
  }
  await mkdir('dist', { recursive: true });
  await copyFile('node_modules/sql.js/dist/sql-wasm.wasm', 'dist/sql-wasm.wasm');
  await copyPdfEngine();
}

await copyAssets();
if (watch) {
  const contexts = await Promise.all([esbuild.context(extension), esbuild.context(webview), esbuild.context(pdfViewer)]);
  await Promise.all(contexts.map((ctx) => ctx.watch()));
} else {
  await Promise.all([esbuild.build(extension), esbuild.build(webview), esbuild.build(pdfViewer)]);
}
