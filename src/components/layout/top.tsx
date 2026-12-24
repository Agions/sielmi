/**
 * sielmi v1.4.0 · 应用顶栏 — Obsidian Darkroom 电影调光室
 * - 极简 44px 玻璃态顶栏 + 居中 ⌘K 命令面板入口
 * - 一键暗/亮主题切换、中英文切换、后端心跳指示器
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useTauriQuery } from "@hooks/query";
import {
  getEffectiveTheme,
  useUiStore,
  useSettingsStore,
  useThemeStore,
  t,
} from "@sielmi/core";
import { getCurrentWindow, isTauri, themeIpc } from "@sielmi/ipc";
import { IconMoon, IconSearch, IconSettings, IconSun } from "@sielmi/ui";
import { SielmiLogo } from "@components/common/logo";
import { TaskProgressPill } from "@components/layout/tasks";
import { logIgnored } from "../../utils/toast";

export function TopBar() {
  const inTauri = isTauri();
  const { data: version, isError } = useTauriQuery({
    command: "app_version",
    queryKeyPrefix: "topbar-version",
    args: {},
    enabled: inTauri,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });
  const openPalette = useUiStore((s) => s.openCommandPalette);
  const locale = useSettingsStore((s) => s.locale);
  const setLocale = useSettingsStore((s) => s.setLocale);
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggle);
  const connected = inTauri && !isError && Boolean(version);
  const isLight = getEffectiveTheme(theme) === "light";
  const isMac =
    typeof navigator !== "undefined" &&
    /mac/i.test(navigator.platform || navigator.userAgent);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!inTauri) return;
    const win = getCurrentWindow();
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const syncWindowState = async () => {
      try {
        if (isMac) {
          const fs = await win.isFullscreen();
          if (!disposed) setIsFullscreen(fs);
        } else {
          const max = await win.isMaximized();
          if (!disposed) setIsMaximized(max);
        }
      } catch (err) {
        logIgnored("topbar:syncWindowState", err);
      }
    };

    void syncWindowState();
    if (typeof win.onResized === "function") {
      void win
        .onResized(() => {
          void syncWindowState();
        })
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => {});
    }

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [inTauri, isMac]);

  const handleToggleMaximize = async () => {
    if (!inTauri) return;
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      setIsMaximized(await win.isMaximized());
    } catch {
      // ignore in non-tauri
    }
  };

  const handleToggleTheme = () => {
    toggleTheme();
  };

  return (
    <header
      data-tauri-drag-region
      className={`glass-panel relative z-50 flex h-[44px] w-full shrink-0 items-center justify-between border-x-0 border-t-0 py-2 pr-3 sm:pr-3.5 ${
        inTauri && isMac && !isFullscreen ? "pl-[78px]" : "pl-3 sm:pl-3.5"
      }`}
    >
      {/* 左侧：品牌标识与版本号（macOS 原生交通灯由系统 Overlay 标题栏接管） */}
      <div className="flex items-center gap-3">
        <Link
          to="/"
          className="group flex items-center gap-2 rounded-lg py-0.5 transition-opacity hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/50"
          title="sielmi 叙"
        >
          <SielmiLogo
            size={22}
            className="shrink-0 rounded-md shadow-[0_0_10px_-3px_var(--color-gold-glow)] transition-transform duration-150 group-hover:scale-105"
          />
          <div className="flex items-center gap-2">
            <span className="text-[13.5px] font-black tracking-tight leading-none text-text-primary">
              sielmi
            </span>
            <span className="hidden xs:inline-flex items-center rounded-md border border-border bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tracking-wider text-text-muted tabular-nums sm:inline-flex">
              {locale === "en-US" ? "Studio" : "叙"} · v{version ?? "1.4.0"}
            </span>
          </div>
        </Link>
      </div>

      {/* 居中：Linear 风格全局命令面板触发条 */}
      <div className="hidden md:flex flex-1 max-w-sm mx-4">
        <button
          type="button"
          id="topbar-cmd-palette"
          onClick={() => openPalette()}
          className="group flex h-7 w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-elevated/90 px-3 text-xs text-text-muted shadow-[var(--studio-inset-highlight)] transition-all duration-150 hover:border-border-strong hover:bg-surface hover:text-text-secondary cursor-pointer"
          title={t("topbar.search_title", locale)}
        >
          <span className="flex items-center gap-2 truncate">
            <IconSearch
              size={13}
              className="text-text-muted transition-colors group-hover:text-gold"
            />
            <span className="truncate">
              {t("topbar.search_placeholder", locale)}
            </span>
          </span>
          <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-text-muted">
            ⌘K
          </kbd>
        </button>
      </div>

      {/* 右侧：系统工具簇 */}
      <div className="flex items-center gap-1.5">
        {/* 窄屏命令面板按钮 */}
        <button
          type="button"
          onClick={() => openPalette()}
          className="flex md:hidden h-7 w-7 items-center justify-center rounded-lg border border-border bg-surface-elevated text-text-secondary transition-colors hover:border-border-strong hover:text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
          aria-label={t("topbar.search_title", locale)}
        >
          <IconSearch size={14} />
        </button>

        {/* 暗/亮主题一键切换 */}
        <button
          type="button"
          onClick={handleToggleTheme}
          aria-label={isLight ? "切换暗色调光室" : "切换浅色主题"}
          title={isLight ? "切换暗色调光室" : "切换浅色主题"}
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-surface-elevated/80 text-text-secondary transition-all duration-150 hover:border-border-strong hover:text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        >
          {isLight ? <IconMoon size={14} /> : <IconSun size={14} />}
        </button>

        {/* 语言分段切换器（中 / EN） */}
        <button
          type="button"
          onClick={async () => {
            const nextLoc = locale === "en-US" ? "zh-CN" : "en-US";
            setLocale(nextLoc);
            try {
              await themeIpc.setLocale(nextLoc);
            } catch (err) {
              logIgnored("topbar:setLocale", err);
            }
          }}
          aria-label="切换中英文 (Toggle Language)"
          title="切换中英文 (Toggle Language)"
          className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-border bg-surface-elevated/90 p-0.5 text-[10.5px] font-semibold shadow-[var(--studio-inset-highlight)] transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        >
          <span
            className={`flex h-full items-center rounded-md px-2 transition-all ${
              locale !== "en-US"
                ? "bg-surface text-gold border border-gold/35 shadow-sm"
                : "border border-transparent text-text-muted"
            }`}
          >
            中
          </span>
          <span
            className={`flex h-full items-center rounded-md px-2 transition-all ${
              locale === "en-US"
                ? "bg-surface text-gold border border-gold/35 shadow-sm"
                : "border border-transparent text-text-muted"
            }`}
          >
            EN
          </span>
        </button>

        {/* 后台任务进度指示器 */}
        <TaskProgressPill />

        {/* 后端心跳状态胶囊 */}
        <div
          id="topbar-connection-status"
          className={`flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold tabular-nums ${
            !inTauri
              ? "border-border bg-surface-elevated/80 text-text-muted"
              : connected
                ? "border-emerald-500/25 bg-emerald-500/8 text-emerald-400"
                : "border-red-500/25 bg-red-500/8 text-red-400"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              !inTauri
                ? "bg-text-muted/60"
                : connected
                  ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]"
                  : "bg-red-400 shadow-[0_0_6px_rgba(248,113,113,0.7)]"
            }`}
          />
          <span className="hidden sm:inline">
            {!inTauri
              ? locale === "en-US"
                ? "Preview"
                : "预览模式"
              : connected
                ? t("topbar.connected", locale)
                : t("topbar.disconnected", locale)}
          </span>
        </div>

        {/* 设置快捷入口 */}
        <Link
          to="/settings"
          id="topbar-settings"
          aria-label={t("nav.settings", locale)}
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-surface-elevated/80 text-text-secondary transition-all duration-150 hover:border-border-strong hover:text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
          title={t("nav.settings", locale)}
        >
          <IconSettings size={14} />
        </Link>

        {/* Windows / Linux 无边框窗口原生控制簇 */}
        {inTauri && !isMac && (
          <div className="ml-1.5 flex items-center gap-1 border-l border-border/70 pl-2">
            <button
              type="button"
              aria-label="最小化窗口"
              onClick={() => void getCurrentWindow().minimize()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
            >
              <span className="h-[1.5px] w-2.5 bg-current" />
            </button>
            <button
              type="button"
              aria-label={isMaximized ? "还原窗口" : "最大化窗口"}
              onClick={() => void handleToggleMaximize()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
            >
              {isMaximized ? (
                <span className="relative block h-2.5 w-2.5">
                  <span className="absolute top-0 right-0 h-2 w-2 rounded-[1.5px] border-[1.5px] border-current" />
                  <span className="absolute bottom-0 left-0 h-2 w-2 rounded-[1.5px] border-[1.5px] border-current bg-surface" />
                </span>
              ) : (
                <span className="h-2.5 w-2.5 rounded-[2px] border-[1.5px] border-current" />
              )}
            </button>
            <button
              type="button"
              aria-label="关闭窗口"
              onClick={() => void getCurrentWindow().close()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-red-500/85 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/70"
            >
              <span className="text-xs leading-none">✕</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
