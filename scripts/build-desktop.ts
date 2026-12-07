import { cp, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { build as bundle } from 'esbuild';
import { build as buildRenderer } from 'vite';
import { buildLocalAgent } from './build-local-agent.ts';

export async function runDesktopBuild(options: { withSidecar?: boolean } = {}) {
  await bundle({
    entryPoints: ['apps/desktop/src/main/index.ts'],
    outfile: 'apps/desktop/dist/main.mjs',
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: ['electron'],
  });
  await bundle({
    entryPoints: ['apps/desktop/src/preload/index.ts'],
    outfile: 'apps/desktop/dist/preload.cjs',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron'],
  });
  await buildRenderer({ configFile: 'apps/desktop/vite.config.ts' });

  if (options.withSidecar) {
    const built = await buildLocalAgent();
    const target = resolve('.cache/desktop-sidecar');
    await rm(target, { recursive: true, force: true });
    await mkdir(target, { recursive: true });
    await cp(built.output, target, { recursive: true });
  }
}

if (import.meta.main) {
  const withSidecar = process.argv.includes('--with-sidecar');
  await runDesktopBuild({ withSidecar });
  const sidecarReady = existsSync(resolve('.cache/desktop-sidecar/runtime.js'));
  console.log(
    JSON.stringify({
      ok: true,
      desktopDist: resolve('apps/desktop/dist'),
      devSidecarReady: sidecarReady,
    }),
  );
}
