"use client";

/* eslint-disable @next/next/no-img-element */
import { useState, type CSSProperties } from "react";
import type { ProviderTestResult } from "@/modules/settings/provider-test-contract";

const cardStyle: CSSProperties = {
  marginTop: 16,
  padding: 16,
  border: "1px solid var(--line)",
  borderRadius: 12,
  background: "rgba(255, 255, 255, 0.72)",
};

const metadataStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
  gap: 8,
  margin: "12px 0",
  color: "var(--muted)",
};

function dimensions(width?: number, height?: number): string {
  return width && height ? `${width} × ${height}` : "尺寸未知";
}

function ImagePreview({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <p style={{ color: "var(--muted)" }}>图片预览加载失败。</p>;
  }
  return (
    <img
      src={src}
      alt="图片模型测试缩略图"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{
        display: "block",
        width: "min(100%, 320px)",
        aspectRatio: "1 / 1",
        objectFit: "contain",
        borderRadius: 10,
        border: "1px solid var(--line)",
        background: "white",
      }}
    />
  );
}

export function ProviderTestResultCard({
  result,
  retrying,
  onRetry,
}: {
  result: ProviderTestResult;
  retrying: boolean;
  onRetry: () => void;
}) {
  if (!result.ok) {
    const providerName = result.kind === "text" ? "文本" : "图片";
    return (
      <article role="alert" style={cardStyle}>
        <strong>{providerName}模型连接失败</strong>
        <div style={metadataStyle}>
          {result.model ? <span>模型：{result.model}</span> : null}
          <span>错误码：{result.code}</span>
          {result.latencyMs === undefined ? null : (
            <span>响应耗时：{result.latencyMs} 毫秒</span>
          )}
        </div>
        <p>原因：{result.message}</p>
        <p>建议：{result.suggestion}</p>
        <button type="button" disabled={retrying} onClick={onRetry}>
          {retrying ? `正在测试${providerName}模型…` : `重新测试${providerName}模型`}
        </button>
      </article>
    );
  }

  if (result.kind === "text") {
    return (
      <article role="status" style={cardStyle}>
        <strong>文本模型连接成功</strong>
        <div style={metadataStyle}>
          <span>模型：{result.model}</span>
          <span>响应耗时：{result.latencyMs} 毫秒</span>
        </div>
        <p style={{ whiteSpace: "pre-wrap" }}>模型回复：{result.preview.text}</p>
      </article>
    );
  }

  return (
    <article role="status" style={cardStyle}>
      <strong>图片模型连接成功</strong>
      <div style={metadataStyle}>
        <span>模型：{result.model}</span>
        <span>响应耗时：{result.latencyMs} 毫秒</span>
        <span>
          图片尺寸：{dimensions(result.preview.width, result.preview.height)}
        </span>
      </div>
      <ImagePreview key={result.preview.src} src={result.preview.src} />
    </article>
  );
}
