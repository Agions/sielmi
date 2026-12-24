import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useTaskStore } from "@sielmi/core";
import { exportIpc, type ProjectRecord } from "@sielmi/ipc";
import { toast } from "sonner";
import { useRenderActions } from "./useRenderActions";
import { showActionableError } from "../../utils/toast";

vi.mock("@sielmi/ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sielmi/ipc")>();
  return {
    ...actual,
    isTauri: vi.fn(() => false),
    exportIpc: {
      ...actual.exportIpc,
      renderVideo: vi.fn(),
      batchFission: vi.fn(),
      cancel: vi.fn().mockResolvedValue(true),
    },
    assetsIpc: {
      ...actual.assetsIpc,
      authorizePath: vi.fn().mockResolvedValue(undefined),
    },
  };
});

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("../../utils/toast", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../utils/toast")>();
  return {
    ...actual,
    showActionableError: vi.fn(),
  };
});

const mockProject: ProjectRecord = {
  path: "/tmp/demo.sielmi",
  project: {
    id: "proj-render-1",
    name: "测试工程",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    version: "1.4.0",
    settings: {
      resolution: "1080x1920",
      fps: 30,
      bitrate: "8000k",
      container: "mp4",
      codec: "libx264",
      four_strategy: "single",
    },
    media_files: [
      {
        path: "/tmp/video.mp4",
        duration_seconds: 30,
        resolution: "1080x1920",
        codec: "h264",
        file_size_bytes: 1024,
        import_time: "2026-01-01T00:00:00Z",
      },
    ],
    timeline: { tracks: [], duration_seconds: 0 },
    scripts: [],
    exports: [],
  },
} as unknown as ProjectRecord;

describe("useRenderActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTaskStore.setState({ tasks: {} });
  });

  it("calls exportIpc.cancel with jobId and shows info toast on CANCELLED without error toast", async () => {
    let rejectRender: ((err: unknown) => void) | null = null;
    vi.mocked(exportIpc.renderVideo).mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectRender = reject;
        }),
    );

    const { result } = renderHook(() =>
      useRenderActions({
        currentProject: mockProject,
        antiDupZoom: 1.0,
        enableAmbientBlur: true,
        subtitles: [],
        sceneCuts: [],
        bgmPath: null,
        bgmVolume: 0.2,
        enableAudioDucking: true,
        subtitleStyle: "cinematic" as never,
        buildDedupOptions: () => ({}) as never,
      }),
    );

    let renderPromise: Promise<void> | undefined;
    act(() => {
      renderPromise = result.current.handleRenderVideo("抖音 / TikTok (9:16)");
    });

    const runningTasks = Object.values(useTaskStore.getState().tasks);
    expect(runningTasks).toHaveLength(1);
    const jobId = runningTasks[0]!.id;

    await act(async () => {
      await result.current.handleCancelRender();
    });
    expect(exportIpc.cancel).toHaveBeenCalledWith(jobId);

    await act(async () => {
      rejectRender?.({
        kind: "cancelled",
        code: "cancelled",
        message: "CANCELLED: stopped",
      });
      await renderPromise;
    });

    expect(toast.info).toHaveBeenCalledWith("已取消");
    expect(showActionableError).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
