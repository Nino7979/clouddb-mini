"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function AdminNavLink() {
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user?.role === "ADMIN") {
          setIsAdmin(true);
        }
      })
      .catch(() => {
        setIsAdmin(false);
      });
  }, []);

  if (!isAdmin) {
    return (
      <span
        aria-disabled="true"
        title="Chỉ dành cho tài khoản Admin"
        className="text-neutral-300 cursor-not-allowed select-none"
      >
        Quản trị
      </span>
    );
  }

  return (
    <Link href="/admin" className="hover:text-black transition">
      Quản trị
    </Link>
  );
}
