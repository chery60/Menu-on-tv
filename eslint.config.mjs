import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // Builds beside it (NEXT_DIST_DIR).
    ".next-*/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Made by trail on each machine, and ignored by git.
    ".trail/statusline.cjs",
    // Vendored hairline engine, kept byte for byte.
    "src/components/home/hairline/kernel.mjs",
  ]),
]);

export default eslintConfig;
