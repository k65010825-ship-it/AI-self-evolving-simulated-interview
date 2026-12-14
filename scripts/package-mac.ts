import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { runDesktopBuild } from './build-desktop.ts';
import { buildLocalAgent } from './build-local-agent.ts';
import desktop from '../apps/desktop/package.json' with { type: 'json' };

const output = resolve('.cache/delivery-mac');
const imageRoot = join(output, 'image');
const app = join(imageRoot, 'ABYSS.app');
const contents = join(app, 'Contents');
const resources = join(contents, 'Resources');
const electron = resolve('node_modules/electron/dist');

async function buildIcon() {
  const source = join(output, 'abyss.png');
  const icons = join(output, 'ABYSS.iconset');
  await mkdir(icons);
  execFileSync('osascript', ['-l', 'JavaScript', '-e', `
    ObjC.import('AppKit');
    function run(args) {
      const image = $.NSImage.alloc.initWithContentsOfFile(args[0]);
      const rep = $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation);
      rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).writeToFileAtomically(args[1], true);
    }
  `, resolve('apps/desktop/abyss.svg'), source]);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`;
      execFileSync('sips', ['-Z', String(size * scale), source, '--out', join(icons, name)]);
    }
  }
  execFileSync('iconutil', ['-c', 'icns', icons, '-o', join(resources, 'ABYSS.icns')]);
}

async function verifyApp() {
  const profile = await mkdtemp(join(await realpath(tmpdir()), 'abyss-smoke-'));
  const result = join(profile, 'smoke.json');
  try {
    execFileSync(join(contents, 'MacOS/Electron'), [], {
      cwd: profile,
      timeout: 90000,
      stdio: 'inherit',
      env: {
        HOME: process.env.HOME,
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        INTERVIEW_USER_DATA_DIR: profile,
        INTERVIEW_SMOKE_TEST: '1',
        INTERVIEW_SMOKE_OUT: result,
      },
    });
    const smoke = JSON.parse(await readFile(result, 'utf8'));
    if (!smoke.ok || smoke.sidecarMode !== 'bundled' || smoke.rolesCount !== 2 || !smoke.heroImageLoaded) {
      throw new Error('Bundled ABYSS desktop check failed');
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}

async function packageMac() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Requires Apple silicon macOS');
  if (!existsSync(join(electron, 'Electron.app'))) throw new Error('Run bun run desktop:runtime first');
  await rm(output, { recursive: true, force: true });
  await mkdir(imageRoot, { recursive: true });
  await rm(resolve('apps/desktop/dist'), { recursive: true, force: true });
  await runDesktopBuild();
  const agent = await buildLocalAgent();
  execFileSync('ditto', [join(electron, 'Electron.app'), app]);
  await rm(join(resources, 'default_app.asar'));
  await cp(agent.output, join(resources, 'agent'), { recursive: true });
  await cp(resolve('apps/desktop/dist'), join(resources, 'app/dist'), { recursive: true });
  const manifest = { name: 'abyss-student-desktop', productName: 'ABYSS', version: desktop.version, type: 'module', main: 'dist/main.mjs' };
  await writeFile(join(resources, 'app/package.json'), JSON.stringify(manifest));
  for (const name of ['LICENSE', 'LICENSES.chromium.html']) {
    await cp(join(electron, name), join(resources, name));
  }
  await buildIcon();
  const plist = join(contents, 'Info.plist');
  execFileSync('plutil', ['-remove', 'ElectronAsarIntegrity', plist]);
  for (const [key, value] of Object.entries({
    CFBundleIdentifier: 'com.abyssinterview.desktop',
    CFBundleDisplayName: 'ABYSS',
    CFBundleName: 'ABYSS',
    CFBundleIconFile: 'ABYSS.icns',
    CFBundleShortVersionString: desktop.version,
    CFBundleVersion: desktop.version,
    LSApplicationCategoryType: 'public.app-category.education',
    NSMicrophoneUsageDescription: '在你选择语音作答时录制面试回答。',
  })) {
    execFileSync('plutil', ['-replace', key, '-string', value, plist]);
  }
  const frameworks = join(contents, 'Frameworks');
  for (const name of await readdir(frameworks)) {
    if (name.endsWith('.app') || name.endsWith('.framework')) {
      execFileSync('codesign', ['--force', '--sign', '-', join(frameworks, name)]);
    }
  }
  execFileSync('codesign', ['--force', '--sign', '-', app]);
  execFileSync('codesign', ['--verify', '--deep', '--strict', app]);
  await verifyApp();
  await symlink('/Applications', join(imageRoot, 'Applications'));
  const dmg = join(output, 'ABYSS-macOS-arm64.dmg');
  execFileSync('hdiutil', ['create', '-volname', 'ABYSS', '-srcfolder', imageRoot, '-format', 'UDZO', dmg], { stdio: 'inherit' });
  execFileSync('hdiutil', ['verify', dmg], { stdio: 'inherit' });
  const digest = createHash('sha256').update(await readFile(dmg)).digest('hex');
  await writeFile(`${dmg}.sha256`, `${digest}  ${basename(dmg)}\n`);
  console.log(dmg, digest);
}

await packageMac();
