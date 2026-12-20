"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiFetch, messageOf } from "./[id]/_components/api";
import type { DbInstance } from "./[id]/_components/types";
import { Notice } from "./[id]/_components/ui";

const inputStyle =
  "w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#141414] focus:outline-none transition";
const labelStyle = "block text-xs font-medium text-neutral-600 mb-1";
const btnPrimaryStyle =
  "inline-flex items-center justify-center rounded-lg bg-[#141414] px-4 py-2 text-sm font-semibold text-white hover:bg-black disabled:opacity-50 transition";
const btnSecondaryStyle =
  "inline-flex items-center justify-center rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 transition";

export default function CloudDashboard() {
  const router = useRouter();
  const [instances, setInstances] = useState<DbInstance[]>([]);
  const [name, setName] = useState("");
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
      .then((items) => {
        if (active) setInstances(items);
      })
      .catch((requestError: unknown) => {
        if (active) setError(messageOf(requestError));
      })
      .finally(() => {
        if (active) setLoadingInstances(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      await apiFetch("/api/databases", {
        method: "POST",
        body: JSON.stringify({ name, engine: "mysql", password }),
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
      await apiFetch(`/api/databases/${encodeURIComponent(instance.id)}`, {
        method: "DELETE",
      });
      setSuccess(`Đã xóa "${instance.name}".`);
      await fetchInstances();
    } catch (requestError: unknown) {
      setError(messageOf(requestError));
    } finally {
      setBusyInstance("");
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-neutral-900 font-sans antialiased selection:bg-[#141414] selection:text-white">
      {/* Header Navigation */}
      <header className="border-b border-neutral-200 bg-white/90 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center space-x-2 font-bold text-lg tracking-tight text-black"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#141414] inline-block" />
            <span>
              CloudDB{" "}
              <span className="font-normal text-neutral-500">Console</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" });
              router.push("/");
            }}
            className={btnSecondaryStyle}
          >
            Đăng xuất
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-black tracking-tight">
            Cloud Console
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            Tạo và quản lý cơ sở dữ liệu MySQL của bạn.
          </p>
        </div>

        {error && (
          <Notice kind="error" onClose={() => setError("")}>
            {error}
          </Notice>
        )}
        {success && (
          <Notice kind="success" onClose={() => setSuccess("")}>
            {success}
          </Notice>
        )}

        {/* Form tạo Database */}
        <form
          onSubmit={handleCreate}
          className="grid items-end gap-4 rounded-xl border border-neutral-200 bg-white p-5 shadow-xs md:grid-cols-4"
        >
          <label>
            <span className={labelStyle}>Database Engine</span>
            <input
              readOnly
              value="MySQL 8.0"
              className="w-full rounded-lg border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-sm text-neutral-600 cursor-default focus:outline-none"
            />
          </label>
          <label>
            <span className={labelStyle}>Tên Database</span>
            <input
              required
              minLength={1}
              maxLength={48}
              pattern="[a-zA-Z0-9_]+"
              placeholder="vd: ecommerce_db"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={inputStyle}
            />
          </label>
          <label>
            <span className={labelStyle}>Mật khẩu kết nối</span>
            <input
              required
              minLength={8}
              maxLength={128}
              type="password"
              placeholder="Tối thiểu 8 ký tự"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={inputStyle}
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className={`${btnPrimaryStyle} min-h-[38px]`}
          >
            {loading ? "Đang khởi tạo..." : "+ Tạo Database"}
          </button>
        </form>

        {/* Bảng danh sách Databases */}
        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-5 py-4">
            <div>
              <h2 className="font-bold text-black">Databases</h2>
              <p className="text-xs text-neutral-500">
                {instances.length} database
              </p>
            </div>
            <button
              type="button"
              className={btnSecondaryStyle}
              disabled={loadingInstances}
              onClick={() => void fetchInstances()}
            >
              ↻ Làm mới
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead className="bg-neutral-50 text-xs font-semibold text-neutral-600 border-b border-neutral-200">
                <tr>
                  <th className="px-5 py-3">Tên DB</th>
                  <th className="px-5 py-3">Engine</th>
                  <th className="px-5 py-3">Kết nối</th>
                  <th className="px-5 py-3">Trạng thái</th>
                  <th className="px-5 py-3 text-right">Hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 text-sm">
                {instances.map((db) => (
                  <tr key={db.id} className="hover:bg-neutral-50/70 transition">
                    <td className="px-5 py-4">
                      <div className="font-semibold text-black">{db.name}</div>
                      <div className="mt-0.5 text-xs text-neutral-400">
                        {db.createdAt
                          ? new Date(db.createdAt).toLocaleString()
                          : "—"}
                      </div>
                      {db.owner && (
                        <div className="mt-0.5 text-xs text-neutral-500">
                          {db.owner.email}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4 font-mono text-xs uppercase text-neutral-700">
                      {db.engine}
                    </td>
                    <td className="px-5 py-4 font-mono text-xs text-neutral-700">
                      <div>
                        <span suppressHydrationWarning>
                          {typeof window === "undefined"
                            ? "localhost"
                            : window.location.hostname}
                        </span>
                        :{db.port}
                      </div>
                      <div className="mt-1 text-neutral-500">
                        User: {db.username}
                      </div>
                      <div className="mt-1 text-neutral-500">
                        Database: {db.databaseName || db.name}
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-block rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                          db.status === "RUNNING"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-amber-200 bg-amber-50 text-amber-700"
                        }`}
                      >
                        {db.status}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                        {db.engine === "mysql" && (
                          <Link
                            href={`/console/${encodeURIComponent(db.id)}`}
                            aria-disabled={db.status !== "RUNNING"}
                            onClick={(event) => {
                              if (db.status !== "RUNNING")
                                event.preventDefault();
                            }}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                              db.status === "RUNNING"
                                ? "border-neutral-300 bg-white text-black hover:bg-neutral-100"
                                : "cursor-not-allowed border-neutral-200 bg-neutral-50 text-neutral-300"
                            }`}
                          >
                            Quản lý
                          </Link>
                        )}
                        {db.shared ? (
                          db.canManageServer && (
                            <button
                              type="button"
                              disabled={busyInstance === db.id}
                              onClick={() =>
                                void handleAction(
                                  db,
                                  db.status === "RUNNING" ? "stop" : "start",
                                )
                              }
                              className={`rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-50 transition ${
                                db.status === "RUNNING"
                                  ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                                  : "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-100"
                              }`}
                            >
                              {busyInstance === db.id
                                ? "Đang xử lý..."
                                : db.status === "RUNNING"
                                  ? "Stop Server"
                                  : "Start Server"}
                            </button>
                          )
                        ) : db.status === "RUNNING" ? (
                          <button
                            type="button"
                            disabled={busyInstance === db.id}
                            onClick={() => void handleAction(db, "stop")}
                            className="rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 transition"
                          >
                            {busyInstance === db.id ? "Đang xử lý..." : "Stop"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyInstance === db.id}
                            onClick={() => void handleAction(db, "start")}
                            className="rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-black hover:bg-neutral-100 disabled:opacity-50 transition"
                          >
                            {busyInstance === db.id ? "Đang xử lý..." : "Start"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyInstance === db.id}
                          onClick={() => void handleDelete(db)}
                          className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 transition"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!loadingInstances && instances.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-5 py-12 text-center text-sm text-neutral-400"
                    >
                      Chưa có database nào. Tạo database đầu tiên ở phía trên.
                    </td>
                  </tr>
                )}
                {loadingInstances && instances.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-5 py-12 text-center text-sm text-neutral-400"
                    >
                      Đang tải database...
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
