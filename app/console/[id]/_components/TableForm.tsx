"use client";

import { useState } from "react";
import type { ColumnInfo, ColumnInput } from "./types";
import { SUPPORTED_COLUMN_TYPES, isIntegerType } from "./types";
import { Modal, Notice, btnPrimary, btnSecondary, inputClass, labelClass } from "./ui";

type Props = {
  open: boolean;
  mode: "create" | "add-column" | "edit-column";
  table?: string;
  columns?: ColumnInfo[];
  initialColumn?: ColumnInput;
  editingColumnName?: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (value: { table?: string; column: ColumnInput; columns?: ColumnInput[]; after?: string }) => void;
};

function emptyColumn(name = ""): ColumnInput {
  return {
    name,
    type: name === "id" ? "int" : "varchar",
    length: name === "id" ? "11" : "255",
    unsigned: false,
    zerofill: false,
    binary: false,
    nullable: name !== "id",
    defaultValue: "",
    collation: "",
    autoIncrement: name === "id",
    primaryKey: name === "id",
    comment: "",
    generatedType: null,
    generationExpression: "",
  };
}

function ColumnEditor({
  value,
  index,
  allowPrimary,
  canRemove,
  initialType,
  onChange,
  onRemove,
}: {
  value: ColumnInput;
  index: number;
  allowPrimary: boolean;
  canRemove: boolean;
  initialType?: string;
  onChange: (value: ColumnInput) => void;
  onRemove: () => void;
}) {
  function change(patch: Partial<ColumnInput>) {
    onChange({ ...value, ...patch });
  }
  const numeric = isIntegerType(value.type) || /^(decimal|float|double|year)$/.test(value.type);
  const character = /^(char|varchar|tinytext|text|mediumtext|longtext)$/.test(value.type);
  const binaryType = /^(char|varchar)$/.test(value.type);
  const supportedType = (SUPPORTED_COLUMN_TYPES as readonly string[]).includes(value.type);

  return (
    <fieldset className="rounded-lg border border-slate-200 p-3">
      <div className="mb-3 flex items-center justify-between">
        <legend className="px-1 text-xs font-semibold text-slate-600">Column {index + 1}</legend>
        {canRemove && (
          <button type="button" className="text-xs text-red-600 hover:underline" onClick={onRemove}>
            Remove column
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label>
          <span className={labelClass}>Name</span>
          <input
            required
            minLength={1}
            maxLength={64}
            pattern="[A-Za-z0-9_]+"
            title="Use only letters, numbers, and underscores."
            value={value.name}
            onChange={(event) => change({ name: event.target.value })}
            className={inputClass}
          />
        </label>
        <label>
          <span className={labelClass}>Type</span>
          <select
            value={value.type}
            onChange={(event) => {
              const nextType = event.target.value;
              const nextNumeric = isIntegerType(nextType) || /^(decimal|float|double|year)$/.test(nextType);
              const nextCharacter = /^(char|varchar|tinytext|text|mediumtext|longtext)$/.test(nextType);
              change({
                type: nextType,
                autoIncrement: isIntegerType(nextType) && value.autoIncrement,
                unsigned: nextNumeric && value.unsigned,
                zerofill: nextNumeric && value.zerofill,
                binary: nextCharacter && value.binary,
                collation: nextCharacter ? value.collation : "",
              });
            }}
            className={inputClass}
          >
            {!supportedType && initialType && <option value={value.type}>{initialType.toUpperCase()}</option>}
            {SUPPORTED_COLUMN_TYPES.map((type) => <option key={type} value={type}>{type.toUpperCase()}</option>)}
          </select>
        </label>
        <label>
          <span className={labelClass}>Length/Values</span>
          <input value={value.length} onChange={(event) => change({ length: event.target.value })} className={inputClass} placeholder="For example: 255 or 10,2" />
        </label>
        <label>
          <span className={labelClass}>Default</span>
          <input
            value={value.defaultValue}
            onChange={(event) => change({ defaultValue: event.target.value })}
            className={inputClass}
            placeholder="Leave blank for no default"
            disabled={Boolean(value.generatedType)}
          />
        </label>
        <label>
          <span className={labelClass}>Collation</span>
          <input
            value={value.collation}
            onChange={(event) => change({ collation: event.target.value, binary: false })}
            className={inputClass}
            placeholder={character ? "For example: utf8mb4_unicode_ci" : "Character columns only"}
            disabled={!character}
          />
        </label>
        <label className="sm:col-span-2 lg:col-span-3">
          <span className={labelClass}>Comments</span>
          <input value={value.comment} onChange={(event) => change({ comment: event.target.value })} className={inputClass} />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
        <span className="w-full font-medium text-slate-500">Attributes</span>
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={value.nullable} onChange={(event) => change({ nullable: event.target.checked })} />
          NULL
        </label>
        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.unsigned || value.zerofill}
            disabled={!numeric}
            onChange={(event) => change({ unsigned: event.target.checked, zerofill: false })}
          />
          UNSIGNED
        </label>
        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.zerofill}
            disabled={!numeric}
            onChange={(event) => change({
              zerofill: event.target.checked,
              unsigned: event.target.checked || value.unsigned,
            })}
          />
          ZEROFILL
        </label>
        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.binary}
            disabled={!binaryType}
            onChange={(event) => change({
              binary: event.target.checked,
              collation: event.target.checked ? "" : value.collation,
            })}
          />
          BINARY
        </label>
        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.autoIncrement}
            disabled={!isIntegerType(value.type) || Boolean(value.generatedType)}
            onChange={(event) => change({ autoIncrement: event.target.checked })}
          />
          AUTO_INCREMENT
        </label>
        {allowPrimary && (
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={value.primaryKey} onChange={(event) => change({ primaryKey: event.target.checked })} />
            PRIMARY KEY
          </label>
        )}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label>
          <span className={labelClass}>Generated column</span>
          <select
            value={value.generatedType ?? ""}
            onChange={(event) => change({
              generatedType: event.target.value === "virtual" || event.target.value === "stored"
                ? event.target.value
                : null,
              autoIncrement: event.target.value ? false : value.autoIncrement,
              defaultValue: event.target.value ? "" : value.defaultValue,
            })}
            className={inputClass}
          >
            <option value="">None</option>
            <option value="virtual">VIRTUAL</option>
            <option value="stored">STORED</option>
          </select>
        </label>
        {value.generatedType && (
          <label className="sm:col-span-2">
            <span className={labelClass}>Generation expression</span>
            <textarea
              required
              value={value.generationExpression}
              onChange={(event) => change({ generationExpression: event.target.value })}
              className={inputClass}
              rows={3}
              placeholder="For example: price * quantity"
            />
          </label>
        )}
      </div>
    </fieldset>
  );
}

export function TableForm({
  open,
  mode,
  table,
  columns = [],
  initialColumn,
  editingColumnName,
  busy,
  error,
  onClose,
  onSubmit,
}: Props) {
  const [tableName, setTableName] = useState("");
  const [definitions, setDefinitions] = useState<ColumnInput[]>(() => [
    initialColumn ?? emptyColumn(mode === "create" ? "id" : ""),
  ]);
  const [after, setAfter] = useState(mode === "edit-column" ? ":KEEP:" : "");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (mode === "create") {
      onSubmit({ table: tableName, columns: definitions, column: definitions[0] });
    } else {
      onSubmit({ column: definitions[0], after: after && after !== ":KEEP:" ? after : undefined });
    }
  }

  const isCreate = mode === "create";
  const isEdit = mode === "edit-column";
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={isCreate ? "Create table" : isEdit ? `Edit column "${editingColumnName ?? ""}"` : `Add column to "${table ?? ""}"`}
    >
      <form onSubmit={submit} className="space-y-4">
        {error && <Notice kind="error">{error}</Notice>}
        {isCreate && (
          <label className="block">
            <span className={labelClass}>Table name</span>
            <input required value={tableName} onChange={(event) => setTableName(event.target.value)} className={inputClass} autoFocus />
          </label>
        )}
        {(mode === "add-column" || isEdit) && (
          <label className="block">
            <span className={labelClass}>{isEdit ? "Move column" : "Position"}</span>
            <select value={after} onChange={(event) => setAfter(event.target.value)} className={inputClass}>
              {isEdit && <option value=":KEEP:">Keep current position</option>}
              {!isEdit && <option value="">At end</option>}
              <option value=":FIRST:">FIRST</option>
              {columns
                .filter((column) => !isEdit || column.name !== editingColumnName)
                .map((column) => <option key={column.name} value={column.name}>AFTER {column.name}</option>)}
            </select>
          </label>
        )}
        <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
          {definitions.map((column, index) => (
            <ColumnEditor
              key={index}
              value={column}
              index={index}
              allowPrimary={isCreate}
              canRemove={isCreate && definitions.length > 1}
              initialType={initialColumn?.type}
              onChange={(next) => setDefinitions((current) => current.map((item, itemIndex) => itemIndex === index ? next : item))}
              onRemove={() => setDefinitions((current) => current.filter((_, itemIndex) => itemIndex !== index))}
            />
          ))}
        </div>
        {isCreate && (
          <button type="button" className={btnSecondary} onClick={() => setDefinitions((current) => [...current, emptyColumn()])}>
            + Add column
          </button>
        )}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
          <button type="button" onClick={onClose} className={btnSecondary} disabled={busy}>Cancel</button>
          <button type="submit" className={btnPrimary} disabled={busy}>
            {busy ? "Saving..." : isCreate ? "Create table" : isEdit ? "Save changes" : "Add column"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
