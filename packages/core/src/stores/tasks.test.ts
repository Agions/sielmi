import { beforeEach, describe, expect, it } from "vitest";
import { selectAnyRunning, selectRunningTasks, useTaskStore } from "./tasks";

describe("useTaskStore", () => {
  beforeEach(() => {
    useTaskStore.setState({ tasks: {} });
  });

  it("tracks start, progress, finish, fail, cancel, and clearFinished", () => {
    const store = useTaskStore.getState();
    expect(selectAnyRunning(useTaskStore.getState())).toBe(false);

    store.start({
      id: "job-1",
      kind: "render",
      projectId: "proj-1",
      label: "压制中",
      percent: 10,
    });
    expect(selectAnyRunning(useTaskStore.getState())).toBe(true);
    expect(selectRunningTasks(useTaskStore.getState())).toHaveLength(1);

    store.progress("job-1", 65, "压制 65%");
    expect(useTaskStore.getState().tasks["job-1"]?.percent).toBe(65);
    expect(useTaskStore.getState().tasks["job-1"]?.label).toBe("压制 65%");

    store.finish("job-1");
    expect(useTaskStore.getState().tasks["job-1"]?.status).toBe("done");
    expect(useTaskStore.getState().tasks["job-1"]?.percent).toBe(100);
    expect(selectAnyRunning(useTaskStore.getState())).toBe(false);

    store.start({ id: "job-2", kind: "fission", label: "裂变" });
    store.fail("job-2", "FFmpeg 异常");
    expect(useTaskStore.getState().tasks["job-2"]?.status).toBe("failed");
    expect(useTaskStore.getState().tasks["job-2"]?.error).toBe("FFmpeg 异常");

    store.start({ id: "job-3", kind: "agent", label: "Agent" });
    store.cancel("job-3");
    expect(useTaskStore.getState().tasks["job-3"]?.status).toBe("cancelled");

    store.start({ id: "job-4", kind: "render", label: "运行中" });
    store.clearFinished();
    const remaining = Object.keys(useTaskStore.getState().tasks);
    expect(remaining).toEqual(["job-4"]);
  });
});
