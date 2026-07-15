import type { NextConfig } from "next";

const configuredDistDirectory =
  process.env.WECHAT_PUBLISHER_NEXT_DIST_DIR?.trim();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["better-sqlite3", "argon2"],
  ...(configuredDistDirectory ? { distDir: configuredDistDirectory } : {}),
};

export default nextConfig;
