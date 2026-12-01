# 服务器镜像源码隔离规格 v1

> 决策：DECIDED
> 实现：IMPLEMENTED（发布镜像构建路径、Worker bundle、本地发布扫描入口）
>
> 本状态不包含服务器存量清理与账号权限收敛。历史生产验证不是当前线上状态证明；交付时必须对实际镜像、容器、归档包与账号重新验收，不能仅凭提交 SHA 或本文声明通过。
>
> 目标读者：发布执行者、服务器接手维护方。本文档只描述"服务器上不得存在可还原源码的载体"这一契约及其验收方式；构建步骤细节属执行层，不在此复制。

## 1. 目标

腾讯云生产服务器（`/opt/staraigc`）上的任何镜像、镜像包与运行态容器，都不得包含可还原的 TypeScript/TSX 源码树。

## 2. 范围与边界

### 2.1 REQUIRED

- **R1｜worker 镜像只含编译产物**：`worker` stage 不得 `COPY src`；`src/workers/media.ts` 打包为 `dist/worker/media.mjs`（ESM bundle），`CMD ["node","dist/worker/media.mjs"]`，不再依赖 `tsx` 运行时。
- **R2｜tools 镜像只含迁移必需品**：`tools` stage 不得 `COPY . .` 全仓库；只保留 `drizzle/`（迁移 SQL）、`node_modules`、`package.json`、独立迁移配置与少量独立 `.mjs` 运维脚本；剔除 `src/`、`tests/`、`docs/` 与 `*.ts` 脚本入口。
- **R3｜发布门禁**：镜像扫描命中非 `node_modules` 的 `*.ts`/`*.tsx`/`*.mts`，或 `/app/src`、`/app/tests`、`/app/docs` 即失败。`scripts/local-image-publish.sh` 已调用扫描；GitHub 镜像发布 Workflow 尚未调用该脚本，不能声称所有发布路径均有此门禁。所有发布路径均覆盖扫描是发布验收要求。
- **R4｜服务器存量清理**：删除 `/opt/staraigc/releases/*.tar.gz` 与 `/opt/staraigc/.codex-*.tar.gz`（镜像包内含源码层）；删除含源码的历史 worker/tools 镜像。
- **R6｜文档同步**：`docs/backend/DEPLOYMENT.md` 的构建/发布章节同步新流程与验证命令。

### 2.2 非目标（明确不做）

- **不追求"逻辑不可读"**：`.output/server/index.mjs` 与 worker bundle 是可读 JS（未混淆）；混淆/加密不在本规格内。
- 不改数据库、不执行迁移、不改生产数据。
- 不改 app/runner 镜像（已合规：只 `COPY .output`）。
- 不改镜像 tag 规则与 compose 变量契约。

## 3. 数据与接口

- 镜像契约不变：`ghcr.io/scottcwy/xinshuai-{app,worker,tools}:sha-<40位SHA>`；compose 变量 `APP_IMAGE`/`WORKER_IMAGE`/`TOOLS_IMAGE`/`BUILD_REVISION` 不变。
- 构建侧变更点：`Dockerfile`（worker/tools stage）、新增 `scripts/build-worker.mjs`、新增 `drizzle.config.prod.mjs`（不 import `src/`）、新增 `scripts/verify-image-no-source.mjs`、`scripts/local-image-publish.sh` 集成门禁、`esbuild` 显式入 devDependencies。
- 运行态契约变化：worker 启动命令由 `node --import tsx src/workers/media.ts` 变为 `node dist/worker/media.mjs`；媒体处理行为不变。
- Tools 默认入口为 `pnpm exec drizzle-kit migrate --config=drizzle.config.prod.mjs`。它不包含 `scripts/init-rbac.ts`、`scripts/with-env.ts`、`src/workers/ai-hot-sync.ts`；不能因 `package.json` 中仍有对应 script 就认为生产 Tools 支持 `pnpm rbac:init`、`pnpm ai-hot:sync` 或 `pnpm db:migrate`。需要源码的验证应使用 `quality` target；现有 `compose.prodlike.yml` 的 migrate 仍指向 `tools`，后端测试路径尚未完成适配。

## 4. 验收

- worker / tools 镜像内源码扫描命中数 = 0。
- worker 镜像内不存在 `src/`、`tests/`；tools 镜像内不存在 `src/`、`tests/`、`docs/`。
- worker 容器能启动、连库、写心跳（日志证据）。
- tools 镜像能对**临时库**执行 `drizzle-kit migrate`（不触碰生产）。
- 媒体链路 smoke 通过（上传 → 扫描 → 就绪）。
- 服务器上 `docker exec <worker> ls /app` 无 `src`；服务器 `releases/*.tar.gz` 与 `.codex-*.tar.gz` 不存在。

## 5. 顺序约束与风险

- **顺序不可颠倒**：必须先在构建侧产出"无源码"镜像并本地验证 → 再替换服务器 → 最后清存量。先清存量即失去回滚基线。
- worker 打包风险：`@/` 别名解析、`.mjs` 引用、动态 import、`import.meta.url` main 检测，需实测。
- 回滚：上一版本镜像保留在**本地构建机**，不进服务器；回滚靠重新 load，不靠服务器存量。

## 6. 范围外待确认事项

`ubuntu` 退出 `docker` 组及 SSH 账号/密钥收敛尚未纳入本实现状态。退出 docker 组会使现有免 sudo 运维命令失效，需另行审查、批准并验收。本规格不授权任何服务器清理或权限变更。
