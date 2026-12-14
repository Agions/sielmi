import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { EngineReadinessBar, evaluateEngineReadiness } from "./ready";
import { settingsIpc, toolchainIpc, type ConfigSnapshot } from "@sielmi/ipc";
import { useSettingsStore } from "@sielmi/core";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("@sielmi/ipc", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@sielmi/ipc");
  return {
    ...actual,
    settingsIpc: {
      get: vi.fn(),
    },
    toolchainIpc: {
      status: vi.fn(),
    },
  };
});

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const baseSnapshot: ConfigSnapshot = {
  theme: "dark",
  language: "zh-CN",
  llm_provider: "qwen",
  auto_update: true,
  first_run: false,
  llm_api_key: "sk-test-123",
  tts_provider: "edge",
};

const baseToolchain = {
  platform: "macos-arm64",
  toolsDir: "/tmp/tools",
  ffmpeg: { ready: true, managed: true, path: "/usr/bin/ffmpeg", version: "7.0" },
  ffprobe: { ready: true, managed: true, path: "/usr/bin/ffprobe", version: "7.0" },
  whisperCli: { ready: false, managed: false },
  whisperModel: { ready: false, managed: false },
  recommendedUrls: { ffmpeg: "", whisperCli: "", whisperModel: "" },
};

describe("evaluateEngineReadiness", () => {
  it("Ollama 本地模式无需 API Key 即可判定 LLM 就绪", () => {
    const res = evaluateEngineReadiness(
      { ...baseSnapshot, llm_provider: "ollama", llm_api_key: "" },
      true,
    );
    expect(res.llmReady).toBe(true);
    expect(res.ttsReady).toBe(true);
    expect(res.allReady).toBe(true);
  });

  it("缺少云端 LLM Key 或 FFmpeg 时准确标记未就绪", () => {
    const res = evaluateEngineReadiness(
      { ...baseSnapshot, llm_api_key: "", tts_provider: "elevenlabs", tts_api_key: "" },
      false,
    );
    expect(res.llmReady).toBe(false);
    expect(res.ttsReady).toBe(false);
    expect(res.ffmpegReady).toBe(false);
    expect(res.allReady).toBe(false);
  });
});

describe("EngineReadinessBar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSettingsStore.getState().setLocale("zh-CN");
  });

  it("三项引擎全部就绪时展示就绪态，且紧凑模式自动隐藏", async () => {
    vi.mocked(settingsIpc.get).mockResolvedValue(baseSnapshot);
    vi.mocked(toolchainIpc.status).mockResolvedValue(baseToolchain);

    renderWithQuery(<EngineReadinessBar />);
    await waitFor(() => {
      expect(screen.getByText("生产引擎已全面就绪")).toBeInTheDocument();
    });

    const { container } = renderWithQuery(<EngineReadinessBar compact />);
    await waitFor(() => {
      expect(container.textContent).toBe("");
    });
  });

  it("存在未就绪项时展示告警并支持一键前往引擎配置与重新检测", async () => {
    vi.mocked(settingsIpc.get).mockResolvedValue({
      ...baseSnapshot,
      llm_api_key: "",
    });
    vi.mocked(toolchainIpc.status).mockResolvedValue({
      ...baseToolchain,
      ffmpeg: { ready: false, managed: false },
    });

    renderWithQuery(<EngineReadinessBar />);
    await waitFor(() => {
      expect(
        screen.getByText("运行 6-Agent 前请完成以下引擎配置"),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("前往引擎配置"));
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/settings" });

    fireEvent.click(screen.getByText("重检"));
    expect(settingsIpc.get).toHaveBeenCalledTimes(2);
  });

  it("紧凑模式在未就绪时展示单行告警并支持点击配置", async () => {
    vi.mocked(settingsIpc.get).mockResolvedValue({
      ...baseSnapshot,
      llm_api_key: "",
    });
    vi.mocked(toolchainIpc.status).mockResolvedValue(baseToolchain);

    renderWithQuery(<EngineReadinessBar compact />);
    await waitFor(() => {
      expect(screen.getByText("引擎前置依赖未就绪：")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("一键前往配置"));
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/settings" });
  });
});
