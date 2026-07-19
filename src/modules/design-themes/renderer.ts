import { defaultGzhDesignTheme, getGzhDesignTheme } from "./catalog";

type RenderInput = {
  title: string;
  subtitle?: string;
  summary?: string;
  markdown: string;
  themeId: string;
  author?: string;
  columnName?: string;
  tags?: string[];
  coverImageUrl?: string;
  coverImageAlt?: string;
};

type ThemeVariables = {
  id: string;
  name: string;
  primary: string;
  primarySoft: string;
  primaryLight: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
  body: string;
  muted: string;
  border: string;
  underline: string;
  radius: string;
  shadow: string;
  label: string;
  font: string;
};

type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "quote"; text: string }
  | { type: "list"; items: string[]; ordered: boolean }
  | { type: "code"; code: string; language: string }
  | { type: "image"; alt: string; url: string }
  | { type: "paragraph"; text: string };

const defaultFont = "-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif";

const themeVariables: Record<string, ThemeVariables> = {
  "moyu-green": {
    id: "moyu-green",
    name: "摸鱼绿",
    primary: "#059669",
    primarySoft: "#ECFDF5",
    primaryLight: "#BBF7D0",
    accent: "#FDE68A",
    background: "#F8FAF7",
    surface: "#FFFFFF",
    text: "#111827",
    body: "#374151",
    muted: "#6B7280",
    border: "#E5E7EB",
    underline: "#A7F3D0",
    radius: "14px",
    shadow: "0 4px 20px rgba(0,0,0,0.06)",
    label: "CAPABILITY AS PRODUCT",
    font: defaultFont,
  },
  "red-white": {
    id: "red-white",
    name: "红白色系",
    primary: "#DC2626",
    primarySoft: "#FEF2F2",
    primaryLight: "#FECACA",
    accent: "#991B1B",
    background: "#FFF7F7",
    surface: "#FFFFFF",
    text: "#18181B",
    body: "#374151",
    muted: "#71717A",
    border: "#FEE2E2",
    underline: "#FECACA",
    radius: "10px",
    shadow: "0 4px 24px -4px rgba(220,38,38,0.15)",
    label: "FEATURE ANALYSIS",
    font: defaultFont,
  },
  "graphite-minimal": {
    id: "graphite-minimal",
    name: "石墨极简风",
    primary: "#52525B",
    primarySoft: "#F4F4F5",
    primaryLight: "#D4D4D8",
    accent: "#18181B",
    background: "#FAFAFA",
    surface: "#FFFFFF",
    text: "#18181B",
    body: "#52525B",
    muted: "#71717A",
    border: "#E4E4E7",
    underline: "#52525B",
    radius: "2px",
    shadow: "none",
    label: "EDITORIAL NOTE",
    font: defaultFont,
  },
  "zen-whitespace": {
    id: "zen-whitespace",
    name: "留白禅意风",
    primary: "#4A5D52",
    primarySoft: "#F4F7F3",
    primaryLight: "#D9E4DC",
    accent: "#B5C8BC",
    background: "#FBFAF6",
    surface: "#FFFFFF",
    text: "#29342E",
    body: "#4A5D52",
    muted: "#8A958D",
    border: "#E7ECE5",
    underline: "#B5C8BC",
    radius: "0px",
    shadow: "none",
    label: "SLOW READING",
    font: defaultFont,
  },
  "moyu-ticket": {
    id: "moyu-ticket",
    name: "摸鱼票据风",
    primary: "#059669",
    primarySoft: "#F0FDF4",
    primaryLight: "#A7F3D0",
    accent: "#F59E0B",
    background: "#FFFEF8",
    surface: "#FFFFFF",
    text: "#1A1A1A",
    body: "#374151",
    muted: "#666666",
    border: "#A7F3D0",
    underline: "#A7F3D0",
    radius: "0px",
    shadow: "4px 4px 0 #1a1a1a",
    label: "AGENT ERA NOTE",
    font: defaultFont,
  },
  "olive-journal": {
    id: "olive-journal",
    name: "橄榄手记",
    primary: "#1E1F23",
    primarySoft: "#F6F3EC",
    primaryLight: "#E5DED2",
    accent: "#ED7B2F",
    background: "#FDFDF8",
    surface: "#FDFDF8",
    text: "#1E1F23",
    body: "#4D4F46",
    muted: "#8D8172",
    border: "#BFC1B7",
    underline: "#ED7B2F",
    radius: "6px",
    shadow: "none",
    label: "FIELD JOURNAL",
    font: "'IBM Plex Sans',-apple-system,system-ui,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif",
  },
};

function themeFor(id: string): ThemeVariables {
  const theme = getGzhDesignTheme(id) ?? defaultGzhDesignTheme;
  return themeVariables[theme.id] ?? themeVariables[defaultGzhDesignTheme.id]!;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function leaf(value: string) {
  return `<span leaf="">${value}</span>`;
}

function decorativeBreak() {
  return leaf("<br>");
}

function renderInline(value: string, theme: ThemeVariables): string {
  const escaped = escapeHtml(value);
  return escaped
    .replace(/\*\*(.+?)\*\*/g, `<span style="border-bottom:2px solid ${theme.underline};font-weight:600;">${leaf("$1")}</span>`)
    .replace(/`(.+?)`/g, `<span style="background:${theme.primarySoft};color:${theme.text};padding:2px 6px;border-radius:4px;font-size:13px;font-weight:600;">${leaf("$1")}</span>`)
    .replaceAll("\n", "<br>");
}

function isSpecialMarkdownLine(line: string) {
  return /^(#{1,3}\s+|>\s?|[-*+]\s+|\d+\.\s+|```|!\[[^\]]*\]\([^)]*\))/.test(line.trim());
}

function parseMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index]?.trim() ?? "";
    if (!line) {
      index += 1;
      continue;
    }

    const fence = line.match(/^```\s*([\w-]*)/);
    if (fence) {
      const language = fence[1] || "code";
      index += 1;
      const codeLines: string[] = [];
      while (index < lines.length && !(lines[index] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }
      if (index < lines.length) {
        index += 1;
      }
      blocks.push({ type: "code", code: codeLines.join("\n"), language });
      continue;
    }

    const image = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (image) {
      blocks.push({ type: "image", alt: image[1]?.trim() || "文章配图", url: image[2]?.trim() || "" });
      index += 1;
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1]!.length as 1 | 2 | 3, text: heading[2]!.trim() });
      index += 1;
      continue;
    }

    if (line.startsWith(">")) {
      const quoteLines: string[] = [];
      while (index < lines.length) {
        const quoteLine = (lines[index] ?? "").trim();
        if (!quoteLine.startsWith(">")) {
          break;
        }
        quoteLines.push(quoteLine.replace(/^>\s?/, "").trim());
        index += 1;
      }
      blocks.push({ type: "quote", text: quoteLines.join(" ") });
      continue;
    }

    if (/^([-*+]\s+|\d+\.\s+)/.test(line)) {
      const ordered = /^\d+\.\s+/.test(line);
      const items: string[] = [];
      while (index < lines.length) {
        const listLine = (lines[index] ?? "").trim();
        if (!listLine) {
          index += 1;
          if (!/^([-*+]\s+|\d+\.\s+)/.test((lines[index] ?? "").trim())) {
            break;
          }
          continue;
        }
        if (!/^([-*+]\s+|\d+\.\s+)/.test(listLine)) {
          break;
        }
        items.push(listLine.replace(/^[-*+]\s+/, "").replace(/^\d+\.\s+/, ""));
        index += 1;
      }
      blocks.push({ type: "list", items, ordered });
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const paragraphLine = lines[index]?.trim() ?? "";
      if (!paragraphLine) {
        break;
      }
      if (paragraphLines.length > 0 && isSpecialMarkdownLine(paragraphLine)) {
        break;
      }
      paragraphLines.push(paragraphLine);
      index += 1;
    }
    blocks.push({ type: "paragraph", text: paragraphLines.join("\n") });
  }

  return blocks;
}

function metaLine(input: RenderInput, theme: ThemeVariables) {
  return escapeHtml([input.author, input.columnName, theme.name].filter(Boolean).join(" · "));
}

function titleDeck(input: RenderInput, theme: ThemeVariables): string {
  if (theme.id === "red-white") {
    return `
  <section style="margin:10px 10px 32px;background:#ffffff;border-radius:12px;box-shadow:0 4px 24px -4px rgba(220,38,38,0.15);padding:28px 24px 22px;overflow:hidden;" data-gzh-component="title-deck" data-gzh-reference-component="opening-card">
    <p style="font-size:11px;font-weight:800;letter-spacing:2.5px;color:${theme.primary};margin:0 0 16px;">${leaf(theme.label)}</p>
    <p style="font-size:28px;font-weight:900;color:${theme.text};line-height:1.18;margin:0;letter-spacing:-1.2px;">${leaf(escapeHtml(input.title))}</p>
    ${input.subtitle ? `<p style="font-size:15px;color:${theme.body};line-height:1.8;margin:14px 0 0;">${leaf(escapeHtml(input.subtitle))}</p>` : ""}
    <section style="height:3px;background:linear-gradient(to right,${theme.primary},#FCA5A5,transparent);margin:20px 0 0;">${decorativeBreak()}</section>
  </section>`;
  }

  if (theme.id === "graphite-minimal") {
    return `
  <section style="margin:0 16px 40px;padding:30px 0 26px;border-top:1px solid ${theme.border};border-bottom:1px solid ${theme.border};" data-gzh-component="title-deck" data-gzh-reference-component="minimal-opening-card">
    <p style="font-size:10px;letter-spacing:3px;font-weight:700;color:${theme.muted};margin:0 0 18px;">${leaf(theme.label)}</p>
    <p style="font-size:30px;font-weight:300;color:${theme.text};line-height:1.24;margin:0;letter-spacing:-1px;">${leaf(escapeHtml(input.title))}</p>
    ${input.subtitle ? `<p style="font-size:15px;color:${theme.body};line-height:1.9;margin:18px 0 0;">${leaf(escapeHtml(input.subtitle))}</p>` : ""}
  </section>`;
  }

  if (theme.id === "zen-whitespace") {
    return `
  <section style="margin:0 16px 56px;padding:42px 0 34px;border-bottom:1px solid ${theme.border};" data-gzh-component="title-deck" data-gzh-reference-component="zen-opening-card">
    <p style="font-size:11px;letter-spacing:4px;font-weight:600;color:${theme.primary};margin:0 0 28px;">${leaf(theme.label)}</p>
    <p style="font-size:28px;font-weight:500;color:${theme.text};line-height:1.42;margin:0;letter-spacing:0.5px;">${leaf(escapeHtml(input.title))}</p>
    ${input.subtitle ? `<p style="font-size:14px;color:${theme.muted};line-height:2;margin:22px 0 0;">${leaf(escapeHtml(input.subtitle))}</p>` : ""}
  </section>`;
  }

  if (theme.id === "moyu-ticket") {
    return `
  <section style="background:#fffef8;border:2px solid #1a1a1a;box-shadow:4px 4px 0 #1a1a1a;margin-bottom:32px;" data-gzh-component="title-deck" data-gzh-reference-component="ticket-cover">
    <section style="background:${theme.primary};padding:12px 20px;display:flex;justify-content:space-between;align-items:center;">
      <section style="color:#fffef8;font-size:11px;letter-spacing:4px;font-weight:600;">${leaf(theme.label)}</section>
      <section style="color:#fffef8;font-size:11px;letter-spacing:2px;">${leaf("★★★★★")}</section>
    </section>
    <section style="display:flex;">
      <section style="flex:1;padding:24px 20px;border-right:2px dashed #A7F3D0;">
        <section style="font-size:24px;font-weight:900;color:#1a1a1a;letter-spacing:0.5px;margin-bottom:4px;text-shadow:0.5px 0 0 #1a1a1a;">${leaf(escapeHtml(input.title))}</section>
        ${input.subtitle ? `<section style="font-size:14px;color:#666;letter-spacing:1px;margin-bottom:20px;">${leaf(escapeHtml(input.subtitle))}</section>` : ""}
        <section style="border-top:1px dashed #A7F3D0;margin-bottom:16px;">${decorativeBreak()}</section>
        <section style="font-size:13px;color:#555;line-height:1.8;padding:12px;background:#F0FDF4;border:1px solid #A7F3D0;">${leaf(metaLine(input, theme))}</section>
      </section>
      <section style="width:48px;padding:14px 4px;display:flex;flex-direction:column;align-items:center;justify-content:space-between;background:#F0FDF4;">
        <section style="font-size:10px;color:${theme.primary};writing-mode:vertical-rl;letter-spacing:3px;font-weight:800;">${leaf("WORKFLOW")}</section>
        <section style="font-size:18px;color:${theme.primary};">${leaf("✦")}</section>
      </section>
    </section>
  </section>`;
  }

  if (theme.id === "olive-journal") {
    return `
  <section style="background:#fdfdf8;border:1px solid #bfc1b7;border-radius:6px;overflow:hidden;font-family:${theme.font};" data-gzh-component="title-deck" data-gzh-reference-component="hero-card">
    <section style="padding:28px 24px 22px;">
      <section style="display:flex;align-items:center;gap:8px;margin-bottom:22px;">
        <span style="width:7px;height:7px;background:${theme.accent};border-radius:50%;">${decorativeBreak()}</span>
        <span style="font-size:11px;color:${theme.primary};letter-spacing:2.5px;font-weight:800;">${leaf(theme.label)}</span>
      </section>
      <p style="font-size:27px;font-weight:800;line-height:1.24;color:${theme.text};margin:0;letter-spacing:-0.7px;">${leaf(escapeHtml(input.title))}</p>
      ${input.subtitle ? `<p style="font-size:14px;color:${theme.body};line-height:1.9;margin:14px 0 0;">${leaf(escapeHtml(input.subtitle))}</p>` : ""}
    </section>
    <section style="background:#1e1f23;padding:11px 24px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
      <span style="font-size:12px;color:#fdfdf8;font-weight:700;">${leaf(metaLine(input, theme))}</span>
      <span style="font-size:11px;color:${theme.accent};font-weight:800;letter-spacing:1.5px;">${leaf("BRAND NOTE")}</span>
    </section>
  </section>`;
  }

  return `
  <section style="margin:0 0 32px;background:#fff;border:1.5px solid rgba(5,150,105,0.15);border-radius:20px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.06);width:100%;" data-gzh-component="title-deck" data-gzh-reference-component="cover-breaking">
    <section style="padding:32px 28px 28px;">
      <section style="display:flex;align-items:center;gap:8px;margin-bottom:28px;">
        <span style="width:6px;height:6px;background:${theme.primary};border-radius:50%;">${decorativeBreak()}</span>
        <span style="font-size:11px;font-weight:700;letter-spacing:3px;color:${theme.primary};">${leaf(theme.label)}</span>
        <section style="flex:1;height:1px;overflow:hidden;background:linear-gradient(to right,rgba(5,150,105,0.12),transparent);">${decorativeBreak()}</section>
      </section>
      <p style="font-size:15px;color:#D1D5DB;margin:0 0 6px;text-decoration:line-through;letter-spacing:0.5px;">${leaf("旧流程：人工复制粘贴")}</p>
      <p style="font-size:28px;font-weight:900;color:${theme.text};margin:0;line-height:1.08;letter-spacing:-2px;">${leaf(escapeHtml(input.title))}</p>
      ${input.subtitle ? `<p style="font-size:15px;color:${theme.body};margin:14px 0 0;line-height:1.8;">${leaf(escapeHtml(input.subtitle))}</p>` : ""}
      <section style="width:48px;height:3px;background:linear-gradient(to right,#059669,#34D399);border-radius:2px;margin-top:18px;">${decorativeBreak()}</section>
    </section>
    <section style="background:linear-gradient(135deg,#059669,#10B981);padding:12px 28px;display:flex;align-items:center;justify-content:space-between;">
      <span style="font-size:12px;color:#ffffff;font-weight:800;">${leaf(metaLine(input, theme))}</span>
      <section style="display:flex;gap:4px;"><span style="width:5px;height:5px;border-radius:50%;background:#fff;opacity:.85;">${decorativeBreak()}</span><span style="width:5px;height:5px;border-radius:50%;background:#fff;opacity:.55;">${decorativeBreak()}</span><span style="width:5px;height:5px;border-radius:50%;background:#fff;opacity:.35;">${decorativeBreak()}</span></section>
    </section>
  </section>`;
}


function coverImage(input: RenderInput, theme: ThemeVariables): string {
  const coverUrl = input.coverImageUrl?.trim();
  if (!coverUrl) {
    return "";
  }
  const alt = input.coverImageAlt?.trim() || input.title || "文章封面";
  const safeUrl = escapeHtml(coverUrl);
  const safeAlt = escapeHtml(alt);

  if (theme.id === "moyu-ticket") {
    return `
  <section style="margin:0 0 28px;background:#fffef8;border:2px solid #1a1a1a;box-shadow:4px 4px 0 #1a1a1a;padding:8px;" data-gzh-component="cover-image" data-gzh-reference-component="image-ticket">
    <img src="${safeUrl}" alt="${safeAlt}" style="display:block;width:100%;height:auto;border:1px dashed #A7F3D0;" />
    <p style="margin:8px 0 0;font-size:11px;color:${theme.primary};font-weight:900;letter-spacing:2px;text-align:center;">${leaf("COVER IMAGE")}</p>
  </section>`;
  }

  if (theme.id === "olive-journal") {
    return `
  <section style="margin:24px 0 0;background:#fdfdf8;border:1px solid #bfc1b7;border-radius:6px;padding:8px;" data-gzh-component="cover-image" data-gzh-reference-component="media-full-bleed-image">
    <img src="${safeUrl}" alt="${safeAlt}" style="display:block;width:100%;height:auto;border-radius:4px;" />
    <p style="margin:8px 0 0;font-size:12px;color:${theme.muted};text-align:center;line-height:1.6;">${leaf(safeAlt)}</p>
  </section>`;
  }

  if (theme.id === "red-white") {
    return `
  <section style="margin:0 10px 28px;border-radius:12px;overflow:hidden;border:1px solid #FEE2E2;box-shadow:0 4px 24px -4px rgba(220,38,38,0.15);" data-gzh-component="cover-image" data-gzh-reference-component="image-container">
    <img src="${safeUrl}" alt="${safeAlt}" style="display:block;width:100%;height:auto;" />
    <p style="margin:0;padding:8px 12px;background:#FEF2F2;font-size:12px;color:#991B1B;text-align:center;line-height:1.6;">${leaf(safeAlt)}</p>
  </section>`;
  }

  if (theme.id === "graphite-minimal" || theme.id === "zen-whitespace") {
    return `
  <section style="margin:0 16px 36px;padding-bottom:12px;border-bottom:1px solid ${theme.border};" data-gzh-component="cover-image" data-gzh-reference-component="image-container">
    <img src="${safeUrl}" alt="${safeAlt}" style="display:block;width:100%;height:auto;border-radius:${theme.id === "zen-whitespace" ? "0" : "2px"};" />
    <p style="margin:10px 0 0;font-size:12px;color:${theme.muted};text-align:center;line-height:1.7;">${leaf(safeAlt)}</p>
  </section>`;
  }

  return `
  <section style="margin:0 20px 30px;background:#fff;border:1px solid #E5E7EB;border-radius:16px;overflow:hidden;box-shadow:0 4px 16px rgba(0,0,0,0.05);" data-gzh-component="cover-image" data-gzh-reference-component="image-container">
    <img src="${safeUrl}" alt="${safeAlt}" style="display:block;width:100%;height:auto;" />
    <p style="margin:0;padding:9px 12px;background:#F0FDF4;font-size:12px;color:${theme.muted};text-align:center;line-height:1.6;">${leaf(safeAlt)}</p>
  </section>`;
}

function summaryCard(input: RenderInput, theme: ThemeVariables): string {
  if (!input.summary?.trim()) {
    return "";
  }
  const summary = escapeHtml(input.summary);

  if (theme.id === "olive-journal") {
    return `
  <section style="margin-top:24px;" data-gzh-component="summary-card" data-gzh-reference-component="editors-note">
    <section style="background:#fdfdf8;border:1px solid #bfc1b7;border-radius:6px;overflow:hidden;font-family:${theme.font};">
      <section style="padding:10px 16px;background:#1e1f23;display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <span style="font-size:12px;color:#fdfdf8;font-weight:800;letter-spacing:1px;">${leaf("编者按")}</span>
        <span style="font-size:11px;color:${theme.accent};font-weight:800;">${leaf("NOTE")}</span>
      </section>
      <section style="padding:16px 18px 18px;background:#eeefe9;">
        <p style="font-size:14px;color:${theme.body};line-height:1.9;margin:0;">${leaf(summary)}</p>
      </section>
    </section>
  </section>`;
  }

  if (theme.id === "moyu-ticket") {
    return `
  <section style="margin:0 0 24px;background:#F0FDF4;border:2px solid #1a1a1a;box-shadow:3px 3px 0 #1a1a1a;padding:16px;" data-gzh-component="summary-card" data-gzh-reference-component="conclusion-card">
    <p style="margin:0 0 8px;font-size:12px;color:${theme.primary};font-weight:900;letter-spacing:2px;">${leaf("KEY POINT")}</p>
    <p style="font-size:15px;font-weight:800;color:#1a1a1a;margin:0;line-height:1.8;">${leaf(summary)}</p>
  </section>`;
  }

  if (theme.id === "red-white") {
    return `
  <section style="padding:0 10px 24px;" data-gzh-component="summary-card" data-gzh-reference-component="intro-card">
    <section style="background:${theme.primarySoft};border-radius:10px;padding:16px 18px;border:1px solid ${theme.border};">
      <p style="margin:0 0 6px;font-size:12px;color:${theme.primary};font-weight:900;letter-spacing:1.5px;">${leaf("本文看点")}</p>
      <p style="font-size:15px;color:${theme.accent};font-weight:800;line-height:1.8;margin:0;">${leaf(summary)}</p>
    </section>
  </section>`;
  }

  if (theme.id === "graphite-minimal" || theme.id === "zen-whitespace") {
    return `
  <section style="margin:0 16px 34px;padding:18px 0;border-top:1px solid ${theme.border};border-bottom:1px solid ${theme.border};" data-gzh-component="summary-card" data-gzh-reference-component="minimal-lead">
    <p style="font-size:16px;color:${theme.text};font-weight:${theme.id === "graphite-minimal" ? "600" : "400"};line-height:1.9;margin:0;">${leaf(summary)}</p>
  </section>`;
  }

  return `
  <section style="margin:0 20px 24px;background:#FFF;border:1px dashed #BBF7D0;border-radius:8px;padding:14px 16px;text-align:center;" data-gzh-component="summary-card" data-gzh-reference-component="oneliner-card">
    <p style="font-size:12px;color:${theme.muted};margin:0 0 6px;line-height:1.5;">${leaf("一句话说透")}</p>
    <p style="margin:0;line-height:1.7;"><span style="font-size:15px;color:${theme.primary};font-weight:bold;border-bottom:3px solid ${theme.accent};padding-bottom:2px;">${leaf(summary)}</span></p>
  </section>`;
}

function tocCard(headings: string[], theme: ThemeVariables): string {
  if (headings.length < 1) {
    return "";
  }
  const visibleHeadings = headings.slice(0, 4);

  if (theme.id === "red-white") {
    const cards = visibleHeadings.map((heading, index) => `
      <section style="flex:1;background:#FEF2F2;border-radius:10px;padding:14px 10px;margin-right:${index === visibleHeadings.length - 1 ? "0" : "8px"};text-align:center;border:1px solid #FEE2E2;">
        <p style="font-size:18px;font-weight:900;color:#DC2626;margin:0 0 4px;">${leaf(String(index + 1).padStart(2, "0"))}</p>
        <p style="font-size:12px;color:#7F1D1D;font-weight:800;margin:0;line-height:1.45;">${leaf(escapeHtml(heading))}</p>
      </section>`).join("");
    return `
  <section style="padding:0 10px 32px;" data-gzh-component="toc-card" data-gzh-reference-component="intro-cards">
    <p style="font-size:12px;font-weight:900;color:${theme.primary};letter-spacing:1.5px;margin:0 0 12px;">${leaf("READING MAP")}</p>
    <section style="display:flex;justify-content:space-between;">${cards}
    </section>
  </section>`;
  }

  if (theme.id === "graphite-minimal" || theme.id === "zen-whitespace") {
    const rows = visibleHeadings.map((heading, index) => `
      <section style="display:flex;align-items:baseline;padding:16px 0;border-bottom:1px solid ${theme.border};">
        <span style="width:42px;font-size:12px;color:${theme.muted};font-weight:700;">${leaf(String(index + 1).padStart(2, "0"))}</span>
        <span style="font-size:15px;color:${theme.text};font-weight:700;">${leaf(escapeHtml(heading))}</span>
      </section>`).join("");
    return `
  <section style="margin:0 16px 40px;border-top:1px solid ${theme.border};" data-gzh-component="toc-card" data-gzh-reference-component="minimal-toc">
${rows}
  </section>`;
  }

  if (theme.id === "moyu-ticket") {
    const rows = visibleHeadings.map((heading, index) => `
      <p style="margin:0 0 8px;font-size:13px;color:#1a1a1a;font-weight:800;"><span style="display:inline-block;color:${theme.primary};margin-right:8px;">${leaf(`#${index + 1}`)}</span>${leaf(escapeHtml(heading))}</p>`).join("");
    return `
  <section style="margin:0 0 28px;padding:14px 16px;background:#fffef8;border:1px dashed #1a1a1a;" data-gzh-component="toc-card" data-gzh-reference-component="ticket-toc">
${rows}
  </section>`;
  }

  const items = visibleHeadings.map((heading, index) => `
      <section style="display:inline-block;white-space:normal;vertical-align:top;width:110px;background:${index === 0 ? "linear-gradient(135deg,#059669,#10B981)" : "#fff"};border:${index === 0 ? "0" : "1px solid #E5E7EB"};border-radius:12px;padding:12px;margin-right:8px;box-shadow:0 2px 6px rgba(0,0,0,0.04);">
        <p style="font-size:9px;font-weight:700;color:${index === 0 ? "#fff" : theme.muted};letter-spacing:1px;margin:0 0 5px;">${leaf(`PART ${String(index + 1).padStart(2, "0")}`)}</p>
        <p style="font-size:13px;font-weight:800;color:${index === 0 ? "#fff" : theme.text};margin:0;line-height:1.45;">${leaf(escapeHtml(heading))}</p>
      </section>`).join("");
  return `
  <section style="margin:0 20px 32px;" data-gzh-component="toc-card" data-gzh-reference-component="toc-scroll">
    <section style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
      <p style="font-size:11px;font-weight:800;color:${theme.primary};letter-spacing:1.5px;margin:0;">${leaf("CONTENTS · 本文目录")}</p>
      <p style="font-size:10px;color:${theme.muted};margin:0;">${leaf("横向滑动")}</p>
    </section>
    <section style="overflow-x:scroll;-webkit-overflow-scrolling:touch;white-space:nowrap;padding-bottom:8px;">${items}
    </section>
  </section>`;
}

function chapterHeading(text: string, index: number, theme: ThemeVariables): string {
  const num = String(index).padStart(2, "0");

  if (theme.id === "red-white") {
    return `
  <section style="margin-top:16px;margin-bottom:28px;padding:0 10px;" data-gzh-component="chapter-heading" data-gzh-reference-component="chapter-red-gradient">
    <section style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;padding-bottom:14px;border-bottom:3px solid #DC2626;">
      <section style="display:flex;align-items:center;">
        <span style="display:inline-block;background:#DC2626;color:#FFFFFF;font-size:14px;font-weight:900;padding:4px 10px;border-radius:4px;margin-right:10px;">${leaf(num)}</span>
        <span style="font-size:18px;font-weight:900;color:${theme.text};">${leaf(escapeHtml(text))}</span>
      </section>
    </section>
  </section>`;
  }

  if (theme.id === "graphite-minimal" || theme.id === "zen-whitespace") {
    return `
  <section style="margin:56px 16px 28px;" data-gzh-component="chapter-heading" data-gzh-reference-component="watermark-number-title">
    <p style="font-size:54px;line-height:1;color:${theme.primarySoft};font-weight:900;margin:0 0 -10px;letter-spacing:-4px;">${leaf(num)}</p>
    <section style="width:40px;height:2px;background:${theme.primary};margin:0 0 12px;">${decorativeBreak()}</section>
    <p style="font-size:19px;line-height:1.5;color:${theme.text};font-weight:800;margin:0;">${leaf(escapeHtml(text))}</p>
  </section>`;
  }

  if (theme.id === "moyu-ticket") {
    return `
  <section style="margin:28px 0 16px;background:#1a1a1a;color:#fffef8;padding:10px 14px;display:flex;align-items:center;gap:10px;" data-gzh-component="chapter-heading" data-gzh-reference-component="chapter-title">
    <span style="display:inline-block;background:${theme.primary};padding:2px 8px;font-size:12px;font-weight:900;">${leaf(`NO.${num}`)}</span>
    <span style="font-size:17px;font-weight:900;">${leaf(escapeHtml(text))}</span>
  </section>`;
  }

  if (theme.id === "olive-journal") {
    return `
  <section style="margin-top:24px;" data-gzh-component="chapter-heading" data-gzh-reference-component="section-title">
    <section style="display:flex;align-items:center;gap:14px;">
      <section style="text-align:center;flex-shrink:0;">
        <p style="margin:0;font-size:26px;font-weight:800;color:${theme.accent};line-height:1;">${leaf(num)}</p>
        <p style="margin:0;font-size:8px;color:${theme.muted};letter-spacing:2px;">${leaf("SEC")}</p>
      </section>
      <section style="height:38px;width:1px;background:${theme.border};">${decorativeBreak()}</section>
      <p style="margin:0;font-size:18px;font-weight:800;color:${theme.text};line-height:1.5;">${leaf(escapeHtml(text))}</p>
    </section>
  </section>`;
  }

  return `
  <section style="padding:0 20px;margin-top:16px;margin-bottom:26px;" data-gzh-component="chapter-heading" data-gzh-reference-component="chapter-title">
    <section style="display:flex;align-items:center;gap:12px;margin-bottom:10px;">
      <span style="display:inline-block;background:${theme.primary};color:#fff;font-size:12px;font-weight:900;border-radius:999px;padding:3px 10px;">${leaf(`PART ${num}`)}</span>
      <span style="height:1px;flex:1;background:linear-gradient(to right,#BBF7D0,transparent);">${decorativeBreak()}</span>
    </section>
    <p style="font-size:20px;font-weight:900;color:${theme.text};margin:0;line-height:1.45;">${leaf(escapeHtml(text))}</p>
  </section>`;
}

function subHeading(text: string, theme: ThemeVariables): string {
  if (theme.id === "moyu-ticket") {
    return `<p style="margin:24px 0 12px;font-size:15px;font-weight:900;color:#1a1a1a;line-height:1.6;border-left:5px solid ${theme.primary};padding-left:10px;" data-gzh-component="sub-heading" data-gzh-reference-component="subtitle">${leaf(escapeHtml(text))}</p>`;
  }
  if (theme.id === "graphite-minimal" || theme.id === "zen-whitespace") {
    return `<p style="margin:30px 16px 14px;font-size:16px;font-weight:800;color:${theme.text};line-height:1.5;border-left:3px solid ${theme.primary};padding-left:12px;" data-gzh-component="sub-heading" data-gzh-reference-component="left-bar-subtitle">${leaf(escapeHtml(text))}</p>`;
  }
  return `<p style="margin:28px 20px 14px;font-size:16px;font-weight:800;color:${theme.text};line-height:1.5;border-left:4px solid ${theme.primary};padding-left:12px;" data-gzh-component="sub-heading" data-gzh-reference-component="subtitle-highlight">${leaf(escapeHtml(text))}</p>`;
}

function paragraph(text: string, theme: ThemeVariables): string {
  const margin = theme.id === "moyu-green" ? "0 20px 16px" : theme.id === "red-white" ? "0 10px 16px" : theme.id === "moyu-ticket" ? "0 0 16px" : "0 16px 18px";
  return `<p style="margin:${margin};font-size:14px;line-height:${theme.id === "zen-whitespace" ? "2" : "1.9"};text-align:justify;color:${theme.body};letter-spacing:0.5px;" data-gzh-component="paragraph">${renderInline(text, theme)}</p>`;
}

function quote(text: string, theme: ThemeVariables): string {
  if (theme.id === "red-white") {
    return `
  <section style="margin:0 10px 24px;background:#FEF2F2;border-radius:0 10px 10px 0;border-left:4px solid #DC2626;padding:16px 20px;" data-gzh-component="quote-card" data-gzh-reference-component="quote-left-bar">
    <p style="font-size:16px;font-weight:800;color:#991B1B;margin:0;line-height:1.8;">${renderInline(`「${text}」`, theme)}</p>
  </section>`;
  }
  if (theme.id === "graphite-minimal" || theme.id === "zen-whitespace") {
    return `
  <section style="margin:0 16px 26px;padding:0 0 0 18px;border-left:2px solid ${theme.primary};" data-gzh-component="quote-card" data-gzh-reference-component="minimal-quote">
    <p style="font-size:16px;color:${theme.text};font-weight:600;line-height:1.9;margin:0;">${renderInline(text, theme)}</p>
  </section>`;
  }
  if (theme.id === "moyu-ticket") {
    return `
  <section style="margin:0 0 22px;padding:14px;background:#fffef8;border:1px dashed #1a1a1a;" data-gzh-component="quote-card" data-gzh-reference-component="key-point-card">
    <p style="font-size:14px;color:#1a1a1a;font-weight:800;line-height:1.85;margin:0;">${renderInline(text, theme)}</p>
  </section>`;
  }
  if (theme.id === "olive-journal") {
    return `
  <section style="margin:0 16px 24px;background:#eeefe9;border-left:4px solid ${theme.accent};padding:14px 18px;border-radius:0 6px 6px 0;" data-gzh-component="quote-card" data-gzh-reference-component="key-point-card">
    <p style="font-size:15px;color:${theme.text};font-weight:800;line-height:1.85;margin:0;">${renderInline(text, theme)}</p>
  </section>`;
  }
  return `
  <section style="margin:0 20px 24px;background:#F9FAFB;border:1px dashed #BBF7D0;border-radius:8px;padding:14px 16px;" data-gzh-component="quote-card" data-gzh-reference-component="quote-box">
    <p style="margin:0;font-size:14px;line-height:1.85;color:${theme.body};">${renderInline(text, theme)}</p>
  </section>`;
}

function list(items: string[], ordered: boolean, theme: ThemeVariables): string {
  const margin = theme.id === "moyu-green" ? "0 20px 22px" : theme.id === "red-white" ? "0 10px 22px" : theme.id === "moyu-ticket" ? "0 0 22px" : "0 16px 24px";
  const rendered = items.map((item, index) => {
    const marker = ordered ? String(index + 1).padStart(2, "0") : "•";
    const markerStyle = theme.id === "moyu-ticket"
      ? `display:inline-block;min-width:28px;color:${theme.primary};font-weight:900;margin-right:8px;`
      : `display:inline-block;min-width:24px;height:24px;line-height:24px;text-align:center;border-radius:${theme.id === "red-white" ? "6px" : "99px"};background:${theme.primarySoft};color:${theme.primary};font-size:12px;font-weight:900;margin-right:8px;`;
    return `<p style="margin:0 0 10px;font-size:14px;line-height:1.75;color:${theme.body};"><span style="${markerStyle}">${leaf(marker)}</span>${renderInline(item, theme)}</p>`;
  }).join("");
  return `<section style="margin:${margin};" data-gzh-component="ordered-points" data-gzh-reference-component="${ordered ? "ordered-list" : "pill-list"}">${rendered}
  </section>`;
}

function codeBlock(block: Extract<MarkdownBlock, { type: "code" }>, theme: ThemeVariables): string {
  const margin = theme.id === "moyu-ticket" ? "0 0 24px" : theme.id === "red-white" ? "0 10px 24px" : "0 16px 24px";
  return `
  <section style="margin:${margin};background:#111827;border-radius:${theme.id === "moyu-ticket" ? "0" : "10px"};overflow:hidden;border:${theme.id === "moyu-ticket" ? "2px solid #1a1a1a" : "0"};" data-gzh-component="code-block" data-gzh-reference-component="prompt-block">
    <section style="padding:8px 12px;background:#1F2937;color:#D1D5DB;font-size:11px;font-weight:800;letter-spacing:1px;">${leaf(escapeHtml(block.language.toUpperCase()))}</section>
    <pre style="margin:0;padding:14px 16px;color:#E5E7EB;font-size:13px;line-height:1.75;white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;"><code>${escapeHtml(block.code)}</code></pre>
  </section>`;
}

function imageCard(block: Extract<MarkdownBlock, { type: "image" }>, theme: ThemeVariables): string {
  const margin = theme.id === "moyu-ticket" ? "0 0 24px" : theme.id === "red-white" ? "0 10px 24px" : "0 16px 24px";
  return `
  <section style="margin:${margin};" data-gzh-component="image-card" data-gzh-reference-component="image-container">
    <img src="${escapeHtml(block.url)}" alt="${escapeHtml(block.alt)}" style="display:block;width:100%;height:auto;border-radius:${theme.id === "moyu-ticket" ? "0" : theme.radius};border:1px solid ${theme.border};" />
    ${block.alt ? `<p style="margin:8px 0 0;font-size:12px;color:${theme.muted};text-align:center;line-height:1.6;">${leaf(escapeHtml(block.alt))}</p>` : ""}
  </section>`;
}

function signature(input: RenderInput, theme: ThemeVariables): string {
  const tags = input.tags?.length ? input.tags.join(" · ") : theme.name;
  if (theme.id === "red-white") {
    return `
  <section style="margin:34px 10px 0;padding:18px 0 0;border-top:3px solid #DC2626;" data-gzh-component="signature" data-gzh-reference-component="author-signature">
    <p style="font-size:14px;font-weight:900;color:#DC2626;margin:0;">${leaf(escapeHtml(input.author || "公众号作者"))}</p>
    <p style="font-size:12px;color:${theme.muted};line-height:1.8;margin:6px 0 0;">${leaf(escapeHtml([input.columnName, tags].filter(Boolean).join(" · ")))}</p>
  </section>`;
  }
  if (theme.id === "moyu-ticket") {
    return `
  <section style="margin-top:32px;background:#1a1a1a;color:#fffef8;padding:18px 16px;text-align:center;" data-gzh-component="signature" data-gzh-reference-component="footer-cta">
    <p style="font-size:15px;font-weight:900;margin:0;">${leaf(escapeHtml(input.author || "公众号作者"))}</p>
    <p style="font-size:12px;color:#A7F3D0;margin:8px 0 0;">${leaf(escapeHtml([input.columnName, tags].filter(Boolean).join(" · ")))}</p>
  </section>`;
  }
  if (theme.id === "olive-journal") {
    return `
  <section style="margin:34px 16px 0;padding:14px 0;border-top:1px solid ${theme.border};display:flex;align-items:center;justify-content:space-between;gap:12px;" data-gzh-component="signature" data-gzh-reference-component="author-signature">
    <section>
      <p style="font-size:13px;font-weight:800;color:${theme.text};margin:0;">${leaf(escapeHtml(input.author || "公众号作者"))}</p>
      <p style="font-size:12px;color:${theme.muted};margin:5px 0 0;">${leaf(escapeHtml([input.columnName, tags].filter(Boolean).join(" · ")))}</p>
    </section>
    <span style="font-size:18px;color:${theme.accent};">${leaf("✦")}</span>
  </section>`;
  }
  return `
  <section style="margin:34px ${theme.id === "moyu-green" ? "20px" : "16px"} 0;padding-top:16px;border-top:1px solid ${theme.border};color:${theme.muted};font-size:12px;line-height:1.7;" data-gzh-component="signature" data-gzh-reference-component="footer-cta">
    <p style="margin:0;font-weight:800;color:${theme.primary};">${leaf(escapeHtml(input.author || "公众号作者"))}</p>
    <p style="margin:4px 0 0;">${leaf(escapeHtml([input.columnName, tags].filter(Boolean).join(" · ")))}</p>
  </section>`;
}

function articleStyle(theme: ThemeVariables) {
  if (theme.id === "olive-journal") {
    return `box-sizing:border-box;max-width:677px;margin:0 auto;padding:8px;background:#fdfdf8;color:${theme.body};font-family:${theme.font};line-height:1.75;`;
  }
  return `box-sizing:border-box;max-width:677px;margin:0 auto;background:${theme.surface};color:${theme.body};font-family:${theme.font};line-height:1.75;letter-spacing:0.5px;overflow-x:hidden;`;
}

function bodyPadding(theme: ThemeVariables) {
  if (theme.id === "moyu-ticket") {
    return "padding:0 0 4px;";
  }
  if (theme.id === "red-white") {
    return "padding:0 0 4px;";
  }
  return "padding:0 0 4px;";
}

export function renderGzhDesignArticle(input: RenderInput): string {
  const theme = themeFor(input.themeId);
  const blocks = parseMarkdown(input.markdown || input.summary || input.title);
  const headings = blocks
    .filter((block): block is Extract<MarkdownBlock, { type: "heading" }> => block.type === "heading" && block.level === 2)
    .map((block) => block.text);
  let chapterIndex = 0;
  const body = blocks.map((block) => {
    switch (block.type) {
      case "heading":
        if (block.level === 1) {
          return block.text.trim() === input.title.trim() ? "" : subHeading(block.text, theme);
        }
        if (block.level === 2) {
          chapterIndex += 1;
          return chapterHeading(block.text, chapterIndex, theme);
        }
        return subHeading(block.text, theme);
      case "quote":
        return quote(block.text, theme);
      case "list":
        return list(block.items, block.ordered, theme);
      case "code":
        return codeBlock(block, theme);
      case "image":
        return imageCard(block, theme);
      case "paragraph":
        return paragraph(block.text, theme);
    }
  }).filter(Boolean).join("\n");

  return `<article data-gzh-design-theme="${theme.id}" style="${articleStyle(theme)}">
  ${titleDeck(input, theme)}
  ${coverImage(input, theme)}
  ${summaryCard(input, theme)}
  ${tocCard(headings, theme)}
  <section style="${bodyPadding(theme)}" data-gzh-component="article-body">
${body}
  </section>
  ${signature(input, theme)}
</article>`;
}
