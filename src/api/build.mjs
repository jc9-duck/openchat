// One ES module per function, in dist/<name>/index.mjs. OpenTofu zips each one
// (infra/dev/api.tf), so the names here must match the routes there.
import { build } from 'esbuild'
import { rm } from 'node:fs/promises'

await rm('dist', { recursive: true, force: true })
for (const name of ['health', 'me']) {
  await build({
    entryPoints: [`src/${name}.ts`],
    outfile: `dist/${name}/index.mjs`,
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    logLevel: 'warning',
  })
}
