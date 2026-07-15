import type { NextConfig } from "next";
const nextConfig: NextConfig = { reactStrictMode: true, serverExternalPackages: ["better-sqlite3", "argon2"] };
export default nextConfig;
