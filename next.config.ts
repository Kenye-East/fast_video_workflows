import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: {
    ignoreIssue: [
      {
        path: "**/next.config.ts",
        title: "Encountered unexpected file in NFT list",
      },
    ],
  },
  // Transformers.js 在浏览器端通过 dynamic import 加载，服务端不打包。
  serverExternalPackages: ["@huggingface/transformers"],
  // BGM 配乐走 public/bgm/，给 crossOrigin 资源放行；其他业务产物已切换为
  // 内存 BlobStore，通过同源 /api/stream/<folder>/<id> 拉取，无需 CORS 头。
  async headers() {
    return [
      {
        source: "/bgm/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, HEAD, OPTIONS" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
