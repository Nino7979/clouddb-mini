"use client";

import { ReactNode, useEffect } from "react";

/** Hộp thoại dùng chung: hiển thị nội dung form, đóng bằng ESC hoặc nút Hủy. */
export function Modal({
  title,
  open,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-y-auto"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`my-8 w-full ${wide ? "max-w-3xl" : "max-w-lg"} rounded-xl bg-white shadow-xl border border-neutral-200`}
      >
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3">
          <h2 className="text-base font-semibold text-black">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="text-neutral-400 hover:text-black text-xl leading-none px-1 transition"
          >
            ×
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/** Thông báo lỗi / thành công dùng trong các tab. */
export function Notice({
  kind,
  children,
  onClose,
}: {
  kind: "error" | "success" | "info";
  children: ReactNode;
  onClose?: () => void;
}) {
  const styles = {
    error: "border-red-200 bg-red-50 text-red-700",
    success: "border-emerald-200 bg-emerald-50 text-emerald-700",
    info: "border-neutral-200 bg-neutral-50 text-neutral-700",
  }[kind];

  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm ${styles}`}
    >
      <div className="whitespace-pre-wrap break-words">{children}</div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thông báo"
          className="opacity-60 hover:opacity-100"
        >
          ×
        </button>
      )}
    </div>
  );
}

export const inputClass =
  "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-[#141414] disabled:bg-neutral-100 disabled:text-neutral-500 transition";

export const labelClass = "block text-xs font-medium text-neutral-600 mb-1";

export const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#141414] px-3.5 py-2 text-sm font-semibold text-white hover:bg-black disabled:opacity-50 transition";

export const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 transition";

export const btnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 transition";

/** Hiển thị một giá trị ô dữ liệu trong lưới. */
export function CellValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) {
    return <span className="italic text-neutral-400">NULL</span>;
  }
  if (typeof value === "object") {
    return <span className="font-mono text-xs">{JSON.stringify(value)}</span>;
  }
  const text = String(value);
  if (text === "")
    return <span className="italic text-neutral-400">(trống)</span>;
  return (
    <span
      className="whitespace-pre-wrap break-all"
      title={text.length > 120 ? text : undefined}
    >
      {text}
    </span>
  );
}
