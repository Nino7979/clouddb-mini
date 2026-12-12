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
    e.preventDefault(); setError(""); setLoading(true);
    try {
      const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      const data = await res.json();
      if (!res.ok) { setError(data.error || "Đăng nhập thất bại."); return; }
      router.replace(data.user.role === "ADMIN" ? "/admin" : "/console");
      router.refresh();
    } catch { setError("Không thể kết nối máy chủ."); }
    finally { setLoading(false); }
  }

  return <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
    <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 space-y-6 shadow-xl">
      <div className="space-y-2 text-center"><Link href="/" className="inline-flex items-center space-x-2 font-bold text-xl"><span className="w-2.5 h-2.5 rounded-full bg-emerald-400"/><span>CloudDB <span className="text-emerald-400">Atlas</span></span></Link><h1 className="text-2xl font-bold pt-2">Đăng nhập hệ thống</h1><p className="text-slate-400 text-sm">Đăng nhập bằng email và mật khẩu đã đăng ký</p></div>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div><label className="block text-sm font-medium text-slate-300 mb-1">Email</label><input type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={e=>setEmail(e.target.value)} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-emerald-500"/></div>
        <div><label className="block text-sm font-medium text-slate-300 mb-1">Mật khẩu</label><input type="password" required autoComplete="current-password" placeholder="Mật khẩu" value={password} onChange={e=>setPassword(e.target.value)} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-emerald-500"/></div>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button disabled={loading} type="submit" className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold py-2.5 rounded-lg transition">{loading ? "Đang đăng nhập..." : "Đăng nhập"}</button>
      </form>
      <div className="text-center text-sm text-slate-400">Chưa có tài khoản? <Link href="/register" className="text-emerald-400 hover:underline font-medium">Đăng ký miễn phí</Link></div>
    </div>
  </div>;
}
