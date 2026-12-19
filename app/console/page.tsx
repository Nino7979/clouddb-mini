"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiFetch, messageOf } from "./[id]/_components/api";
import type { DbInstance } from "./[id]/_components/types";
import { btnPrimary, btnSecondary, inputClass, labelClass, Notice } from "./[id]/_components/ui";

export default function CloudDashboard() {
  const router = useRouter();
  const [instances, setInstances] = useState<DbInstance[]>([]);
  const [name, setName] = useState("");
  const [engine, setEngine] = useState("mysql");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingInstances, setLoadingInstances] = useState(true);
  const [busyInstance, setBusyInstance] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const fetchInstances = useCallback(async () => {
    setError("");
    setLoadingInstances(true);
    try {
      setInstances(await apiFetch<DbInstance[]>("/api/databases"));
    } catch (requestError: unknown) {
      setError(messageOf(requestError));
    } finally {
      setLoadingInstances(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<DbInstance[]>("/api/databases")
      .then((items) => { if (active) setInstances(items); })
      .catch((requestError: unknown) => { if (active) setError(messageOf(requestError)); })
      .finally(() => { if (active) setLoadingInstances(false); });
    return () => { active = false; };
  }, []);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      await apiFetch("/api/databases", {
        method: "POST",
        body: JSON.stringify({ name, engine, password }),
      });
      setName("");
      setPassword("");
      setSuccess(`Database "${name}" đã được khởi tạo.`);
      await fetchInstances();
    } catch (requestError: unknown) {
      setError(messageOf(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function handleAction(instance: DbInstance, action: "start" | "stop") {
    setBusyInstance(instance.id);
    setError("");
    setSuccess("");
    try {
      await apiFetch(`/api/databases/${encodeURIComponent(instance.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      setSuccess(
        instance.shared
          ? `Đã ${action === "start" ? "khởi động" : "dừng"} MySQL Server dùng chung.`
          : `Đã ${action === "start" ? "khởi động" : "dừng"} "${instance.name}".`,
      );
      await fetchInstances();
    } catch (requestError: unknown) {
      setError(messageOf(requestError));
    } finally {
      setBusyInstance("");
    }
  }

  async function handleDelete(instance: DbInstance) {
    const confirmation = instance.shared
      ? `Xóa database "${instance.name}" và toàn bộ dữ liệu của nó? MySQL Server dùng chung vẫn tiếp tục chạy.`
      : `Xóa "${instance.name}" sẽ dừng container và xóa toàn bộ dữ liệu. Bạn có chắc chắn?`;
    if (!window.confirm(confirmation)) return;
    setBusyInstance(instance.id);
    setError("");
    setSuccess("");
    try {
      await apiFetch(`/api/databases/${encodeURIComponent(instance.id)}`, { method: "DELETE" });
      setSuccess(`Đã xóa "${instance.name}".`);
      await fetchInstances();
    } catch (requestError: unknown) {
      setError(messageOf(requestError));
    } finally {
      setBusyInstance("");
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 p-4 text-slate-800 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link href="/" className="text-sm font-semibold text-blue-700 hover:underline">CloudDB</Link>
            <h1 className="mt-1 text-3xl font-bold text-slate-900">Cloud Console</h1>
          </div>
          <button
            type="button"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" });
                router.push("/login");
            }}
            className={btnSecondary}
          >
            Đăng xuất
          </button>
        </header>

        {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
        {success && <Notice kind="success" onClose={() => setSuccess("")}>{success}</Notice>}

        <form onSubmit={handleCreate} className="grid items-end gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-4">
          <label>
            <span className={labelClass}>Database Engine</span>
            <select value={engine} onChange={(event) => setEngine(event.target.value)} className={inputClass}>
              <option value="mysql">MySQL 8.0</option>
              <option value="postgres">PostgreSQL 16</option>
            </select>
          </label>
          <label>
            <span className={labelClass}>Tên Database</span>
            <input required minLength={1} maxLength={48} pattern="[a-zA-Z0-9_]+" placeholder="vd: ecommerce_db" value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />
          </label>
          <label>
            <span className={labelClass}>Mật khẩu kết nối</span>
            <input required minLength={8} maxLength={128} type="password" placeholder="Tối thiểu 8 ký tự" value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} />
          </label>
          <button type="submit" disabled={loading} className={`${btnPrimary} min-h-10`}>
            {loading ? "Đang khởi tạo..." : "+ Tạo Database"}
          </button>
        </form>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-semibold text-slate-900">Databases</h2>
              <p className="text-xs text-slate-500">{instances.length} database</p>
            </div>
            <button type="button" className={btnSecondary} disabled={loadingInstances} onClick={() => void fetchInstances()}>
              ↻ Làm mới
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Tên DB</th>
                  <th className="px-5 py-3">Engine</th>
                  <th className="px-5 py-3">Kết nối</th>
                  <th className="px-5 py-3">Trạng thái</th>
                  <th className="px-5 py-3 text-right">Hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {instances.map((db) => (
                  <tr key={db.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-4">
                      <div className="font-semibold text-slate-900">{db.name}</div>
                      <div className="mt-0.5 text-xs text-slate-400">{db.createdAt ? new Date(db.createdAt).toLocaleString() : "—"}</div>
                      {db.owner && <div className="mt-0.5 text-xs text-slate-500">{db.owner.email}</div>}
                    </td>
                    <td className="px-5 py-4 font-mono text-xs uppercase">{db.engine}</td>
                    <td className="px-5 py-4 font-mono text-xs">
                      <div>
                        <span suppressHydrationWarning>{typeof window === "undefined" ? "localhost" : window.location.hostname}</span>:{db.port}
                      </div>
                      <div className="mt-1 text-slate-400">User: {db.username}</div>
                      <div className="mt-1 text-slate-400">Database: {db.databaseName || db.name}</div>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${db.status === "RUNNING" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                        {db.status}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-3 whitespace-nowrap">
                        {db.engine === "mysql" && (
                          <Link
                            href={`/console/${encodeURIComponent(db.id)}`}
                            aria-disabled={db.status !== "RUNNING"}
                            onClick={(event) => { if (db.status !== "RUNNING") event.preventDefault(); }}
                            className={`font-medium ${db.status === "RUNNING" ? "text-blue-700 hover:underline" : "cursor-not-allowed text-slate-300"}`}
                          >
                            Quản lý
                          </Link>
                        )}
                        {db.shared ? (
                          db.canManageServer && instances.find((item) => item.shared)?.id === db.id && (
                            <button
                              type="button"
                              disabled={busyInstance === db.id}
                              onClick={() => void handleAction(db, db.status === "RUNNING" ? "stop" : "start")}
                              className={db.status === "RUNNING" ? "text-amber-700 hover:underline disabled:opacity-50" : "text-emerald-700 hover:underline disabled:opacity-50"}
                            >
                              {busyInstance === db.id
                                ? "Đang xử lý..."
                                : db.status === "RUNNING"
                                  ? "Stop MySQL Server"
                                  : "Start MySQL Server"}
                            </button>
                          )
                        ) : db.status === "RUNNING" ? (
                          <button type="button" disabled={busyInstance === db.id} onClick={() => void handleAction(db, "stop")} className="text-amber-700 hover:underline disabled:opacity-50">
                            {busyInstance === db.id ? "Đang xử lý..." : "Stop"}
                          </button>
                        ) : (
                          <button type="button" disabled={busyInstance === db.id} onClick={() => void handleAction(db, "start")} className="text-emerald-700 hover:underline disabled:opacity-50">
                            {busyInstance === db.id ? "Đang xử lý..." : "Start"}
                          </button>
                        )}
                        <button type="button" disabled={busyInstance === db.id} onClick={() => void handleDelete(db)} className="text-red-600 hover:underline disabled:opacity-50">Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!loadingInstances && instances.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-12 text-center text-sm text-slate-400">Chưa có database nào. Tạo database đầu tiên ở phía trên.</td></tr>
                )}
                {loadingInstances && instances.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-12 text-center text-sm text-slate-400">Đang tải database...</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <p className="text-center text-xs text-slate-400">MySQL dùng chung một Docker Server; mỗi database có schema và tài khoản riêng.</p>
      </div>
    </div>
  );
}
