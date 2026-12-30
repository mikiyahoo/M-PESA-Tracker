import path from "node:path";
import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // PGlite (local dev database) and mammoth ship files Node must load at runtime.
  serverExternalPackages: ["@electric-sql/pglite", "mammoth"],
  // The online demo without a database runs PGlite on the server, which loads these by name.
  outputFileTracingIncludes: { "/**": ["./node_modules/@electric-sql/pglite/dist/*.{wasm,data}", "./samples/*.xlsx"] },
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
};

export default nextConfig;
