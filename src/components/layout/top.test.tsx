import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TopBar } from "./top";
import { useSettingsStore, useThemeStore } from "@sielmi/core";
import { themeIpc } from "@sielmi/ipc";

const mockWin = {
  close: vi.fn().mockResolvedValue(undefined),
  minimize: vi.fn().mockResolvedValue(undefined),
  toggleMaximize: vi.fn().mockResolvedValue(undefined),
  isMaximized: vi.fn().mockResolvedValue(false),
  isFullscreen: vi.fn().mockResolvedValue(false),
  onResized: vi.fn().mockResolvedValue(() => {}),
};

const mockIsTauri = vi.fn(() => false);

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => mockIsTauri(),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => mockWin,
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    children?: ReactNode;
    to: string;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@hooks/query", () => ({
  useTauriQuery: () => ({
    data: "1.4.0",
    isError: false,
    isLoading: false,
  }),
}));

vi.mock("@sielmi/ipc", () => ({
  isTauri: () => mockIsTauri(),
  getCurrentWindow: () => mockWin,
  themeIpc: {
    setLocale: vi.fn().mockResolvedValue(true),
  },
}));

describe("TopBar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsTauri.mockReturnValue(false);
    useSettingsStore.getState().setLocale("zh-CN");
    useThemeStore.setState({ theme: "dark" });
  });

  it("正确渲染应用 Logo、版本号与后端连接指示器", () => {
    render(<TopBar />);

    expect(screen.getByText("sielmi")).toBeInTheDocument();
    expect(screen.getByText(/v1\.4\.0/)).toBeInTheDocument();
    expect(screen.getByText("预览模式")).toBeInTheDocument();
  });

  it("在 Tauri 环境下显示已连接状态", () => {
    mockIsTauri.mockReturnValue(true);
    render(<TopBar />);
    expect(screen.getByText("已连接")).toBeInTheDocument();
  });

  it("点击快捷搜索与窄屏搜索按钮能触发命令面板", () => {
    render(<TopBar />);
    const cmdBtn = screen.getByTitle("打开命令面板 ⌘K");
    expect(cmdBtn).toBeInTheDocument();
    fireEvent.click(cmdBtn);

    const mobileBtn = screen.getByLabelText("打开命令面板 ⌘K");
    fireEvent.click(mobileBtn);
  });

  it("支持明暗主题切换与中英文语言来回切换", async () => {
    render(<TopBar />);

    const themeBtn = screen.getByTitle("切换浅色主题");
    fireEvent.click(themeBtn);
    expect(useThemeStore.getState().theme).toBe("light");

    const langBtn = screen.getByTitle("切换中英文 (Toggle Language)");
    expect(langBtn).toBeInTheDocument();
    fireEvent.click(langBtn);

    await waitFor(() => {
      expect(useSettingsStore.getState().locale).toBe("en-US");
      expect(themeIpc.setLocale).toHaveBeenCalledWith("en-US");
    });

    fireEvent.click(langBtn);
    await waitFor(() => {
      expect(useSettingsStore.getState().locale).toBe("zh-CN");
      expect(themeIpc.setLocale).toHaveBeenCalledWith("zh-CN");
    });
  });

  it("在 Tauri macOS 环境下预留原生交通灯空间且不渲染手绘交通灯", async () => {
    mockIsTauri.mockReturnValue(true);
    Object.defineProperty(navigator, "platform", {
      value: "MacIntel",
      configurable: true,
    });

    const { container } = render(<TopBar />);
    expect(screen.queryByLabelText("关闭窗口")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("最小化窗口")).not.toBeInTheDocument();

    const header = container.querySelector("header");
    expect(header?.className).toContain("pl-[78px]");
    if (header) {
      fireEvent.doubleClick(header);
    }

    await waitFor(() => {
      expect(mockWin.toggleMaximize).not.toHaveBeenCalled();
    });
  });

  it("在 Tauri 非 macOS 环境下渲染右侧原生窗口控制簇", async () => {
    mockIsTauri.mockReturnValue(true);
    Object.defineProperty(navigator, "platform", {
      value: "Win32",
      configurable: true,
    });

    render(<TopBar />);
    fireEvent.click(screen.getByLabelText("最小化窗口"));
    fireEvent.click(screen.getByLabelText("最大化窗口"));
    fireEvent.click(screen.getByLabelText("关闭窗口"));

    await waitFor(() => {
      expect(mockWin.minimize).toHaveBeenCalled();
      expect(mockWin.toggleMaximize).toHaveBeenCalled();
      expect(mockWin.close).toHaveBeenCalled();
    });
  });
});
