import { readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { NextResponse } from "next/server";
import { createRuntimePaths } from "@/modules/runtime/paths";

function contentTypeFor(name: string) {
  switch (extname(name).toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    default:
      return "image/png";
  }
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ name: string }> },
) {
  const { name } = await context.params;
  const safeName = basename(name);
  if (!safeName || safeName !== name) {
    return NextResponse.json({ error: "Cover not found" }, { status: 404 });
  }

  try {
    const bytes = await readFile(join(createRuntimePaths().dataDirectory, "covers", safeName));
    return new Response(bytes, {
      headers: {
        "content-type": contentTypeFor(safeName),
        "cache-control": "private, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "Cover not found" }, { status: 404 });
  }
}
