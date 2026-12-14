/**
 * sielmi v1.3.0 · 可操作错误提示工具 (Actionable Error Toast)
 *
 * 自动识别常见环境与凭证异常（API Key 401/403、FFmpeg 缺失等），
 * 在 toast.error 中直接附带「前往引擎设置」或「立即重试」操作按钮，缩短排障闭环。
 */

import { toast } from "sonner";
import { getErrorMessage } from "@sielmi/utils";

export const NAVIGATE_EVENT = "sielmi:navigate";

export function dispatchAppNavigate(to: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<string>(NAVIGATE_EVENT, { detail: to }));
  }
}

const AUTH_ERROR_RE =
  /401|403|api[_ -]?key|unauthorized|invalid_api_key|authentication|密钥|未配置|llm error|quota|balance/i;
const TOOLCHAIN_ERROR_RE =
  /ffmpeg|ffprobe|whisper|no such file|not found|未安装|工具链/i;

export interface ActionableErrorOptions {
  fallbackDescription?: string;
  onRetry?: () => void;
}

export function showActionableError(
  title: string,
  err: unknown,
  options?: ActionableErrorOptions,
) {
  const raw = typeof err === "string" ? err : getErrorMessage(err);
  const compactMsg = raw.length > 160 ? `${raw.slice(0, 160)}…` : raw;

  if (AUTH_ERROR_RE.test(raw)) {
    toast.error(title, {
      description: compactMsg || options?.fallbackDescription || "请检查大模型 API Key 与服务商配置",
      action: {
        label: "前往引擎设置",
        onClick: () => dispatchAppNavigate("/settings"),
      },
    });
    return;
  }

  if (TOOLCHAIN_ERROR_RE.test(raw)) {
    toast.error(title, {
      description: compactMsg || options?.fallbackDescription || "请先在设置中心安装或指定 FFmpeg 工具链",
      action: {
        label: "去配置工具链",
        onClick: () => dispatchAppNavigate("/settings"),
      },
    });
    return;
  }

  if (options?.onRetry) {
    toast.error(title, {
      description: compactMsg || options.fallbackDescription,
      action: {
        label: "立即重试",
        onClick: options.onRetry,
      },
    });
    return;
  }

  toast.error(title, {
    description: compactMsg || options?.fallbackDescription,
  });
}
