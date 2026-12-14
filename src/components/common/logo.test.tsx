import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SielmiLogo } from "./logo";

describe("SielmiLogo", () => {
  it("默认渲染 sielmi 纯徽标形态 (mark)", () => {
    render(<SielmiLogo size={40} />);
    const emblem = screen.getByLabelText("sielmi Emblem");
    expect(emblem).toBeInTheDocument();
    expect(emblem).toHaveAttribute("width", "40");
    expect(emblem).toHaveAttribute("height", "40");
  });

  it("渲染横版 sielmi 剧枢中英双标形态 (horizontal)", () => {
    render(<SielmiLogo variant="horizontal" size={36} />);
    const logo = screen.getByLabelText("sielmi 剧枢 Logo");
    expect(logo).toBeInTheDocument();
    expect(screen.getByText("sielmi")).toBeInTheDocument();
    expect(screen.getByText("剧枢")).toBeInTheDocument();
  });
});
