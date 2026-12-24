/**
 * sielmi v1.4.0 · 设置中心 · 系统环境与硬件加速配置区 (EnvironmentSection)
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import { useQuery } from "@tanstack/react-query";
import {
  detectIpc,
  type ConfigSnapshot,
  type HardwareAccelerationKind,
} from "@sielmi/ipc";
import {
  Badge,
  Button,
  Card,
  IconCpu,
  IconMoon,
  IconSun,
  Switch,
} from "@sielmi/ui";
import {
  useSettingsStore,
  useThemeStore,
  useUiStore,
  type Theme,
} from "@sielmi/core";
import { ToolchainManagerPanel } from "./tools";
import { logIgnored } from "../../utils/toast";

interface EnvironmentSectionProps {
  form: ConfigSnapshot;
  setForm: React.Dispatch<React.SetStateAction<ConfigSnapshot>>;
}

export function EnvironmentSection({ form, setForm }: EnvironmentSectionProps) {
  const locale = useSettingsStore((s) => s.locale);
  const setLocale = useSettingsStore((s) => s.setLocale);
  const currentTheme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  const activeTheme = (form.theme || currentTheme) as Theme;
  const activeLocale = (form.language || locale) as "zh-CN" | "en-US";

  // 探测系统支持的硬件加速编解码器 (统一通过 detectIpc 强类型调用)
  const { data: hwAccelerators } = useQuery<HardwareAccelerationKind[]>({
    queryKey: ["hardware-acceleration-probe"],
    queryFn: async () => {
      try {
        return await detectIpc.hardwareAcceleration();
      } catch (err) {
        logIgnored("env:hardwareAcceleration", err);
        return ["none"];
      }
    },
  });

  return (
    <div className="space-y-6">
      {/* 1. 视觉系统与界面语言（macOS 分组列表风格，左右严格对齐） */}
      <Card className="space-y-4">
        <div className="border-b border-border pb-3">
          <h3 className="text-sm font-bold text-text-primary">
            视觉系统与界面语言
          </h3>
          <p className="mt-0.5 text-[11px] text-text-secondary">
            自定义调色台沉浸式工作环境与本地化体验
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface-elevated/50 divide-y divide-border">
          {/* 外观主题 */}
          <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-bold text-text-primary">
                工作台外观主题
              </div>
              <p className="text-[11px] text-text-secondary">
                自定义暗黑调光室、浅色影棚或跟随系统外观
              </p>
            </div>

            <div
              role="group"
              aria-label="工作台外观主题"
              className="inline-grid shrink-0 grid-cols-3 gap-1 rounded-xl border border-border bg-bg p-1 shadow-[var(--studio-inset-highlight)]"
            >
              {[
                { id: "dark", label: "暗黑调色台", Icon: IconMoon },
                { id: "light", label: "明亮影棚", Icon: IconSun },
                { id: "system", label: "跟随系统", Icon: IconCpu },
              ].map(({ id, label, Icon }) => {
                const selected = activeTheme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setTheme(id as Theme);
                      setForm((f) => ({ ...f, theme: id }));
                    }}
                    className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold whitespace-nowrap transition-all ${
                      selected
                        ? "border-gold/40 bg-surface text-gold shadow-sm"
                        : "border-transparent text-text-secondary hover:bg-surface-muted hover:text-text-primary"
                    }`}
                  >
                    <Icon
                      size={13}
                      className={selected ? "text-gold" : "text-text-muted"}
                    />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 语言首选项 */}
          <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-bold text-text-primary">
                语言首选项 (Language)
              </div>
              <p className="text-[11px] text-text-secondary">
                切换界面显示语言，保存后立即生效
              </p>
            </div>

            <div
              role="group"
              aria-label="语言首选项"
              className="inline-grid shrink-0 grid-cols-2 gap-1 rounded-xl border border-border bg-bg p-1 shadow-[var(--studio-inset-highlight)]"
            >
              {[
                { id: "zh-CN", label: "简体中文", code: "中" },
                { id: "en-US", label: "English", code: "EN" },
              ].map((lang) => {
                const selected = activeLocale === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setLocale(lang.id as "zh-CN" | "en-US");
                      setForm((f) => ({ ...f, language: lang.id }));
                    }}
                    className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap transition-all ${
                      selected
                        ? "border-gold/40 bg-surface text-gold shadow-sm"
                        : "border-transparent text-text-secondary hover:bg-surface-muted hover:text-text-primary"
                    }`}
                  >
                    <span
                      className={`rounded px-1 py-0.2 font-mono text-[10px] font-bold ${
                        selected
                          ? "bg-gold-muted text-gold"
                          : "bg-surface-elevated text-text-muted"
                      }`}
                    >
                      {lang.code}
                    </span>
                    <span>{lang.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Card>

      {/* 2. 底层运行时与硬件加速（统一分组容器，消除嵌套不一致） */}
      <Card className="space-y-4">
        <div className="border-b border-border pb-3">
          <h3 className="text-sm font-bold text-text-primary">
            底层运行时与硬件加速
          </h3>
          <p className="mt-0.5 text-[11px] text-text-secondary">
            音视频高性能编解码状态与自动更新配置
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface-elevated/50 divide-y divide-border">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-bold text-text-primary">
                GPU 硬件加速编解码器 (Auto Hardware Acceleration)
              </div>
              <div className="text-[11px] text-text-secondary">
                当前系统已探测到的可用硬件编解码模块
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {hwAccelerators && hwAccelerators.length > 0 ? (
                hwAccelerators.map((hw) => (
                  <Badge key={hw} variant="emerald" size="md">
                    ⚡ {hw.toUpperCase()}
                  </Badge>
                ))
              ) : (
                <Badge variant="zinc">探测中...</Badge>
              )}
            </div>
          </div>

          <div className="px-4 py-3.5">
            <Switch
              label="启动时静默检查客户端新版本"
              description="当发现重大更新时自动在侧边栏呈现提示徽标"
              checked={form.auto_update}
              onChange={(checked) =>
                setForm((prev) => ({ ...prev, auto_update: checked }))
              }
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-bold text-text-primary">
                首次启动初始化向导
              </div>
              <div className="text-[11px] text-text-secondary">
                重新检查本地工具链（FFmpeg / Whisper）与默认大模型配置
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => useUiStore.getState().openFirstRunWizard()}
            >
              打开初始化向导
            </Button>
          </div>
        </div>
      </Card>

      {/* 3. AppData 托管工具链管理器 */}
      <ToolchainManagerPanel />
    </div>
  );
}
