import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
const common = { bundle: true, minify: true, legalComments: 'eof', logLevel: 'info' }
await build({
  ...common,
  entryPoints: ['src/main.ts', 'src/preload.ts', 'src/mcp.ts'],
  define: { MORITILES_VERSION: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) },
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  format: 'cjs',
  platform: 'node',
  loader: { '.md': 'text' },
  target: 'node22',
  external: ['electron'],
})
await build({
  ...common,
  entryPoints: ['src/ui.tsx'],
  outfile: 'dist/ui.js',
  platform: 'browser',
  target: 'chrome130',
  external: ['./forest.png'],
  define: { 'process.env.NODE_ENV': '"production"' },
})
for (const file of ['index.html', 'icon.png', 'forest.png']) copyFileSync('resources/' + file, 'dist/' + file)
