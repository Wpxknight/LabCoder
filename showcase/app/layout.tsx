import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("http://ffhub.cc/labcoder/"),
  title: "LabCoder — Coding Agent Run Explorer",
  description: "面向科研代码仓库的轻量 Coding Agent Harness：可恢复、可验证、可审计。",
  openGraph: {
    title: "LabCoder — Coding Agent Run Explorer",
    description: "查看 Coding Agent 的工具调用、Diff、Checkpoint 与 Benchmark 证据链。",
    type: "website",
    images: [{ url: "/labcoder/og.png", width: 1536, height: 1024, alt: "LabCoder Coding Agent Run Explorer" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "LabCoder — Coding Agent Run Explorer",
    description: "可恢复、可验证、可审计的 Coding Agent Harness。",
    images: ["/labcoder/og.png"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
