import type { NextConfig } from "next";

const configuredDistDirectory =
  process.env.WECHAT_PUBLISHER_NEXT_DIST_DIR?.trim();
const configuredTurbopackRoot =
  process.env.WECHAT_PUBLISHER_NEXT_PROJECT_ROOT?.trim();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["better-sqlite3", "argon2"],
  ...(configuredDistDirectory ? { distDir: configuredDistDirectory } : {}),
  ...(configuredTurbopackRoot
    ? { turbopack: { root: configuredTurbopackRoot } }
    : {}),
};

export default nextConfig;
