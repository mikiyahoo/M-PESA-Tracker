import path from "node:path";
import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // PGlite (local dev database) and mammoth ship files Node must load at runtime.
  serverExternalPackages: ["@electric-sql/pglite", "mammoth"],
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
};

export default nextConfig;
