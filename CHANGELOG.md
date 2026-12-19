# Changelog

All notable changes to the sielmi project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security
- Enforce Whisper executable allowlist and path validation in `settings_test_asr` via `path_guard::ensure_allowed_executable`.
- Narrow static `assetProtocol.scope` in `tauri.conf.json` to `$APPCACHE/**` and `$APPDATA/projects/**`, relying on dynamic `assets_authorize_path` authorization for external media.
- Suppress Windows PowerShell console flashes in `CredentialVault` DPAPI calls using `-WindowStyle Hidden` and `CREATE_NO_WINDOW` while preserving `unsafe_code = "forbid"`.

### Refactored
- Unify `Translator` and `HelpRegistry` into `AppContext.services` (`ServiceContainer`) alongside domain services; keep `.manage()` scoped to Tauri runtime/scheduler states.
- Eliminate `DagOrchestrator` dual state (`Vec<DagNode>` / `sync_nodes_view()`) so snapshots derive directly from `StateGraph`; extract workflow profile builders into `crates/agent/src/profiles.rs`.
- Extract toolchain probing, streaming download, SHA-256 verification, and archive installation from `commands/toolchain.rs` into `sielmi_core::toolchain`.
- Decouple `sielmi-detect` from `sielmi-subtitle` and `sielmi-storage` from `sielmi-detect`.
- Split `WorkshopStore` (`packages/core/src/stores/shop.ts`) into modular Zustand slices and decompose `src/hooks/export.ts`, `src/hooks/agent.ts`, and `src/hooks/session.ts`.
- Add `verifyHandlerCoverage` to `scripts/gen-ipc.mjs` to ensure every command registered in `lib.rs` is covered by `IpcContracts`.

## [1.4.0] - 2026-12-18

### 🎬 品牌升级与全栈五维架构加固（sielmi 叙）

- **品牌与版本统一**：全项目升级至 `v1.4.0`，品牌中文标识统一更名为 **「叙」**（`sielmi 叙`），并同步调整横版 SVG 单字微徽章视觉比例。
- **P0 系统稳定性与纵深安全止血**：
  - 收窄 `assetProtocol.scope` 至 `$APPDATA/projects/**` 并移除 `$APPLOCALDATA/**`，彻底隔离凭证金库与 WebView 协议访问；Unix 侧密钥文件改用 `0o600` 原子创建；Gemini 鉴权迁移至 `x-goog-api-key` 请求头。
  - 工具链下载强制 HTTPS、拦截 HTML 误下载并接入 `ring::digest::SHA256` 流式完整性校验。
  - 为 FFmpeg / Whisper 子进程补齐执行超时强杀、有界环形缓冲、真实进度百分比与 Windows 字幕路径转义；修复 `batch_worker` 30s 调度饥饿与 panic 租约泄漏；SQLite 迁移包裹 `SAVEPOINT` 事务并消除错误吞没。
  - 将 `lastSavedSignature` 提升至 `useWorkshopStore` 解决 Undo 后 800ms 自动保存破坏 Redo 栈的问题；修复 StrictMode 重复建工程与 `App.tsx` 监听器泄漏；为 `<Outlet />` 与 `/prod` 三栏挂载带 `resetKeys` 的分级 `ErrorBoundary`；暂停状态停止音频频谱 Canvas 空转；修复左栏拖拽 74px 偏移与 BGM 同步。
- **P1 极简电影暗房重塑与核心链路真闭环**：
  - 合并 `/prod` 顶部冗余栏位为单行 44px 总控栏（内置三栏视角切换），移除重复导航，自适应放大 9:16 竖屏监看台。
  - `globals.css` 表单规则迁入 `@layer base` 修复 Tailwind v4 级联覆盖；提升暗/亮主题 WCAG AA 对比度并隔离浅色模式下视频字幕叠层；系统主题支持 `matchMedia("change")` 实时跟随；`Modal` 升级为 Portal 渲染与焦点管理。
  - 实现 `LlmProvider::chat_stream` SSE 真流式输出并接通前端剧本逐字上屏；补齐 Claude/Gemini 多模态视觉与重试；彻底移除 `vad.rs` 3 段假数据回退并修复尾段提取与间隔合并；修复 `QualityReviewer` 真实同步公差与合规日志；落地 Rust 8 大平台标准预设表。
  - 打通 `Space` 播控与 `/prod` `⌘S` 立即保存并清除 9 个废弃幽灵快捷键；自动更新桥接实时进度事件并拉起原生系统安装包；CI 扩展至 `ubuntu-latest` / `macos-latest` / `windows-latest` 三端矩阵。
- **P2 模块化边界收敛与性能治理**：
  - `DbPool` 引入 32 句柄上限与空闲 LRU 淘汰；新增 DNS 解析后异步 SSRF 校验；前端 `@tauri-apps/api/*` 调用全面收敛至 `@sielmi/ipc` 并启用 ESLint 强制门禁；抽离 `DEFAULT_CONFIG_SNAPSHOT` 单一真相源；拆解 `ProductionInspector` 25 个 Selector 透传并接入 `playbackClock` 脱离 React 高频渲染。

## [1.3.0] - 2026-11-19

### 🏗️ Systemic Architectural Refactoring & Robustness Hardening

- **Core P0 Bug & Security Fixes**:
  - **FFmpeg Scene Detection**: Fixed stdout/stderr stream reading in `Ffmpeg::detect_scenes()` to accurately parse scene cut points and eliminated multi-byte UTF-8 boundary panic hazards.
  - **Multi-Agent Runtime Wiring**: Connected `AgentRuntimeDeps` into `DagOrchestrator` execution, ensuring real LLM models and API credentials from settings are dispatched to agents.
  - **Zero-Dependency AEAD Credential Vault**: Upgraded `CredentialVault` to standard AES-256-GCM authenticated encryption with automatic migration for legacy credentials. Full isolation for all agent model matrix keys.
  - **Concurrency & Deadlock Prevention**: Reduced `RwLock` write-lock duration during `agent_run_dag`推演, preventing frontend polling starvation on blackboard and context queries.
  - **Pipeline Memory & Event Leaks**: Eliminated permanent tokio broadcast subscriber tasks in `commands/pipeline.rs` and aligned parameter mappings.
- **Architectural Crate Reorganization & Thin-IPC**:
  - Re-aligned crate boundaries: moved media intake and thumbnail generation to `sielmi-intake`, moved export planning to `sielmi-export`, and unified subtitle data models in `sielmi-subtitle`.
  - Streamlined `src-tauri/src/commands/` into a thin dispatch adapter, eliminating duplicated LLM/TTS factory parsing.
- **Frontend State Flow Harmonization**:
  - Consolidated Project state into a single source of truth, resolving query-key type conflicts.
  - Resolved double Space keypress conflict on timeline playback.
  - Linked Voice synthesis outputs directly to multi-track timeline Track A1.
  - Harmonized global shortcuts across Command Palette, Settings, and Help dialogs.
- **Repository Hygiene & Single Source of Truth Documentation**:
  - Purged 8.2 GB of stale root build targets and committed binaries.
  - Extracted 2.5 MB README screenshots out of bundled `public/` assets into documentation assets.
  - Fixed CI workflow paths and restored strict IPC type-check and naming verification.
  - Unified all workspace packages and configs to v1.3.0.

## [1.2.1] - 2026-11-13

### 🚀 Production Model Matrix & Comprehensive Documentation Overhaul

- **Official LLM Engine Matrix Alignment (11 Providers)**:
  - Upgraded and strictly verified active production-level models from official developer portals across all 11 providers:
    - **Qwen**: `qwen3.8-max` (flagship reasoning), `qwen3.7-plus`, `qwen3.8-omni-flash` (realtime native multimodal).
    - **DeepSeek**: `deepseek-v4-pro` (V4 Pro flagship), `deepseek-flash` (V4.1 MoE multimodal).
    - **OpenAI**: `gpt-6-astra` (flagship reasoning & agentic tasks), `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-luna`.
    - **Claude**: `claude-sonnet-5-5`, `claude-opus-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`.
    - **Gemini**: `gemini-4-argon` (frontier reasoning), `gemini-3.8-flash` (multimodal throughput), `gemini-3.8-live`.
    - **Kimi**: `kimi-k3.1-pro` (3-trillion parameter native vision), `kimi-k3.1-pro-highspeed`, `kimi-k3`.
    - **GLM**: `glm-5.3` (1M context + deep thinking), `glm-5.3-flash`, `glm-5.2`.
    - **Doubao**: `doubao-seed-2-1-pro-260915`, `doubao-seed-2-1-lite-260915`, `doubao-seed-2-1-turbo-260628`.
    - **Hunyuan**: `hy4` (TokenHub 1M native vision flagship), `hy3`.
    - **Local**: `deepseek-r1:14b`, `qwq:32b`, `qwen3:14b`, `llama3.3:70b`.
    - **Qwen37**: `qwen3.8-omni-flash` (multimodal experimental endpoint).
  - Deprecated and removed legacy/unsupported model IDs (`moonshot-v1-*`, `doubao-pro-*`, `hunyuan-standard`) to prevent 404 runtime errors.
- **Comprehensive Documentation Suite Update**:
  - Synchronized VitePress technical docs (`docs/index.md`, `docs/guide/getting-started.md`, `docs/guide/multi-agent-studio.md`, `docs/crates/sielmi-script.md`).
  - Synchronized offline user manuals and printable guides (`resources/docs/tmpl.html`, `resources/docs/quick.md`).
  - Synchronized UI controls: `LlmConfigForm.tsx`, `llmOptions.ts`, `ScriptStudioPanel.tsx`, and `AgentModelMatrixCard.tsx`.

## [1.2.0] - 2026-10-21

### 🚀 Major Architectural Upgrades & Highlights

- **Decoupled Playback Engine (`usePlaybackStore`)**:
  - Independent 60fps high-frequency playback clock separated from heavy project state updates.
  - Zero-overhead audio/video synchronized scrub and canvas waveform rendering.
- **Unified 4-Workshop State Machine (`useWorkshopStore`)**:
  - Dedicated domain state management for Asset Hub, Script Studio, Production Workspace, and Export Hub.
  - Granular undo/redo and atomic inspector property mutations.
- **Production Monolith Decomposition**:
  - Refactored `production.tsx` into modular components: `ProductionHeader`, `ProductionLeftSidebar`, `ProductionWorkspace`, and `ProductionInspector`.
  - Maintainable component hierarchy and optimized rendering pipelines.
- **Multi-Modal Vision RAG & Script Retention Flywheel**:
  - Deep integration of video scene visual embeddings and multimodal scene-by-scene matching.
  - Golden 3-second hook heuristics and retention tension arc generation.
- **Comprehensive Legacy Cleanup & Naming Standardization**:
  - Sanitized obsolete legacy references across Rust and TypeScript ecosystems.
  - Safe LocalStorage key migration with backwards compatibility.

## [1.0.0] - 2026-08-06

### 🚀 Major Features & Highlights

- **Architectural Rewrite**: Complete modernization from legacy Python codebase to a high-performance **Tauri 2 + Rust + React 19 + TypeScript** desktop architecture.
- **7-Step AI Video Narrative Pipeline**:
  - **Step 1 (Intake)**: Raw video file drag-and-drop intake with resolution and frame rate probe.
  - **Step 2 (Detection)**: High-speed FFmpeg scene transition detection and highlight clip split.
  - **Step 3 (Script Engine)**: First-person monologue narration generator with 11 LLM provider choices (DeepSeek, OpenAI, Claude, Gemini, Ollama, etc.).
  - **Step 4 (Voice Synth)**: Multi-engine TTS voice synthesis with Edge-TTS and zero-shot GPT-SoVITS voice cloning.
  - **Step 5 (Subtitle)**: VAD endpoint detection for precise subtitle alignment and dynamic karaoke style rendering.
  - **Step 6 (Timeline Compose)**: Multi-track DAG alignment for background music, vocal track, and video keyframes.
  - **Step 7 (CapCut Draft Export)**: One-click export to native CapCut project draft format (`.draft`) and short-video resolution presets.

### 🎨 UI & Design System

- **Cinematic Darkroom Theme**: Sleek deep obsidian background (`#0D0D0F`) paired with warm gold accents (`#F5C842`).
- **Streamlined Navigation**: Simplified 5-module left navigation sidebar (首页, AI 7步流, 资产库, 设置, 帮助) with zero route duplication.
- **Chinese First**: Default interface language initialized to Chinese (`zh-CN`).

### 🛠️ Infrastructure & Quality Assurance

- **Project Structure Flattening**: Simplified monorepo structure by placing frontend and desktop app core cleanly at project root.
- **100% Test Coverage Compliance**: Passed 157 Vitest unit tests and Rust workspace check.
