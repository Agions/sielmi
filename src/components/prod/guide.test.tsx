import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useSettingsStore, useWorkshopStore } from "@sielmi/core";
import { StudioFlowGuide, deriveNextFlowAction } from "./guide";

describe("deriveNextFlowAction", () => {
  it("按断点 -> 运行中 -> 导入 -> 剧本 -> 配音 -> 导出优先级判定下一步动作", () => {
    expect(
      deriveNextFlowAction({
        hasUploadedVideo: false,
        hasScript: false,
        hasVoice: false,
        isAgentRunning: false,
        hasBreakpoint: true,
      }),
    ).toBe("breakpoint");

    expect(
      deriveNextFlowAction({
        hasUploadedVideo: true,
        hasScript: false,
        hasVoice: false,
        isAgentRunning: true,
        hasBreakpoint: false,
      }),
    ).toBe("running");

    expect(
      deriveNextFlowAction({
        hasUploadedVideo: false,
        hasScript: false,
        hasVoice: false,
        isAgentRunning: false,
        hasBreakpoint: false,
      }),
    ).toBe("import");

    expect(
      deriveNextFlowAction({
        hasUploadedVideo: true,
        hasScript: false,
        hasVoice: false,
        isAgentRunning: false,
        hasBreakpoint: false,
      }),
    ).toBe("agent");

    expect(
      deriveNextFlowAction({
        hasUploadedVideo: true,
        hasScript: true,
        hasVoice: false,
        isAgentRunning: false,
        hasBreakpoint: false,
      }),
    ).toBe("voice");

    expect(
      deriveNextFlowAction({
        hasUploadedVideo: true,
        hasScript: true,
        hasVoice: true,
        isAgentRunning: false,
        hasBreakpoint: false,
      }),
    ).toBe("export");
  });
});

describe("StudioFlowGuide", () => {
  beforeEach(() => {
    useSettingsStore.getState().setLocale("zh-CN");
    useWorkshopStore.setState({
      activeWorkshop: "assets",
      activeTab: "agent",
      scriptText: "",
      voiceAudioPath: null,
    });
  });

  it("未导入素材时突出「下一步：导入原片素材」并触发回调", () => {
    const onImportVideo = vi.fn();
    render(
      <StudioFlowGuide
        hasUploadedVideo={false}
        isAgentRunning={false}
        hasBreakpoint={false}
        onImportVideo={onImportVideo}
        onStartAgent={vi.fn()}
      />,
    );

    const btn = screen.getByText("下一步：导入原片素材");
    fireEvent.click(btn);
    expect(onImportVideo).toHaveBeenCalledTimes(1);
  });

  it("已导入素材但未生成剧本时突出「下一步：启动 6-Agent 创作」", () => {
    const onStartAgent = vi.fn();
    render(
      <StudioFlowGuide
        hasUploadedVideo={true}
        isAgentRunning={false}
        hasBreakpoint={false}
        onImportVideo={vi.fn()}
        onStartAgent={onStartAgent}
      />,
    );

    fireEvent.click(screen.getByText("下一步：启动 6-Agent 创作"));
    expect(onStartAgent).toHaveBeenCalledTimes(1);
  });

  it("已生成剧本但未合成配音时引导跳转 W3 配音工坊", () => {
    useWorkshopStore.setState({ scriptText: "第一人称高能解说文案" });
    const onFocusInspector = vi.fn();

    render(
      <StudioFlowGuide
        hasUploadedVideo={true}
        isAgentRunning={false}
        hasBreakpoint={false}
        onImportVideo={vi.fn()}
        onStartAgent={vi.fn()}
        onFocusInspector={onFocusInspector}
      />,
    );

    fireEvent.click(screen.getByText("下一步：前往 W3 合成配音"));
    expect(useWorkshopStore.getState().activeWorkshop).toBe("timeline");
    expect(useWorkshopStore.getState().activeTab).toBe("voice");
    expect(onFocusInspector).toHaveBeenCalledTimes(1);
  });

  it("剧本与配音全部就绪时引导前往 W4 导出，并支持断点审批与运行态提示", () => {
    useWorkshopStore.setState({
      scriptText: "完整剧本",
      voiceAudioPath: "/tmp/voice.wav",
    });

    const { rerender } = render(
      <StudioFlowGuide
        hasUploadedVideo={true}
        isAgentRunning={false}
        hasBreakpoint={false}
        onImportVideo={vi.fn()}
        onStartAgent={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText("已就绪：前往 W4 导出草稿"));
    expect(useWorkshopStore.getState().activeWorkshop).toBe("export");
    expect(useWorkshopStore.getState().activeTab).toBe("export");

    rerender(
      <StudioFlowGuide
        hasUploadedVideo={true}
        isAgentRunning={false}
        hasBreakpoint={true}
        onImportVideo={vi.fn()}
        onStartAgent={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("待人工审批 · 前往放行"));
    expect(useWorkshopStore.getState().activeTab).toBe("agent");

    rerender(
      <StudioFlowGuide
        hasUploadedVideo={true}
        isAgentRunning={true}
        hasBreakpoint={false}
        onImportVideo={vi.fn()}
        onStartAgent={vi.fn()}
      />,
    );
    expect(screen.getByText("6-Agent 正在协同执行…")).toBeInTheDocument();
  });
});
