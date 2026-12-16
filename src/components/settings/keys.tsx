/**
 * sielmi v1.3.0 · 设置中心 · 全局与工作台快捷键表 (KeybindingsSection)
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import { Card } from "@sielmi/ui";

export function KeybindingsSection() {
  const SHORTCUTS = [
    { key: "Space", desc: "监看台播放 / 暂停切换", scope: "创作工作台" },
    { key: "⌘ / Ctrl + S", desc: "立即保存当前工程或设置", scope: "工作台 / 设置" },
    { key: "⌘ / Ctrl + Z", desc: "事务级撤销 (Undo)", scope: "创作工作台" },
    { key: "⇧ + ⌘ / Ctrl + Z", desc: "事务级重做 (Redo)", scope: "创作工作台" },
    { key: "⌘ / Ctrl + K", desc: "唤起全局智能命令面板", scope: "全局" },
    { key: "Esc", desc: "关闭当前弹窗或命令面板", scope: "全局" },
  ];

  return (
    <Card className="space-y-4">
      <div className="border-b border-border pb-3">
        <h3 className="text-sm font-bold text-text-primary">
          全局生产力快捷键字典
        </h3>
        <p className="text-[11px] text-text-secondary">
          当前已实装并生效的原生快捷键映射（所见即所得）
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {SHORTCUTS.map((item) => (
          <div
            key={item.key}
            className="flex items-center justify-between rounded-xl border border-border bg-surface-elevated p-3"
          >
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-text-primary">
                {item.desc}
              </div>
              <div className="text-[10px] text-text-secondary">
                {item.scope}
              </div>
            </div>
            <kbd className="rounded-lg border border-border-strong bg-surface px-2.5 py-1 font-mono text-xs font-bold text-gold shadow-inner">
              {item.key}
            </kbd>
          </div>
        ))}
      </div>
    </Card>
  );
}
