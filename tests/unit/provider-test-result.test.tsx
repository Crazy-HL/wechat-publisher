import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProviderTestResultCard } from "@/app/settings/provider-test-result";

const pngDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nK0AAAAASUVORK5CYII=";

describe("ProviderTestResultCard", () => {
  it("renders the actual text reply, model, and latency as a polite status", () => {
    render(
      <ProviderTestResultCard
        result={{
          ok: true,
          kind: "text",
          model: "actual-text-model",
          latencyMs: 125,
          preview: { text: "连接成功", truncated: false },
        }}
        retrying={false}
        onRetry={vi.fn()}
      />,
    );

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("文本模型连接成功");
    expect(status).toHaveTextContent("actual-text-model");
    expect(status).toHaveTextContent("125 毫秒");
    expect(status).toHaveTextContent("连接成功");
  });

  it("renders an image thumbnail and keeps success when image loading fails", () => {
    render(
      <ProviderTestResultCard
        result={{
          ok: true,
          kind: "image",
          model: "actual-image-model",
          latencyMs: 800,
          preview: {
            source: "data-url",
            src: pngDataUrl,
            width: 256,
            height: 256,
          },
        }}
        retrying={false}
        onRetry={vi.fn()}
      />,
    );

    const status = screen.getByRole("status");
    const image = screen.getByRole("img", { name: "图片模型测试缩略图" });
    expect(status).toHaveTextContent("图片模型连接成功");
    expect(status).toHaveTextContent("actual-image-model");
    expect(status).toHaveTextContent("800 毫秒");
    expect(status).toHaveTextContent("256 × 256");
    expect(image).toHaveAttribute("src", pngDataUrl);

    fireEvent.error(image);
    expect(screen.getByRole("status")).toHaveTextContent("图片预览加载失败");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders code, reason, suggestion, and retry for a failure", () => {
    const onRetry = vi.fn();
    render(
      <ProviderTestResultCard
        result={{
          ok: false,
          kind: "text",
          model: "configured-model",
          code: "HTTP_401",
          message: "API Key 无效、已过期或未被供应商识别。",
          suggestion: "重新复制 API Key，并检查是否使用了正确的供应商地址。",
          latencyMs: 42,
        }}
        retrying={false}
        onRetry={onRetry}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("文本模型连接失败");
    expect(alert).toHaveTextContent("HTTP_401");
    expect(alert).toHaveTextContent("API Key 无效");
    expect(alert).toHaveTextContent("重新复制 API Key");
    fireEvent.click(screen.getByRole("button", { name: "重新测试文本模型" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("disables retry and exposes the testing label while retrying", () => {
    const onRetry = vi.fn();
    render(
      <ProviderTestResultCard
        result={{
          ok: false,
          kind: "text",
          code: "NETWORK_ERROR",
          message: "应用无法连接供应商。",
          suggestion: "检查网络、代理、DNS 和 Base URL。",
        }}
        retrying
        onRetry={onRetry}
      />,
    );

    const retry = screen.getByRole("button", {
      name: "正在测试文本模型…",
    });
    expect(retry).toBeDisabled();
    fireEvent.click(retry);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("does not send a referrer when loading a remote image thumbnail", () => {
    render(
      <ProviderTestResultCard
        result={{
          ok: true,
          kind: "image",
          model: "remote-image-model",
          latencyMs: 20,
          preview: {
            source: "url",
            src: "https://cdn.example.test/test.png?signature=abc",
          },
        }}
        retrying={false}
        onRetry={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("img", { name: "图片模型测试缩略图" }),
    ).toHaveAttribute("referrerpolicy", "no-referrer");
  });
});
