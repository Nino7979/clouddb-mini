"use client";

import { useState, useEffect } from "react";

interface DbInstance {
  id: string;
  name: string;
  engine: string;
  port: number;
  username: string;
  status: string;
}

export default function CloudDashboard() {
  const [instances, setInstances] = useState<DbInstance[]>([]);
  const [name, setName] = useState("");
  const [engine, setEngine] = useState("mysql");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const fetchInstances = async () => {
    const res = await fetch("/api/databases");
    if (res.status === 401) { window.location.href = "/login"; return; }
    const data = await res.json();
    setInstances(Array.isArray(data) ? data : []);
  };

  useEffect(() => {
    let isMounted = true;
    fetch("/api/databases")
      .then((res) => { if (res.status === 401) { window.location.href = "/login"; return null; } return res.json(); })
      .then((data) => { if (isMounted && Array.isArray(data)) setInstances(data); });
    return () => {
      isMounted = false;
    };
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, engine, password }),
      });
      if (res.ok) {
        setName("");
        setPassword("");
        fetchInstances();
      } else {
        const err = await res.json();
        alert("Lỗi: " + err.error);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (id: string, action: "start" | "stop") => {
    await fetch(`/api/databases/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    fetchInstances();
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Xóa database này sẽ mất toàn bộ dữ liệu. Bạn chắc chắn chứ?"))
      return;
    await fetch(`/api/databases/${id}`, { method: "DELETE" });
    fetchInstances();
  };

  return (
    <div className="min-h-screen bg-slate-50 p-8 text-slate-800">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="flex items-start justify-between gap-4">
          <div>
          <h1 className="text-3xl font-bold text-slate-900">
            Mini Cloud DBaaS
          </h1>
          <p className="text-slate-500">
            Hệ thống cấp phát cơ sở dữ liệu tự động trên nền tảng Docker
          </p>
          </div>
          <button onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/login"; }} className="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-white">Đăng xuất</button>
        </div>

        <form
          onSubmit={handleCreate}
          className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-4 items-end"
        >
          <div>
            <label className="block text-sm font-medium mb-1">
              Database Engine
            </label>
            <select
              value={engine}
              onChange={(e) => setEngine(e.target.value)}
              className="w-full border border-slate-300 rounded-lg p-2.5 bg-white"
            >
              <option value="mysql">MySQL 8.0</option>
              <option value="postgres">PostgreSQL 16</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium mb-1">
              Tên Database
            </label>
            <input
              type="text"
              required
              placeholder="vd: ecommerce_db"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full border border-slate-300 rounded-lg p-2"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1">
              Mật khẩu Root
            </label>
            <input
              type="password"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-slate-300 rounded-lg p-2"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 px-4 rounded-lg disabled:opacity-50 transition"
          >
            {loading ? "Đang khởi tạo..." : "+ Tạo Database"}
          </button>
        </form>

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-100 border-b border-slate-200 text-sm text-slate-600">
              <tr>
                <th className="p-4">Tên DB</th>
                <th className="p-4">Engine</th>
                <th className="p-4">Thông tin kết nối (Host / Port)</th>
                <th className="p-4">Trạng thái</th>
                <th className="p-4 text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {instances.map((db) => (
                <tr key={db.id} className="hover:bg-slate-50">
                  <td className="p-4 font-semibold">{db.name}</td>
                  <td className="p-4 uppercase font-mono text-xs">
                    {db.engine}
                  </td>
                  <td className="p-4 font-mono text-xs space-y-1">
                    <div>
                      Host:{" "}
                      <span className="text-blue-600">
                        {typeof window !== "undefined"
                          ? window.location.hostname
                          : "localhost"}
                      </span>{" "}
                      | Port: <span className="font-bold">{db.port}</span>
                    </div>
                    <div className="text-slate-500">User: {db.username}</div>
                  </td>
                  <td className="p-4">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                        db.status === "RUNNING"
                          ? "bg-green-100 text-green-700"
                          : "bg-amber-100 text-amber-700"
                      }`}
                    >
                      {db.status}
                    </span>
                  </td>
                  <td className="p-4 text-right space-x-2">
                    {db.status === "RUNNING" ? (
                      <button
                        onClick={() => handleAction(db.id, "stop")}
                        className="text-amber-600 hover:underline"
                      >
                        Stop
                      </button>
                    ) : (
                      <button
                        onClick={() => handleAction(db.id, "start")}
                        className="text-green-600 hover:underline"
                      >
                        Start
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(db.id)}
                      className="text-red-600 hover:underline"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {instances.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-400">
                    Chưa có database nào được khởi tạo.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
