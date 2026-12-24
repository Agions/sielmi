import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { useUiStore } from "@sielmi/core";
import { settingsIpc } from "@sielmi/ipc";
import { AppShell } from "./shell";

let mockPathname = "/prod";
let shouldOutletThrow = false;

vi.mock("@tanstack/react-router", () => ({
  Outlet: () => {
    if (shouldOutletThrow) {
      throw new Error("Simulated route crash");
    }
    return <div data-testid="mock-outlet">Workspace Outlet</div>;
  },
  useRouterState: () => ({ location: { pathname: mockPathname } }),
  useLocation: () => ({ pathname: mockPathname }),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

vi.mock("./top", () => ({
  TopBar: () => <header data-testid="mock-topbar">TopBar</header>,
}));

vi.mock("./side", () => ({
  Sidebar: ({ currentPath }: { currentPath: string }) => (
    <aside data-testid="mock-sidebar">{currentPath}</aside>
  ),
}));

vi.mock("./cmd", () => ({
  CommandPalette: () => <div data-testid="mock-cmdk" />,
}));

vi.mock("@hooks/update", () => ({
  useUpdate: () => ({
    silentCheck: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock("@sielmi/ipc", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@sielmi/ipc");
  return {
    ...actual,
    settingsIpc: {
      ...((actual.settingsIpc as object) || {}),
      get: vi.fn(),
      set: vi.fn().mockResolvedValue(undefined),
    },
    toolchainIpc: {
      status: vi.fn().mockResolvedValue({
        platform: "macos-arm64",
        toolsDir: "/tmp/tools",
        ffmpeg: {
          ready: false,
          managed: false,
          path: null,
          version: null,
          sizeBytes: null,
        },
        ffprobe: {
          ready: false,
          managed: false,
          path: null,
          version: null,
          sizeBytes: null,
        },
        whisperCli: {
          ready: false,
          managed: false,
          path: null,
          version: null,
          sizeBytes: null,
        },
        whisperModel: {
          ready: false,
          managed: false,
          path: null,
          version: null,
          sizeBytes: null,
        },
        recommendedUrls: {
          ffmpeg: "https://evermeet.cx/ffmpeg/getrelease/zip",
          whisperCli: "https://github.com/ggml-org/whisper.cpp/releases/latest",
          whisperModel:
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
        },
      }),
    },
  };
});

describe("AppShell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = "/prod";
    shouldOutletThrow = false;
    useUiStore.setState({ firstRunWizardOpen: false });
  });

  it("冷启动配置 first_run=true 时自动拉起 FirstRunWizard", async () => {
    vi.mocked(settingsIpc.get).mockResolvedValue({
      theme: "dark",
      language: "zh-CN",
      llm_provider: "open-ai",
      auto_update: true,
      first_run: true,
      llm_api_key: null,
      llm_base_url: null,
      llm_model: null,
      tts_provider: "edge",
      tts_api_key: null,
      tts_base_url: null,
      tts_voice: null,
      tts_model: null,
      tts_ref_audio_path: null,
      tts_prompt_text: null,
      agent_model_matrix: null,
      asr_provider: "auto",
      asr_whisper_cli_path: null,
      asr_whisper_model_path: null,
      asr_api_base_url: null,
      asr_api_model: null,
      asr_api_key: null,
      asr_language: "zh",
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <AppShell />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("mock-outlet")).toBeInTheDocument();

    await waitFor(() => {
      expect(useUiStore.getState().firstRunWizardOpen).toBe(true);
      expect(screen.getByText("欢迎使用 sielmi 叙 Studio")).toBeInTheDocument();
    });
  });

  it("内容区抛错时保留 TopBar，且路由 pathname 变化后自动复位 ErrorBoundary", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(settingsIpc.get).mockResolvedValue(null as never);
    shouldOutletThrow = true;

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <AppShell />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("mock-topbar")).toBeInTheDocument();
    expect(screen.getByText("页面运行时发生异常")).toBeInTheDocument();

    shouldOutletThrow = false;
    mockPathname = "/assets";
    rerender(
      <QueryClientProvider client={qc}>
        <AppShell />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("mock-outlet")).toBeInTheDocument();
    errSpy.mockRestore();
  });
});
