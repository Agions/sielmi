import { describe, it, expect, vi, beforeEach } from "vitest";
import { toast } from "sonner";
import {
  NAVIGATE_EVENT,
  dispatchAppNavigate,
  showActionableError,
} from "./toast";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
  },
}));

describe("showActionableError", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("识别 401/API Key 异常并附带「前往引擎设置」操作按钮", () => {
    const listener = vi.fn();
    window.addEventListener(NAVIGATE_EVENT, listener);

    showActionableError("剧本文案生成失败", new Error("HTTP 401 invalid_api_key"));

    expect(toast.error).toHaveBeenCalledWith(
      "剧本文案生成失败",
      expect.objectContaining({
        action: expect.objectContaining({ label: "前往引擎设置" }),
      }),
    );

    const call = vi.mocked(toast.error).mock.calls[0]?.[1] as {
      action?: { onClick: () => void };
    };
    call?.action?.onClick();
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(NAVIGATE_EVENT, listener);
  });

  it("识别 FFmpeg 工具链异常并附带「去配置工具链」操作按钮", () => {
    showActionableError("视频压制渲染失败", "ffmpeg binary not found");

    expect(toast.error).toHaveBeenCalledWith(
      "视频压制渲染失败",
      expect.objectContaining({
        action: expect.objectContaining({ label: "去配置工具链" }),
      }),
    );
  });

  it("普通异常支持透传「立即重试」回调", () => {
    const onRetry = vi.fn();
    showActionableError("网络超时", new Error("connection reset"), { onRetry });

    const call = vi.mocked(toast.error).mock.calls[0]?.[1] as {
      action?: { label: string; onClick: () => void };
    };
    expect(call?.action?.label).toBe("立即重试");
    call?.action?.onClick();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("dispatchAppNavigate 派发携带目标路由的自定义事件", () => {
    let target = "";
    const handler = (e: Event) => {
      target = (e as CustomEvent<string>).detail;
    };
    window.addEventListener(NAVIGATE_EVENT, handler);
    dispatchAppNavigate("/settings");
    expect(target).toBe("/settings");
    window.removeEventListener(NAVIGATE_EVENT, handler);
  });
});
