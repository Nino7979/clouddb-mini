"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: "USER" | "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
  _count: { databases: number };
};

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
  const [, setServer] = useState<SharedMySQLStatus | null>(null);
  const [, setServerError] = useState("");

  async function loadUsers() {
    const res = await fetch("/api/admin/users");
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    if (res.status === 403) {
      router.push("/console");
      return;
    }
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Không tải được danh sách.");
      return;
    }
    setUsers(data.users);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/admin/users")
      .then(async (res) => {
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        if (res.status === 403) {
          router.push("/console");
          return;
        }
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không tải được danh sách.");
        if (active) setUsers(data.users);
      })
      .catch((requestError: unknown) => {
        if (active)
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Không tải được danh sách.",
          );
      });

    fetch("/api/admin/mysql-server")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok)
          throw new Error(
            data.error || "Không tải được trạng thái MySQL Server.",
          );
        if (active) setServer(data);
      })
      .catch((requestError: unknown) => {
        if (active)
          setServerError(
            requestError instanceof Error
              ? requestError.message
              : "Không tải được trạng thái MySQL Server.",
          );
      });

    return () => {
      active = false;
    };
  }, [router]);

  async function updateUser(
    userId: string,
    payload: { status?: "ACTIVE" | "SUSPENDED"; role?: "USER" | "ADMIN" },
  ) {
    setBusy(userId);
    setError("");
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...payload }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error || "Cập nhật thất bại.");
      else await loadUsers();
    } finally {
      setBusy(null);
    }
  }

  const totalDbs = users.reduce((sum, user) => sum + user._count.databases, 0);

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-neutral-900 font-sans antialiased selection:bg-[#141414] selection:text-white">
      <header className="border-b border-neutral-200 bg-white/90 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center space-x-2 font-bold text-lg tracking-tight text-black"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#141414] inline-block" />
            <span>
              CloudDB{" "}
              <span className="font-normal text-neutral-500">Admin</span>
            </span>
          </Link>
          <div className="flex items-center space-x-4 text-sm font-medium">
            <Link
              href="/console"
              className="text-neutral-600 hover:text-black transition"
            >
              Databases Console
            </Link>
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/auth/logout", { method: "POST" });
                router.push("/");
              }}
              className="border border-neutral-300 bg-white hover:bg-neutral-50 text-black px-3.5 py-1.5 rounded-lg transition"
            >
              Đăng xuất
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-black tracking-tight">
            Quản lý người dùng
          </h1>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Metric label="Tổng người dùng" value={users.length} />
          <Metric label="Databases" value={totalDbs} />
          <Metric
            label="Tài khoản bị khóa"
            value={users.filter((u) => u.status === "SUSPENDED").length}
          />
        </div>

        {error && (
          <p
            role="alert"
            className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5"
          >
            {error}
          </p>
        )}

        <section className="bg-white border border-neutral-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-neutral-50 text-xs font-semibold text-neutral-600 border-b border-neutral-200">
                <tr>
                  <th className="p-4">Người dùng</th>
                  <th className="p-4">Quyền</th>
                  <th className="p-4">Database</th>
                  <th className="p-4">Trạng thái</th>
                  <th className="p-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-neutral-50/70 transition">
                    <td className="p-4">
                      <div className="font-semibold text-black">{u.name}</div>
                      <div className="text-xs text-neutral-500">{u.email}</div>
                    </td>
                    <td className="p-4">
                      <span className="rounded-md bg-neutral-100 border border-neutral-200 px-2 py-0.5 text-xs font-medium text-neutral-700">
                        {u.role}
                      </span>
                    </td>
                    <td className="p-4 font-medium text-neutral-800">
                      {u._count.databases}
                    </td>
                    <td className="p-4">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold border ${
                          u.status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-red-50 text-red-700 border-red-200"
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="p-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busy === u.id}
                        onClick={() =>
                          updateUser(u.id, {
                            status:
                              u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
                          })
                        }
                        className="rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 transition"
                      >
                        {u.status === "ACTIVE" ? "Khóa" : "Mở khóa"}
                      </button>
                      <button
                        type="button"
                        disabled={busy === u.id}
                        onClick={() =>
                          updateUser(u.id, {
                            role: u.role === "ADMIN" ? "USER" : "ADMIN",
                          })
                        }
                        className="rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-black hover:bg-neutral-100 disabled:opacity-50 transition"
                      >
                        {u.role === "ADMIN" ? "Hạ quyền" : "Cấp Admin"}
                      </button>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="p-8 text-center text-neutral-400 text-sm"
                    >
                      Chưa có người dùng.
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

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-white border border-neutral-200 p-5 rounded-xl shadow-xs">
      <div className="text-neutral-500 text-[11px] uppercase font-semibold tracking-wide">
        {label}
      </div>
      <div className="text-3xl font-bold text-black mt-2">{value}</div>
    </div>
  );
}
