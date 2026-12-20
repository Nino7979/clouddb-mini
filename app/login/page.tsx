"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Đăng nhập thất bại.");
        return;
      }
      router.replace(data.user.role === "ADMIN" ? "/admin" : "/console");
      router.refresh();
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-neutral-900 font-sans antialiased flex items-center justify-center p-6 selection:bg-[#141414] selection:text-white">
      <div className="w-full max-w-md bg-white border border-neutral-200 rounded-xl p-8 space-y-6 shadow-xs">
        <div className="space-y-2 text-center">
          <Link
            href="/"
            className="inline-flex items-center space-x-2 font-bold text-lg tracking-tight text-black"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#141414] inline-block" />
            <span>
              CloudDB <span className="font-normal text-neutral-500">Demo</span>
            </span>
          </Link>
          <h1 className="text-2xl font-bold text-black pt-1">
            Đăng nhập hệ thống
          </h1>
          <p className="text-neutral-500 text-sm">
            Đăng nhập bằng email và mật khẩu đã đăng ký
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-neutral-700 mb-1">
              Email
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-white border border-neutral-300 rounded-lg px-3.5 py-2.5 text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-[#141414] transition"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-neutral-700 mb-1">
              Mật khẩu
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              placeholder="Mật khẩu"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-white border border-neutral-300 rounded-lg px-3.5 py-2.5 text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-[#141414] transition"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
            >
              {error}
            </p>
          )}

          <button
            disabled={loading}
            type="submit"
            className="w-full bg-[#141414] hover:bg-black disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg text-sm transition"
          >
            {loading ? "Đang đăng nhập..." : "Đăng nhập"}
          </button>
        </form>

        <div className="text-center text-sm text-neutral-500">
          Chưa có tài khoản?{" "}
          <Link
            href="/register"
            className="text-black hover:underline font-medium"
          >
            Đăng ký tài khoản
          </Link>
        </div>
      </div>
    </div>
  );
}
