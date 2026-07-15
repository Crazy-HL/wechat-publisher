import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { settings: { react: { version: "19.2.7" } } },
  { files: ["**/*.config.mjs"], rules: { "import/no-anonymous-default-export": "off" } },
  globalIgnores([".next/**", "coverage/**", "data/**"]),
]);
