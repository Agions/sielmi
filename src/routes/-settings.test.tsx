import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { DEFAULT_CONFIG_SNAPSHOT, useGuardStore } from "@sielmi/core";
import { settingsIpc, type ConfigSnapshot } from "@sielmi/ipc";
import { Route } from "./settings";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
  };
});

vi.mock("@sielmi/ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sielmi/ipc")>();
  return {
    ...actual,
    settingsIpc: {
      ...actual.settingsIpc,
      get: vi.fn(),
      set: vi.fn().mockResolvedValue(undefined),
    },
  };
});

vi.mock("@components/settings/llm", () => ({
  LlmProvidersSection: ({
    form,
    setForm,
  }: {
    form: ConfigSnapshot;
    setForm: React.Dispatch<React.SetStateAction<ConfigSnapshot>>;
  }) => (
    <div>
      <span data-testid="llm-model">{form.llm_model ?? ""}</span>
      <button
        type="button"
        onClick={() =>
          setForm((prev) => ({ ...prev, llm_model: "edited-model" }))
        }
      >
        编辑模型
      </button>
    </div>
  ),
}));

const SettingsComponent = Route.options.component!;

function renderSettings(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <Suspense fallback={null}>
        <SettingsComponent />
      </Suspense>
    </QueryClientProvider>,
  );
}

describe("SettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGuardStore.getState().clearAll();
  });

  it("表单处于未保存(dirty)状态时，后台 refetch 不会覆盖用户编辑", async () => {
    vi.mocked(settingsIpc.get).mockResolvedValue({
      ...DEFAULT_CONFIG_SNAPSHOT,
      llm_model: "initial-model",
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    await act(async () => {
      renderSettings(qc);
    });

    const modelEl = await screen.findByText(
      "initial-model",
      {},
      { timeout: 3000 },
    );
    expect(modelEl).toHaveTextContent("initial-model");

    fireEvent.click(screen.getByText("编辑模型"));
    expect(screen.getByTestId("llm-model")).toHaveTextContent("edited-model");
    expect(useGuardStore.getState().dirtySources.settings).toBe("设置未保存");

    vi.mocked(settingsIpc.get).mockResolvedValueOnce({
      ...DEFAULT_CONFIG_SNAPSHOT,
      llm_model: "refetched-model",
    });
    await qc.refetchQueries({ queryKey: ["settings-snapshot"] });

    expect(screen.getByTestId("llm-model")).toHaveTextContent("edited-model");
  });

  it("settingsIpc.get 报错时展示错误与重试按钮，并禁用保存以防覆盖配置", async () => {
    vi.mocked(settingsIpc.get).mockRejectedValueOnce(new Error("读取失败"));

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    await act(async () => {
      renderSettings(qc);
    });

    await waitFor(() => {
      expect(screen.getByText("读取配置失败")).toBeInTheDocument();
    });

    const saveBtn = screen.getByRole("button", { name: /保存全局配置/ });
    expect(saveBtn).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "重新加载" }),
    ).toBeInTheDocument();
  });
});
