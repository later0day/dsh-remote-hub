import { defineConfig } from 'tsdown'

export default defineConfig({
  name: 'dsh-remote-hub',
  entry: { index: 'src/index.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: true,
  deps: { neverBundle: [/^@deepseek-ai\//, /^dsh-mcp-workspace(\/|$)/, /^ws(\/|$)/, /^zod(\/|$)/] },
})
