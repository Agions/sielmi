import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { usePlaybackStore, useSaveRegistry, useUiStore } from "@sielmi/core";
import { isTauri, projectIpc, type ProjectRecord } from "@sielmi/ipc";
import { shortcutActions, useGlobalShortcuts } from "./shortcuts";
import { useSessionShortcuts } from "./session/useSessionShortcuts";
import { queryClient } from "../utils/client";
import { showActionableError } from "../utils/toast";

vi.mock("@sielmi/ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sielmi/ipc")>();
  return {
    ...actual,
    isTauri: vi.fn(() => false),
    projectIpc: {
      ...actual.projectIpc,
      createBlank: vi.fn(),
    },
  };
});

vi.mock("../utils/toast", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../utils/toast")>();
  return {
    ...actual,
    showActionableError: vi.fn(),
  };
});

describe("shortcuts & registries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.setState({ commandPaletteOpen: false });
    usePlaybackStore.setState({ isPlaying: false });
    useSaveRegistry.setState({ entries: [] });
    queryClient.clear();
  });

  it("useSaveRegistry calls the latest registered handler and supports unregister", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const unsub1 = useSaveRegistry.getState().register(first);
    const unsub2 = useSaveRegistry.getState().register(second);

    await useSaveRegistry.getState().triggerSave();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();

    unsub2();
    await useSaveRegistry.getState().triggerSave();
    expect(first).toHaveBeenCalledTimes(1);

    unsub1();
    const ran = await useSaveRegistry.getState().triggerSave();
    expect(ran).toBe(false);
  });

  it("Space in useSessionShortcuts is ignored on interactive elements and open modals", () => {
    renderHook(() =>
      useSessionShortcuts({
        saveProject: vi.fn().mockResolvedValue(undefined),
        undoProject: vi.fn().mockResolvedValue(undefined),
        redoProject: vi.fn().mockResolvedValue(undefined),
      }),
    );

    const input = document.createElement("input");
    const button = document.createElement("button");
    const slider = document.createElement("div");
    slider.setAttribute("role", "slider");
    const checkbox = document.createElement("div");
    checkbox.setAttribute("role", "checkbox");
    document.body.append(input, button, slider, checkbox);

    for (const el of [input, button, slider, checkbox]) {
      el.focus();
      el.dispatchEvent(
        new KeyboardEvent("keydown", { code: "Space", bubbles: true }),
      );
      expect(usePlaybackStore.getState().isPlaying).toBe(false);
    }

    const modal = document.createElement("div");
    modal.setAttribute("aria-modal", "true");
    document.body.append(modal);
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { code: "Space", bubbles: true }),
    );
    expect(usePlaybackStore.getState().isPlaying).toBe(false);

    modal.remove();
    input.remove();
    button.remove();
    slider.remove();
    checkbox.remove();

    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { code: "Space", bubbles: true }),
    );
    expect(usePlaybackStore.getState().isPlaying).toBe(true);
  });

  it("DOM ⌘K handler is inactive in mac-Tauri mode", () => {
    vi.mocked(isTauri).mockReturnValue(true);
    Object.defineProperty(navigator, "platform", {
      value: "MacIntel",
      configurable: true,
    });

    const navigate = vi.fn();
    renderHook(() => useGlobalShortcuts(navigate));

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }),
    );
    expect(useUiStore.getState().commandPaletteOpen).toBe(false);
  });

  it("shortcutActions.newProject deduplicates rapid double calls, updates query cache, and routes errors", async () => {
    const rec = {
      path: "/tmp/blank.sielmi",
      project: {
        id: "proj-new",
        name: "空白工程",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
        version: "1.4.0",
        settings: {},
        media_files: [],
        timeline: { tracks: [], duration_seconds: 0 },
        scripts: [],
        exports: [],
      },
    } as unknown as ProjectRecord;
    let resolveCreate: ((v: ProjectRecord) => void) | undefined;
    vi.mocked(projectIpc.createBlank).mockImplementation(
      () =>
        new Promise<ProjectRecord>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const navigate = vi.fn().mockResolvedValue(undefined);
    const p1 = shortcutActions.newProject(navigate);
    const p2 = shortcutActions.newProject(navigate);

    expect(projectIpc.createBlank).toHaveBeenCalledTimes(1);
    if (resolveCreate) resolveCreate(rec);
    await Promise.all([p1, p2]);

    expect(queryClient.getQueryData(["current-project"])).toEqual(rec);
    expect(navigate).toHaveBeenCalledWith({ to: "/prod" });

    vi.mocked(projectIpc.createBlank).mockRejectedValueOnce(
      new Error("磁盘满"),
    );
    await shortcutActions.newProject(navigate);
    expect(showActionableError).toHaveBeenCalledWith(
      "新建工程失败",
      expect.any(Error),
    );
  });
});
