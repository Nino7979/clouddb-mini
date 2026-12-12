"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [error, setError] = useState(""); const [loading, setLoading] = useState(false);
  async function handleRegister(e: React.FormEvent) {
    e.preventDefault(); setError(""); setLoading(true);
    try {
      const res = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, email, password }) });
      const data = await res.json();
      if (!res.ok) { setError(data.error || "Đăng ký thất bại."); return; }
      router.replace("/console"); router.refresh();
    } catch { setError("Không thể kết nối máy chủ."); }
    finally { setLoading(false); }
  }
  return <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6"><div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 space-y-6 shadow-xl">
    <div className="space-y-2 text-center"><Link href="/" className="inline-flex items-center space-x-2 font-bold text-xl"><span className="w-2.5 h-2.5 rounded-full bg-emerald-400"/><span>CloudDB <span className="text-emerald-400">Atlas</span></span></Link><h1 className="text-2xl font-bold pt-2">Tạo tài khoản Cloud</h1><p className="text-slate-400 text-sm">Tài khoản mới mặc định có quyền User</p></div>
    <form onSubmit={handleRegister} className="space-y-4">
      <div><label className="block text-sm font-medium text-slate-300 mb-1">Họ và tên</label><input value={name} onChange={e=>setName(e.target.value)} type="text" required minLength={2} maxLength={80} autoComplete="name" placeholder="Nguyễn Văn A" className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-emerald-500"/></div>
      <div><label className="block text-sm font-medium text-slate-300 mb-1">Email</label><input value={email} onChange={e=>setEmail(e.target.value)} type="email" required autoComplete="email" placeholder="you@example.com" className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-emerald-500"/></div>
      <div><label className="block text-sm font-medium text-slate-300 mb-1">Mật khẩu</label><input value={password} onChange={e=>setPassword(e.target.value)} type="password" required minLength={8} maxLength={128} autoComplete="new-password" placeholder="Tối thiểu 8 ký tự" className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-emerald-500"/></div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <button disabled={loading} type="submit" className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold py-2.5 rounded-lg transition">{loading ? "Đang tạo tài khoản..." : "Đăng ký tài khoản"}</button>
    </form>
    <div className="text-center text-sm text-slate-400">Đã có tài khoản? <Link href="/login" className="text-emerald-400 hover:underline font-medium">Đăng nhập</Link></div>
  </div></div>;
}
