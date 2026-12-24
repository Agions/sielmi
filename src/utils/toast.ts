/**
 * sielmi · 可操作错误提示工具 (Actionable Error Toast)
 *
 * 自动识别常见环境与凭证异常（API Key 401/403、FFmpeg 缺失、可重试 I/O/LLM/TTS/FFmpeg 错误等），
 * 在错误提示中直接附带「前往引擎设置」「去配置工具链」或「立即重试」操作按钮，并对敏感信息脱敏。
 */

import { toast } from "sonner";
import {
  asSielmiError,
  ERROR_CATEGORY,
  RETRYABLE,
  safeMessage,
} from "@sielmi/ipc";
import { getErrorMessage } from "@sielmi/utils";

export const NAVIGATE_EVENT = "sielmi:navigate";

export function dispatchAppNavigate(to: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<string>(NAVIGATE_EVENT, { detail: to }),
    );
  }
}

export function isCancelledError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === "object") {
    if (
      "kind" in err &&
      String((err as { kind?: unknown }).kind).toLowerCase() === "cancelled"
    ) {
      return true;
    }
    if (
      "code" in err &&
      String((err as { code?: unknown }).code).toUpperCase() === "CANCELLED"
    ) {
      return true;
    }
  }
  const msg = typeof err === "string" ? err : getErrorMessage(err);
  return /\bCANCELLED\b/i.test(msg);
}

export function logIgnored(scope: string, err: unknown) {
  console.warn(`[sielmi:${scope}]`, err);
}

const AUTH_ERROR_RE =
  /401|403|api[_ -]?key|unauthorized|invalid_api_key|authentication|密钥|未配置|llm error|quota|balance/i;
const TOOLCHAIN_ERROR_RE =
  /ffmpeg|ffprobe|whisper|no such file|not found|未安装|工具链/i;

export interface ActionableErrorOptions {
  fallbackDescription?: string;
  onRetry?: () => void;
  id?: string | number;
}

export function showActionableError(
  title: string,
  err?: unknown,
  options?: ActionableErrorOptions,
) {
  if (err !== undefined && isCancelledError(err)) {
    return;
  }

  const hasIpcHelpers =
    typeof asSielmiError === "function" &&
    typeof safeMessage === "function" &&
    Boolean(ERROR_CATEGORY) &&
    Boolean(RETRYABLE);

  const sielmiErr =
    err !== undefined && hasIpcHelpers ? asSielmiError(err) : null;
  const raw =
    err === undefined
      ? ""
      : typeof err === "string"
        ? err
        : sielmiErr
          ? safeMessage(sielmiErr)
          : getErrorMessage(err);
  const compactMsg = raw.length > 160 ? `${raw.slice(0, 160)}…` : raw;
  const toastOpts = options?.id !== undefined ? { id: options.id } : undefined;

  if (AUTH_ERROR_RE.test(raw)) {
    toast.error(title, {
      ...toastOpts,
      description:
        compactMsg ||
        options?.fallbackDescription ||
        "请检查大模型 API Key 与服务商配置",
      action: {
        label: "前往引擎设置",
        onClick: () => dispatchAppNavigate("/settings"),
      },
    });
    return;
  }

  if (TOOLCHAIN_ERROR_RE.test(raw)) {
    toast.error(title, {
      ...toastOpts,
      description:
        compactMsg ||
        options?.fallbackDescription ||
        "请先在设置中心安装或指定 FFmpeg 工具链",
      action: {
        label: "去配置工具链",
        onClick: () => dispatchAppNavigate("/settings"),
      },
    });
    return;
  }

  const isRetryableCategory = sielmiErr
    ? RETRYABLE[ERROR_CATEGORY[sielmiErr.kind]]
    : false;

  if (options?.onRetry) {
    toast.error(title, {
      ...toastOpts,
      description: compactMsg || options.fallbackDescription,
      action: {
        label: "立即重试",
        onClick: options.onRetry,
      },
    });
    return;
  }

  toast.error(title, {
    ...toastOpts,
    description:
      compactMsg ||
      options?.fallbackDescription ||
      (isRetryableCategory ? "瞬时异常，请稍后重试" : undefined),
  });
}
