import type { NextConfig } from "next";

const config: NextConfig = {
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"] } } },
  outputFileTracingIncludes: { "/*": ["./samples/**/*"] },
  serverExternalPackages: ["exceljs", "pg"],
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};
export default config;
