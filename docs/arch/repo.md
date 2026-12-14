# Monorepo 架构与双向隔离设计 (Monorepo Architecture)

sielmi 采用 **双向 Monorepo (Dual-Workspace Monorepo)** 架构：

- **后端**：基于 Cargo Workspace 编排 11 个独立的 Rust Crates。
- **前端**：基于 pnpm Workspace 拆分为 4 个可复用 NPM Packages (`@sielmi/*`)。

---

## 1. 仓库拓扑结构

```mermaid
graph TD
    subgraph RustWorkspace ["Cargo Workspace (src-tauri/crates/*)"]
        sielmi_core["sielmi-core (领域实体/错误/DI)"]
        sielmi_agent["sielmi-agent (StateGraph/Blackboard)"]
        sielmi_script["sielmi-script (11 LLM/Hook/Flywheel)"]
        sielmi_voice["sielmi-voice (Edge/OpenAI/SoVITS/Mimo)"]
        sielmi_subtitle["sielmi-subtitle (VAD/SRT/ASS)"]
        sielmi_detect["sielmi-detect (FFmpeg/Scene-RAG)"]
        sielmi_intake["sielmi-intake (媒体导入/编排计划)"]
        sielmi_compose["sielmi-compose (DualDrivenAligner/混流)"]
        sielmi_export["sielmi-export (剪映草稿/多平台母带)"]
        sielmi_storage["sielmi-storage (SQLite/.sielmi/Keychain)"]
        sielmi_update["sielmi-update (自动更新)"]
    end

    subgraph TauriApp ["Tauri Host (src-tauri)"]
        Tauri["sielmi (src-tauri)"]
    end

    subgraph PnpmWorkspace ["pnpm Workspace (packages/*)"]
        pkg_ipc["@sielmi/ipc"]
        pkg_core["@sielmi/core"]
        pkg_ui["@sielmi/ui"]
        pkg_utils["@sielmi/utils"]
    end

    subgraph WebApp ["React App (src/)"]
        App["sielmi Studio (src/)"]
    end

    Tauri --> sielmi_core
    Tauri --> sielmi_agent
    Tauri --> sielmi_compose
    Tauri --> sielmi_export
    Tauri --> sielmi_storage
    Tauri --> sielmi_update

    sielmi_agent --> sielmi_detect
    sielmi_agent --> sielmi_script
    sielmi_agent --> sielmi_voice
    sielmi_agent --> sielmi_subtitle
    sielmi_agent --> sielmi_compose

    App --> pkg_ipc
    App --> pkg_core
    App --> pkg_ui
    App --> pkg_utils
```

---

## 2. 架构拆分收益与约束

### 1. 彻底杜绝循环依赖

- 核心领域实体全部集中在 `sielmi-core::domain` 中，其他 10 个 Crate 单向依赖 `sielmi-core`。
- `sielmi-agent` 作为顶层智能编排层，单向调用 `detect`、`script`、`voice`、`subtitle`、`compose` 提供的底层原子算子，底层算子库绝不反向依赖 `sielmi-agent`。
- 前端 `@sielmi/ui` 纯粹承载通用表现组件，绝不反向依赖业务 Store 或具体路由视图。

### 2. 独立编译缓存与极速构建

- 修改前端 UI 组件不会触发 Rust 耗时重编译。
- 修改底层某单一 Crate（如 `sielmi-export` 或 `sielmi-script`），增量编译可在数秒内完成。
