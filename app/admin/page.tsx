"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type AdminUser = { id: string; name: string; email: string; role: "USER" | "ADMIN"; status: "ACTIVE" | "SUSPENDED"; createdAt: string; _count: { databases: number } };
type SharedMySQLStatus = {
  status: "NOT_CREATED" | "STARTING" | "RUNNING" | "STOPPED" | "ERROR";
  port: number | null;
  databaseCount: number;
};

export default function AdminDashboard() {
  const router = useRouter();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [server, setServer] = useState<SharedMySQLStatus | null>(null);
  const [serverError, setServerError] = useState("");
  const [serverBusy, setServerBusy] = useState(false);
  async function loadUsers() {
    const res = await fetch("/api/admin/users");
    if (res.status === 401) { router.push("/login"); return; }
    if (res.status === 403) { router.push("/console"); return; }
    const data = await res.json();
    if (!res.ok) { setError(data.error || "Không tải được danh sách."); return; }
    setUsers(data.users);
  }
  async function loadServer() {
    setServerError("");
    try {
      const res = await fetch("/api/admin/mysql-server");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không tải được trạng thái MySQL Server.");
      setServer(data);
    } catch (requestError: unknown) {
      setServerError(requestError instanceof Error ? requestError.message : "Không tải được trạng thái MySQL Server.");
    }
  }
  useEffect(() => {
    let active = true;
    fetch("/api/admin/users")
      .then(async (res) => {
        if (res.status === 401) { router.push("/login"); return; }
        if (res.status === 403) { router.push("/console"); return; }
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không tải được danh sách.");
        if (active) setUsers(data.users);
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : "Không tải được danh sách.");
      });
    fetch("/api/admin/mysql-server")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không tải được trạng thái MySQL Server.");
        if (active) setServer(data);
      })
      .catch((requestError: unknown) => {
        if (active) setServerError(requestError instanceof Error ? requestError.message : "Không tải được trạng thái MySQL Server.");
      });
    return () => { active = false; };
  }, [router]);
  async function handleServerAction(action: "start" | "stop") {
    setServerBusy(true);
    setServerError("");
    try {
      const res = await fetch("/api/admin/mysql-server", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể quản lý MySQL Server.");
      setServer(data.server);
      await loadUsers();
    } catch (requestError: unknown) {
      setServerError(requestError instanceof Error ? requestError.message : "Không thể quản lý MySQL Server.");
    } finally {
      setServerBusy(false);
    }
  }
  async function updateUser(userId: string, payload: { status?: "ACTIVE" | "SUSPENDED"; role?: "USER" | "ADMIN" }) {
    setBusy(userId); setError("");
    try {
      const res = await fetch("/api/admin/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, ...payload }) });
      const data = await res.json();
      if (!res.ok) setError(data.error || "Cập nhật thất bại."); else await loadUsers();
    } finally { setBusy(null); }
  }
  const totalDbs = users.reduce((sum, user) => sum + user._count.databases, 0);
  return <div className="min-h-screen bg-slate-950 text-slate-100">
    <nav className="border-b border-slate-800 px-8 py-4 flex justify-between items-center bg-slate-900/50"><Link href="/" className="font-bold text-lg text-emerald-400">● CloudDB Admin</Link><div className="space-x-4 text-sm"><Link href="/console" className="text-slate-300 hover:text-white">User Console</Link><button onClick={async()=>{await fetch("/api/auth/logout",{method:"POST"});router.push("/login");}} className="text-slate-400 hover:text-white">Đăng xuất</button></div></nav>
    <div className="max-w-6xl mx-auto p-8 space-y-8"><div><h1 className="text-2xl font-bold">Quản lý người dùng</h1><p className="text-slate-400 text-sm">Dữ liệu lấy trực tiếp từ cơ sở dữ liệu hệ thống.</p></div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4"><Metric label="Tổng người dùng" value={users.length}/><Metric label="Databases" value={totalDbs}/><Metric label="Tài khoản bị khóa" value={users.filter(u=>u.status === "SUSPENDED").length}/></div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <section className="rounded-xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-semibold">MySQL Server dùng chung</h2>
            <p className="mt-1 text-sm text-slate-400">
              Trạng thái: <span className="font-medium text-slate-200">{server?.status ?? "Đang tải..."}</span>
              {server?.port && <> · Port {server.port}</>}
              {server && <> · {server.databaseCount} databases</>}
            </p>
            {serverError && <p role="alert" className="mt-2 text-sm text-red-400">{serverError}</p>}
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={serverBusy} onClick={() => void loadServer()} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50">
              Làm mới
            </button>
            {server?.status === "RUNNING" ? (
              <button type="button" disabled={serverBusy} onClick={() => void handleServerAction("stop")} className="rounded-lg bg-amber-600 px-3 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50">
                {serverBusy ? "Đang xử lý..." : "Stop Server"}
              </button>
            ) : (
              <button type="button" disabled={serverBusy || !server} onClick={() => void handleServerAction("start")} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
                {serverBusy ? "Đang xử lý..." : server?.status === "NOT_CREATED" ? "Khởi tạo Server" : "Start Server"}
              </button>
            )}
          </div>
        </div>
      </section>
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800"><tr><th className="p-4">Người dùng</th><th className="p-4">Quyền</th><th className="p-4">Database</th><th className="p-4">Trạng thái</th><th className="p-4 text-right">Thao tác</th></tr></thead><tbody className="divide-y divide-slate-800">{users.map(u=><tr key={u.id}><td className="p-4"><div className="font-medium">{u.name}</div><div className="text-xs text-slate-500">{u.email}</div></td><td className="p-4"><span className="rounded bg-slate-800 px-2 py-1 text-xs">{u.role}</span></td><td className="p-4">{u._count.databases}</td><td className="p-4"><span className={u.status === "ACTIVE" ? "text-emerald-400" : "text-red-400"}>{u.status}</span></td><td className="p-4 text-right space-x-3 whitespace-nowrap"><button disabled={busy===u.id} onClick={()=>updateUser(u.id,{status:u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"})} className="text-amber-400 hover:underline disabled:opacity-50">{u.status === "ACTIVE" ? "Khóa" : "Mở khóa"}</button><button disabled={busy===u.id} onClick={()=>updateUser(u.id,{role:u.role === "ADMIN" ? "USER" : "ADMIN"})} className="text-emerald-400 hover:underline disabled:opacity-50">{u.role === "ADMIN" ? "Hạ quyền" : "Cấp Admin"}</button></td></tr>)}{users.length===0 && <tr><td colSpan={5} className="p-8 text-center text-slate-500">Chưa có người dùng.</td></tr>}</tbody></table></div>
    </div>
  </div>;
}
function Metric({label,value}:{label:string;value:number}) { return <div className="bg-slate-900 border border-slate-800 p-5 rounded-xl"><div className="text-slate-400 text-xs uppercase font-semibold">{label}</div><div className="text-3xl font-bold mt-2">{value}</div></div>; }
