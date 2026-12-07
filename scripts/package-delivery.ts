import { existsSync } from 'node:fs';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build as buildWeb } from 'vite';
import { runDesktopBuild } from './build-desktop.ts';
import { buildLocalAgent } from './build-local-agent.ts';

export async function packageDeliveryBundle(outputRoot = '.cache/delivery-bundle') {
  const bundleDir = resolve(outputRoot);
  const electronDist = resolve('node_modules/electron/dist');
  if (!existsSync(join(electronDist, 'electron.exe'))) {
    throw new Error('ELECTRON_RUNTIME_MISSING: Run `bun run desktop:runtime` first.');
  }

  await runDesktopBuild({ withSidecar: false });
  if (existsSync(resolve('apps/web/src/main.tsx'))) {
    await buildWeb({ configFile: 'apps/web/vite.config.ts' });
  }
  const sidecar = await buildLocalAgent();

  await rm(bundleDir, { recursive: true, force: true });
  await mkdir(bundleDir, { recursive: true });

  // 1. Portable Windows Electron client + bundled Bun/Agent v4 sidecar
  const studentDir = join(bundleDir, 'student-desktop');
  await cp(electronDist, studentDir, { recursive: true });
  const defaultAsar = join(studentDir, 'resources', 'default_app.asar');
  if (existsSync(defaultAsar)) {
    await rm(defaultAsar, { force: true });
  }

  const appDir = join(studentDir, 'resources', 'app');
  await mkdir(appDir, { recursive: true });
  await writeFile(
    join(appDir, 'package.json'),
    JSON.stringify(
      {
        name: 'abyss-student-desktop',
        version: '0.1.0',
        private: true,
        type: 'module',
        main: 'dist/main.mjs',
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  await cp(resolve('apps/desktop/dist'), join(appDir, 'dist'), { recursive: true });

  const agentDest = join(studentDir, 'resources', 'agent');
  await mkdir(agentDest, { recursive: true });
  await cp(sidecar.output, agentDest, { recursive: true });

  // 2. Admin Web Portal static dist
  if (existsSync(resolve('apps/web/dist/index.html'))) {
    await cp(resolve('apps/web/dist'), join(bundleDir, 'admin-web'), { recursive: true });
  }

  // 3. One-click launchers & Delivery README
  const worktreeRoot = resolve('.');
  await writeFile(
    join(bundleDir, 'start-student-desktop.bat'),
    `@echo off\r\nchcp 65001 >nul\r\nstart "" "%~dp0student-desktop\\electron.exe"\r\n`,
    'utf8',
  );
  await writeFile(
    join(bundleDir, 'start-management-local.bat'),
    `@echo off\r\nchcp 65001 >nul\r\ncd /d "${worktreeRoot}"\r\necho 启动本地 PGlite 管理服务端与 Admin Web（http://127.0.0.1:3100）...\r\n"${resolve('node_modules/@oven/bun-windows-x64/bin/bun.exe')}" --no-env-file scripts/dev-api-local.ts\r\npause\r\n`,
    'utf8',
  );
  await writeFile(
    join(bundleDir, 'README-DELIVERY.md'),
    `# ABYSS / AI 自进化模拟面试工作台 — 本地交付包说明

## 目录结构

- \`student-desktop/\`：便携式 Windows x64 Electron 学生客户端（已内置 \`resources/app\` 与 \`resources/agent\` v4 sidecar，零依赖外部环境变量）。
- \`admin-web/\`：管理端 Web 静态构建产物（由 \`apps/api\` 管理服务同源托管或独立 Nginx/HTTPS 托管）。
- \`start-student-desktop.bat\`：一键启动学生端桌面客户端（离线演示/本地正式 v4 SQLite 开箱即用）。
- \`start-management-local.bat\`：一键启动本地 PGlite 管理 API + Admin Web（仅用于本地验收演示，地址 \`http://127.0.0.1:3100\`）。

## 本地演示账号（仅 \`start-management-local.bat\` 本地开发库）

- 管理员账号：\`admin@local.test\` / \`AdminDev123!\`
- 学生账号：\`student@local.test\` / \`StudentDev123!\`
- 注意：初始示例题目和资源均为 \`draft\`（\`reviewed = 0\`），需管理员在管理 Web 中完成 5 项审核后才可构建 \`reviewed\` 内容包。

## 如何接入你自己的在线模型 / 语音 Key（mode: live）

1. 启动 \`student-desktop\\electron.exe\`；
2. 点击首页右上角 **「模型凭证」**，确认 Windows DPAPI（\`safeStorage\`）可用后录入 Key 与引用名（例如 \`llm-main\`）；
3. 密钥经 Windows DPAPI 加密存于本机用户目录，绝不写入安装包、明文配置文件或渲染进程；
4. 在 **「选择岗位」** 勾选 \`live\` 模式并输入授权额度即可按需调用。

## 真实 PostgreSQL 生产部署（替代本地 PGlite）

\`\`\`powershell
$env:DATABASE_URL = 'postgres://user:password@127.0.0.1:5432/interview'
bun run db:migrate
bun run dev:api
\`\`\`

## 诚实验收边界

- 离线交付包已完成本地 \`v4\` SQLite 存储、八轮跨技能策略、只读进度投影、受限实验及管理 Web 闭环验收；
- 真实付费模型/语音供应商音质、物理麦克风硬件及非开发机安装需在使用方填入个人凭证与外设后实测验收。
`,
    'utf8',
  );

  return {
    bundleDir,
    studentDesktopExe: join(studentDir, 'electron.exe'),
    agentSidecarDir: agentDest,
    hasAdminWeb: existsSync(join(bundleDir, 'admin-web', 'index.html')),
  };
}

if (import.meta.main) {
  console.log(JSON.stringify(await packageDeliveryBundle(), null, 2));
}
