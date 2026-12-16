/**
 * sielmi v1.3.0 · 叙 — 4 大工坊分阶流转与响应式创作中心 (声明式总装路由)
 *
 * 工业级影视智能体创作全流程体系:
 * - W1: 素材与对白摄取工坊 (Asset Hub: 视频摄取 / 场景拆条 / 格式探测)
 * - W2: 编导剧本策划工坊 (Script Studio: 编导大纲 / 爆款剧本 / 6-Agent 闭环评审)
 * - W3: 毫秒级多轨精修工坊 (Timeline Studio: 5轨毫秒磁吸 / 声画对齐 / 智能避让)
 * - W4: 多平台母带定制与交付工坊 (Export Hub: 剪映草稿直出 / 多平台母带定制 / 批量导出)
 * - 纯声明式架构: 会话数据与快捷键下沉至 useProductionSession
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { BatchImportDialog } from "@components/dialogs/import";
import { ProductionHeader, type StudioFocusMode } from "@components/prod/header";
import { ProductionLeftSidebar } from "@components/prod/side";
import { ProductionWorkspace } from "@components/prod/work";
import { ProductionInspector } from "@components/prod/inspect";
import { EngineReadinessBar } from "@components/common/ready";
import { useSettingsStore } from "@sielmi/core";
import { ErrorBoundary } from "@sielmi/ui";
import { useProductionSession } from "@hooks/session";
import { showActionableError } from "../utils/toast";

type MobileStudioPane = "workspace" | "pipeline" | "inspector";

const DEFAULT_LEFT_WIDTH = 256;
const DEFAULT_RIGHT_WIDTH = 340;

export const Route = createFileRoute("/prod")({
  component: ProductionCinemaStudio,
});

function ProductionCinemaStudio() {
  const locale = useSettingsStore((s) => s.locale);
  const isEn = locale === "en-US";
  const {
    currentProject,
    hasUploadedVideo,
    mediaPath,
    mediaDuration,
    showImport,
    setShowImport,
    isAgentRunning,
    agentAutoMode,
    setAgentAutoMode,
    currentStepIndex,
    dagSnapshot,
    workflowProfile,
    agentMessages,
    breakpoint,
    blackboard,
    undoProject,
    redoProject,
    renameProject,
    handleStartMultiAgent,
    handleDirectImportVideo,
    handleApproveBreakpoint,
    handleScriptGenerate,
  } = useProductionSession();

  const [leftWidth, setLeftWidth] = useState(DEFAULT_LEFT_WIDTH);
  const [rightWidth, setRightWidth] = useState(DEFAULT_RIGHT_WIDTH);
  const [focusMode, setFocusMode] = useState<StudioFocusMode>("balanced");
  const [mobilePane, setMobilePane] = useState<MobileStudioPane>("workspace");
  const dragSideRef = useRef<"left" | "right" | null>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const leftColRef = useRef<HTMLDivElement>(null);
  const rightColRef = useRef<HTMLDivElement>(null);
  const pendingWidthRef = useRef<number | null>(null);
  const resizeRafRef = useRef<number | null>(null);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    const side = dragSideRef.current;
    if (!side) return;
    const rect = splitContainerRef.current?.getBoundingClientRect();
    const relLeft = rect ? e.clientX - rect.left : e.clientX;
    const relRight = rect ? rect.right - e.clientX : window.innerWidth - e.clientX;
    const next =
      side === "left"
        ? Math.min(380, Math.max(200, relLeft))
        : Math.min(480, Math.max(290, relRight));
    pendingWidthRef.current = next;
    if (resizeRafRef.current !== null) return;
    resizeRafRef.current = requestAnimationFrame(() => {
      resizeRafRef.current = null;
      const w = pendingWidthRef.current;
      if (w === null) return;
      if (side === "left" && leftColRef.current) {
        leftColRef.current.style.setProperty("--left-w", `${w}px`);
      } else if (side === "right" && rightColRef.current) {
        rightColRef.current.style.setProperty("--right-w", `${w}px`);
      }
    });
  }, []);

  const handleMouseUp = useCallback(() => {
    const side = dragSideRef.current;
    if (!side) return;
    dragSideRef.current = null;
    document.body.style.cursor = "";
    if (resizeRafRef.current !== null) {
      cancelAnimationFrame(resizeRafRef.current);
      resizeRafRef.current = null;
    }
    const finalWidth = pendingWidthRef.current;
    pendingWidthRef.current = null;
    if (finalWidth !== null) {
      if (side === "left") {
        setLeftWidth(finalWidth);
      } else {
        setRightWidth(finalWidth);
      }
    }
  }, []);

  useEffect(() => {
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  const startResize = (side: "left" | "right") => {
    dragSideRef.current = side;
    document.body.style.cursor = "col-resize";
  };

  const applyFocusMode = (mode: StudioFocusMode) => {
    setFocusMode(mode);
    if (mode === "balanced") {
      setLeftWidth(DEFAULT_LEFT_WIDTH);
      setRightWidth(DEFAULT_RIGHT_WIDTH);
    } else if (mode === "storyboard") {
      setLeftWidth(216);
      setRightWidth(290);
    } else if (mode === "inspector") {
      setLeftWidth(216);
      setRightWidth(420);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-bg select-none font-sans">
      {/* ── 1. 统一单行极简电影暗房总控栏 (Unified Studio Bar · 44px) ── */}
      <ProductionHeader
        projectName={currentProject?.project?.name}
        hasUploadedVideo={hasUploadedVideo}
        onUndo={() =>
          void undoProject()
            .then(() => toast.info("已撤销 (Undo)"))
            .catch((err) => showActionableError("撤销失败", err))
        }
        onRedo={() =>
          void redoProject()
            .then(() => toast.info("已重做 (Redo)"))
            .catch((err) => showActionableError("重做失败", err))
        }
        onRenameProject={(nextName) =>
          void renameProject(nextName)
            .then(() => toast.success(`已重命名为「${nextName}」`))
            .catch((e) =>
              toast.error("重命名失败", {
                description: e instanceof Error ? e.message : String(e),
              }),
            )
        }
        onStartAgent={() => void handleStartMultiAgent(agentAutoMode)}
        isAgentRunning={isAgentRunning}
        focusMode={focusMode}
        onChangeFocusMode={applyFocusMode}
      />

      {/* ── 1b. 仅移动端 (< lg) 渲染的分段面板切换器 ── */}
      <div className="flex items-center border-b border-border bg-surface/80 px-3 py-1.5 lg:hidden">
        <div
          className="grid w-full grid-cols-3 gap-1 rounded-xl border border-border bg-bg p-0.5"
          role="tablist"
          aria-label={isEn ? "Mobile workspace view" : "移动端工作区视图切换"}
        >
          {(
            [
              ["workspace", isEn ? "Monitor" : "监看与分镜"],
              ["pipeline", isEn ? "Pipeline" : "Agent 队列"],
              ["inspector", isEn ? "Inspector" : "工坊控制台"],
            ] as const
          ).map(([pane, label]) => (
            <button
              key={pane}
              type="button"
              role="tab"
              aria-selected={mobilePane === pane}
              onClick={() => setMobilePane(pane)}
              className={`rounded-lg py-1 text-[11px] font-medium transition-all ${
                mobilePane === pane
                  ? "border border-gold/35 bg-surface text-gold font-semibold shadow-[var(--studio-inset-highlight)]"
                  : "border border-transparent text-text-secondary"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* ── 1c. 引擎前置就绪度紧凑提醒条（全部就绪时自动隐藏，不占桌面高度） ── */}
      <EngineReadinessBar compact />

      {/* ── 2. 中间可拖拽三栏主体架构（< lg 自动切换单栏全宽视窗） ── */}
      <div
        ref={splitContainerRef}
        className="flex flex-1 min-h-0 overflow-hidden bg-bg"
      >
        {/* ── 左栏: Multi-Agent 动态 DAG 机架 & 场景切片 ── */}
        <div
          ref={leftColRef}
          style={{ "--left-w": `${leftWidth}px` } as CSSProperties}
          className={`${
            mobilePane === "pipeline" ? "flex w-full" : "hidden"
          } h-full min-h-0 shrink-0 overflow-hidden bg-surface/35 lg:flex lg:w-[var(--left-w)]`}
        >
          <ErrorBoundary compact resetKeys={[currentProject?.project?.id]}>
            <ProductionLeftSidebar
              currentStepIndex={currentStepIndex}
              mediaPath={mediaPath}
              workflowProfile={workflowProfile}
              dagSnapshot={dagSnapshot}
              isAgentRunning={isAgentRunning}
            />
          </ErrorBoundary>
        </div>

        {/* 左分隔拖拽条（桌面端 NLE 握把） */}
        <div
          role="separator"
          aria-orientation="vertical"
          title="拖拽调整左栏宽度，双击重置"
          onMouseDown={() => startResize("left")}
          onDoubleClick={() => setLeftWidth(DEFAULT_LEFT_WIDTH)}
          className="group relative hidden lg:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center border-x border-border-subtle bg-surface/50 hover:bg-gold/25 transition-colors"
        >
          <span className="h-8 w-0.5 rounded-full bg-border-strong group-hover:bg-gold transition-colors" />
        </div>

        {/* ── 中栏: CinemaMonitor + 剧本/分镜联动条 ── */}
        <div
          className={`${
            mobilePane === "workspace" ? "flex w-full" : "hidden"
          } h-full min-h-0 min-w-0 flex-1 overflow-hidden bg-bg lg:flex`}
        >
          <ErrorBoundary compact resetKeys={[currentProject?.project?.id]}>
            <ProductionWorkspace
              hasUploadedVideo={hasUploadedVideo}
              mediaPath={mediaPath}
              mediaDuration={mediaDuration}
              mediaFiles={currentProject?.project?.media_files ?? []}
              onImportVideo={handleDirectImportVideo}
            />
          </ErrorBoundary>
        </div>

        {/* 右分隔拖拽条（桌面端 NLE 握把） */}
        <div
          role="separator"
          aria-orientation="vertical"
          title="拖拽调整右栏宽度，双击重置"
          onMouseDown={() => startResize("right")}
          onDoubleClick={() => setRightWidth(DEFAULT_RIGHT_WIDTH)}
          className="group relative hidden lg:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center border-x border-border-subtle bg-surface/50 hover:bg-gold/25 transition-colors"
        >
          <span className="h-8 w-0.5 rounded-full bg-border-strong group-hover:bg-gold transition-colors" />
        </div>

        {/* ── 右栏: Multi-Agent 控制台与创作工坊 ── */}
        <div
          ref={rightColRef}
          style={{ "--right-w": `${rightWidth}px` } as CSSProperties}
          className={`${
            mobilePane === "inspector" ? "flex w-full" : "hidden"
          } h-full min-h-0 shrink-0 overflow-hidden bg-surface/35 lg:flex lg:w-[var(--right-w)]`}
        >
          <ErrorBoundary compact resetKeys={[currentProject?.project?.id]}>
            <ProductionInspector
              currentProject={currentProject}
              currentStepIndex={currentStepIndex}
              isAgentRunning={isAgentRunning}
              agentAutoMode={agentAutoMode}
              onToggleAutoMode={setAgentAutoMode}
              onStartAgent={() => void handleStartMultiAgent(agentAutoMode)}
              agentMessages={agentMessages}
              breakpoint={breakpoint}
              blackboard={blackboard}
              onApproveBreakpoint={handleApproveBreakpoint}
              onGenerateScript={handleScriptGenerate}
            />
          </ErrorBoundary>
        </div>
      </div>

      <BatchImportDialog
        open={showImport}
        onClose={() => setShowImport(false)}
      />
    </div>
  );
}
