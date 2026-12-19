"use client";

import { useMemo, useState } from "react";
import type { ColumnInfo } from "./types";
import { isLongTextType } from "./types";
import { Modal, Notice, btnPrimary, btnSecondary, inputClass } from "./ui";

type CellState = { value: string; isNull: boolean; useDefault: boolean };

export type RowFormProps = {
  open: boolean;
  mode: "insert" | "edit";
  table: string;
  columns: ColumnInfo[];
  initial?: Record<string, unknown> | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (values: Record<string, unknown>) => void;
};

function toCellState(value: unknown): CellState {
  if (value === null || value === undefined) return { value: "", isNull: true, useDefault: false };
  if (typeof value === "object") return { value: JSON.stringify(value), isNull: false, useDefault: false };
  return { value: String(value), isNull: false, useDefault: false };
}

/** Form thêm mới / chỉnh sửa một bản ghi, dựng động theo cấu trúc bảng. */
export function RowForm({
  open,
  mode,
  table,
  columns,
  initial,
  busy,
  error,
  onClose,
  onSubmit,
}: RowFormProps) {
  const editableColumns = useMemo(
    () =>
      mode === "insert"
        ? columns.filter((column) => !/auto_increment/i.test(column.extra))
        : columns,
    [columns, mode],
  );

  const [cells, setCells] = useState<Record<string, CellState>>(() => {
    const next: Record<string, CellState> = {};
    for (const column of editableColumns) {
      const current = initial ? initial[column.name] : null;
      const cell = initial
        ? toCellState(current)
        : { value: "", isNull: false, useDefault: column.defaultValue !== null };
      next[column.name] = column.nullable ? cell : { ...cell, isNull: false };
    }
    return next;
  });

  function update(name: string, patch: Partial<CellState>) {
    setCells((prev) => ({ ...prev, [name]: { ...prev[name], ...patch } }));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const values: Record<string, unknown> = {};
    for (const column of editableColumns) {
      const cell = cells[column.name] ?? { value: "", isNull: false, useDefault: false };
      if (cell.useDefault) continue;
      values[column.name] = column.nullable && cell.isNull ? null : cell.value;
    }
    onSubmit(values);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={mode === "insert" ? `Chèn bản ghi mới vào "${table}"` : `Sửa bản ghi trong "${table}"`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Notice kind="error">{error}</Notice>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {editableColumns.map((column) => {
            const cell = cells[column.name] ?? { value: "", isNull: false, useDefault: false };
            return (
              <div key={column.name} className={isLongTextType(column.dataType) ? "md:col-span-2" : ""}>
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">{column.name}</span>
                  <span className="font-mono text-[10px] uppercase text-slate-400">
                    {column.columnType}
                    {column.nullable ? "" : " • NOT NULL"}
                  </span>
                </div>

                {isLongTextType(column.dataType) ? (
                  <textarea
                    rows={3}
                    value={cell.isNull ? "" : cell.value}
                    disabled={cell.isNull || cell.useDefault}
                    onChange={(event) => update(column.name, { value: event.target.value })}
                    className={`${inputClass} font-mono`}
                    placeholder={cell.isNull ? "NULL" : ""}
                  />
                ) : (
                  <input
                    type="text"
                    value={cell.isNull ? "" : cell.value}
                    disabled={cell.isNull || cell.useDefault}
                    onChange={(event) => update(column.name, { value: event.target.value })}
                    className={`${inputClass} font-mono`}
                    placeholder={cell.isNull ? "NULL" : column.defaultValue ?? ""}
                  />
                )}

                {column.nullable && (
                  <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                    <input
                      type="checkbox"
                      checked={cell.isNull}
                      onChange={(event) => update(column.name, {
                        isNull: event.target.checked,
                        useDefault: false,
                      })}
                      className="h-3.5 w-3.5 rounded border-slate-300"
                    />
                    NULL
                  </label>
                )}
                {mode === "insert" && column.defaultValue !== null && (
                  <label className="mt-1 ml-3 inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                    <input
                      type="checkbox"
                      checked={cell.useDefault}
                      onChange={(event) =>
                        update(column.name, {
                          useDefault: event.target.checked,
                          isNull: false,
                        })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300"
                    />
                    Mặc định ({column.defaultValue})
                  </label>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
          <button type="button" onClick={onClose} className={btnSecondary} disabled={busy}>
            Hủy
          </button>
          <button type="submit" className={btnPrimary} disabled={busy}>
            {busy ? "Đang lưu..." : mode === "insert" ? "Chèn bản ghi" : "Lưu thay đổi"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
