"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ApiError, apiFetch, messageOf } from "./api";
import { RowForm } from "./RowForm";
import { TableForm } from "./TableForm";
import type {
  ColumnInfo,
  ColumnInput,
  DbInstance,
  IndexInfo,
  QueryResult,
  TableData,
  TableSummary,
  TabKey,
} from "./types";
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  CellValue,
  inputClass,
  labelClass,
  Modal,
  Notice,
} from "./ui";

type SchemaResponse = { schemas: string[]; current: string };
type TableListResponse = { database: string; tables: TableSummary[] };
type SqlResponse = { database: string; results: QueryResult[] };
type NoticeState = { kind: "error" | "success" | "info"; message: string };
type RenameTarget = { kind: "table" };
type ManagerTab = TabKey | "operations" | "database";
type SidebarTreeState = {
  expandedDatabaseIds: string[];
  expandedTableKeys: string[];
};

const SIDEBAR_TREE_STATE_KEY = "dbaas-mini:sidebar-tree-state";
const TAB_ITEMS: { key: ManagerTab; label: string }[] = [
  { key: "database", label: "Database" },
  { key: "browse", label: "Duyệt" },
  { key: "structure", label: "Structure" },
  { key: "sql", label: "SQL" },
  { key: "transfer", label: "Nhập / Xuất" },
  { key: "operations", label: "Thao tác" },
];

function isSidebarTreeState(value: unknown): value is SidebarTreeState {
  if (
    typeof value !== "object" ||
    value === null ||
    !("expandedDatabaseIds" in value) ||
    !("expandedTableKeys" in value)
  ) {
    return false;
  }
  const { expandedDatabaseIds, expandedTableKeys } = value;
  return (
    Array.isArray(expandedDatabaseIds) &&
    expandedDatabaseIds.every((id) => typeof id === "string") &&
    Array.isArray(expandedTableKeys) &&
    expandedTableKeys.every((key) => typeof key === "string")
  );
}

function readSidebarTreeState(): {
  state: SidebarTreeState | null;
  error: string | null;
} {
  try {
    const stored = sessionStorage.getItem(SIDEBAR_TREE_STATE_KEY);
    if (!stored) return { state: null, error: null };
    const parsed: unknown = JSON.parse(stored);
    if (!isSidebarTreeState(parsed)) {
      return { state: null, error: "Saved sidebar state is invalid." };
    }
    return { state: parsed, error: null };
  } catch (error: unknown) {
    return { state: null, error: messageOf(error) };
  }
}

function rowKey(row: Record<string, unknown>, primaryKey: string[]) {
  return JSON.stringify(
    primaryKey.length ? primaryKey.map((key) => row[key]) : row,
  );
}

function quotedName(name: string) {
  return `\`${name.replace(/`/g, "``")}\``;
}

function columnToInput(column: ColumnInfo): ColumnInput {
  const length = column.columnType.match(/^[^(]+\((\d+(?:,\d+)?)\)/)?.[1] ?? "";
  const generatedType = /STORED GENERATED/i.test(column.extra)
    ? "stored"
    : /VIRTUAL GENERATED/i.test(column.extra)
      ? "virtual"
      : null;
  const zerofill = /\bzerofill\b/i.test(column.columnType);
  return {
    name: column.name,
    type: column.dataType.toLowerCase(),
    length,
    unsigned: /\bunsigned\b/i.test(column.columnType),
    zerofill,
    binary: false,
    nullable: column.nullable,
    defaultValue: column.defaultValue ?? "",
    collation: column.collation ?? "",
    autoIncrement: /auto_increment/i.test(column.extra),
    primaryKey: false,
    comment: column.comment,
    generatedType,
    generationExpression: column.generationExpression,
  };
}

export default function DatabaseManager({ id }: { id: string }) {
  const router = useRouter();
  const [instance, setInstance] = useState<DbInstance | null>(null);
  const [databases, setDatabases] = useState<DbInstance[]>([]);
  const [selectedSchema, setSelectedSchema] = useState("");
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [treeTables, setTreeTables] = useState<Record<string, TableSummary[]>>(
    {},
  );
  const [treeColumns, setTreeColumns] = useState<Record<string, ColumnInfo[]>>(
    {},
  );
  const [treeColumnErrors, setTreeColumnErrors] = useState<
    Record<string, string>
  >({});
  const [expandedDatabases, setExpandedDatabases] = useState<Set<string>>(
    new Set(),
  );
  const [expandedTreeTables, setExpandedTreeTables] = useState<Set<string>>(
    new Set(),
  );
  const [loadingTreeDatabases, setLoadingTreeDatabases] = useState<Set<string>>(
    new Set(),
  );
  const [loadingTreeTables, setLoadingTreeTables] = useState<Set<string>>(
    new Set(),
  );
  const [selectedTable, setSelectedTable] = useState("");
  const [highlightedColumn, setHighlightedColumn] = useState("");
  const structureColumnRefs = useRef(new Map<string, HTMLTableRowElement>());
  const [tableData, setTableData] = useState<TableData | null>(null);
  const [tab, setTab] = useState<ManagerTab>("database");
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [loadingInstance, setLoadingInstance] = useState(true);
  const [loadingTables, setLoadingTables] = useState(false);
  const [loadingTable, setLoadingTable] = useState(false);
  const [schemaFilter, setSchemaFilter] = useState("");
  const [tableFilter, setTableFilter] = useState("");
  const [databaseModalMode, setDatabaseModalMode] = useState<
    "create" | "rename" | null
  >(null);
  const [databaseTarget, setDatabaseTarget] = useState<DbInstance | null>(null);
  const [newDatabaseName, setNewDatabaseName] = useState("");
  const [databaseBusy, setDatabaseBusy] = useState(false);
  const [queryInput, setQueryInput] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [order, setOrder] = useState<string | null>(null);
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const [tableRevision, setTableRevision] = useState(0);
  const [tableListRevision, setTableListRevision] = useState(0);
  const [schemaModal, setSchemaModal] = useState<"create" | "delete" | null>(
    null,
  );
  const [schemaName, setSchemaName] = useState("");
  const [schemaCollation, setSchemaCollation] = useState("");
  const [schemaBusy, setSchemaBusy] = useState(false);
  const [tableFormMode, setTableFormMode] = useState<
    "create" | "add-column" | "edit-column" | null
  >(null);
  const [editingColumn, setEditingColumn] = useState<ColumnInfo | null>(null);
  const [tableFormBusy, setTableFormBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [rowForm, setRowForm] = useState<{
    mode: "insert" | "edit";
    row?: Record<string, unknown>;
  } | null>(null);
  const [rowBusy, setRowBusy] = useState(false);
  const [rowError, setRowError] = useState("");
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [indexModalOpen, setIndexModalOpen] = useState(false);
  const [indexName, setIndexName] = useState("");
  const [indexUnique, setIndexUnique] = useState(false);
  const [indexColumns, setIndexColumns] = useState<string[]>([]);
  const [indexBusy, setIndexBusy] = useState(false);
  const [sqlBusy, setSqlBusy] = useState(false);
  const [sqlResults, setSqlResults] = useState<QueryResult[]>([]);
  const [importText, setImportText] = useState("");
  const [importBusy, setImportBusy] = useState(false);

  const base = `/api/databases/${encodeURIComponent(id)}`;
  const tablesUrl = `${base}/tables?db=${encodeURIComponent(selectedSchema)}`;
  const currentTableUrl = selectedTable
    ? `${base}/tables/${encodeURIComponent(selectedTable)}?db=${encodeURIComponent(selectedSchema)}`
    : "";
  const filteredDatabases = useMemo(
    () =>
      databases.filter(
        (database) =>
          database.engine === "mysql" &&
          (database.shared || database.id === id) &&
          `${database.name} ${database.owner?.email ?? ""}`
            .toLowerCase()
            .includes(schemaFilter.toLowerCase()),
      ),
    [databases, id, schemaFilter],
  );
  const filteredTables = useMemo(
    () =>
      tables.filter((table) =>
        table.name.toLowerCase().includes(tableFilter.toLowerCase()),
      ),
    [tableFilter, tables],
  );
  useEffect(() => {
    let active = true;
    apiFetch<DbInstance[]>("/api/databases")
      .then(async (items) => {
        const found = items.find((item) => item.id === id);
        if (!found) throw new Error("Không tìm thấy database instance.");
        if (!active) return;
        setDatabases(items);
        setInstance(found);
        if (found.engine !== "mysql") return;
        setTables([]);
        const data = await apiFetch<SchemaResponse>(`${base}/schemas`);
        if (!active) return;
        const requested = new URLSearchParams(window.location.search).get("db");
        const initial =
          requested && data.schemas.includes(requested)
            ? requested
            : data.schemas.includes(data.current)
              ? data.current
              : (data.schemas[0] ?? "");
        const storedTreeState = readSidebarTreeState();
        if (storedTreeState.error) {
          setNotice({ kind: "error", message: storedTreeState.error });
        }
        const availableDatabaseIds = new Set(items.map((item) => item.id));
        const expandedDatabaseIds = new Set(
          storedTreeState.state
            ? storedTreeState.state.expandedDatabaseIds.filter((databaseId) =>
                availableDatabaseIds.has(databaseId),
              )
            : [found.id],
        );
        const expandedTableKeys = new Set(
          storedTreeState.state
            ? storedTreeState.state.expandedTableKeys.filter((key) =>
                [...availableDatabaseIds].some((databaseId) =>
                  key.startsWith(`${databaseId}.`),
                ),
              )
            : [],
        );
        if (!initial) {
          setNotice({
            kind: "error",
            message:
              "Không tìm thấy database schema khả dụng cho instance này.",
          });
        }
        setExpandedDatabases(new Set([found.id]));
        setSelectedSchema(initial);
        const search = new URLSearchParams(window.location.search);
        const requestedTable = search.get("table");
        if (requestedTable) {
          expandedDatabaseIds.add(found.id);
          expandedTableKeys.add(`${found.id}.${requestedTable}`);
        }
        setExpandedDatabases(expandedDatabaseIds);
        setExpandedTreeTables(expandedTableKeys);
        persistSidebarTreeState(expandedDatabaseIds, expandedTableKeys);
        for (const treeDatabase of items) {
          if (expandedDatabaseIds.has(treeDatabase.id)) {
            void restoreExpandedDatabaseTree(
              treeDatabase,
              expandedTableKeys,
              found.id,
              requestedTable,
            );
          }
        }
        setSelectedTable(requestedTable ?? "");
        setTableData(null);
        setLoadingTable(Boolean(requestedTable));
        setSelectedRows(new Set());
        setPage(1);
        setOrder(null);
        setDirection("asc");
        setSearchQuery("");
        setSearchInput("");
        setTab(
          requestedTable
            ? search.get("tab") === "structure"
              ? "structure"
              : "browse"
            : "database",
        );
        setHighlightedColumn(search.get("column") ?? "");
        setTableFormMode(
          requestedTable && search.get("action") === "add-column"
            ? "add-column"
            : null,
        );
        setEditingColumn(null);
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadingTables(false);
          setLoadingTable(false);
          setNotice({ kind: "error", message: messageOf(error) });
        }
      })
      .finally(() => {
        if (active) setLoadingInstance(false);
      });
    return () => {
      active = false;
    };
    // This route bootstrap intentionally runs only when the database id changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, id]);

  useEffect(() => {
    if (!selectedSchema || instance?.engine !== "mysql") {
      setLoadingTables(false);
      return;
    }
    let active = true;
    setLoadingTables(true);
    apiFetch<TableListResponse>(tablesUrl)
      .then((data) => {
        if (active) {
          setTables(data.tables);
          setTreeTables((current) => ({ ...current, [id]: data.tables }));
        }
      })
      .catch((error: unknown) => {
        if (active) setNotice({ kind: "error", message: messageOf(error) });
      })
      .finally(() => {
        if (active) setLoadingTables(false);
      });
    return () => {
      active = false;
    };
  }, [id, instance?.engine, selectedSchema, tableListRevision, tablesUrl]);

  useEffect(() => {
    if (!selectedTable || !selectedSchema) {
      setLoadingTable(false);
      return;
    }
    let active = true;
    setLoadingTable(true);
    const search = new URLSearchParams({
      db: selectedSchema,
      page: String(page),
      limit: String(limit),
      dir: direction,
    });
    if (order) search.set("order", order);
    if (searchQuery) search.set("q", searchQuery);
    apiFetch<TableData>(
      `${base}/tables/${encodeURIComponent(selectedTable)}?${search}`,
    )
      .then((data) => {
        if (active) {
          setTableData(data);
          setTreeColumns((current) => ({
            ...current,
            [`${id}.${selectedTable}`]: data.columns,
          }));
          setSelectedRows(new Set());
        }
      })
      .catch((error: unknown) => {
        if (active) setNotice({ kind: "error", message: messageOf(error) });
      })
      .finally(() => {
        if (active) setLoadingTable(false);
      });
    return () => {
      active = false;
    };
  }, [
    base,
    direction,
    id,
    limit,
    order,
    page,
    searchQuery,
    selectedSchema,
    selectedTable,
    tableRevision,
  ]);

  useEffect(() => {
    if (tab !== "structure" || !highlightedColumn || !tableData) return;
    structureColumnRefs.current.get(highlightedColumn)?.scrollIntoView({
      block: "center",
      behavior: "smooth",
    });
  }, [highlightedColumn, tab, tableData]);

  const refreshTable = useCallback(() => {
    setLoadingTable(true);
    setTableRevision((value) => value + 1);
  }, []);
  const refreshTables = useCallback(() => {
    setLoadingTables(true);
    setTableListRevision((value) => value + 1);
  }, []);

  async function loadTreeTables(
    database: DbInstance,
  ): Promise<TableSummary[] | undefined> {
    if (treeTables[database.id]) return treeTables[database.id];
    setLoadingTreeDatabases((current) => new Set(current).add(database.id));
    try {
      const schema = database.databaseName || database.name;
      const result = await apiFetch<TableListResponse>(
        `/api/databases/${encodeURIComponent(database.id)}/tables?db=${encodeURIComponent(schema)}`,
      );
      setTreeTables((current) => ({
        ...current,
        [database.id]: result.tables,
      }));
      return result.tables;
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
      return undefined;
    } finally {
      setLoadingTreeDatabases((current) => {
        const next = new Set(current);
        next.delete(database.id);
        return next;
      });
    }
  }

  async function restoreExpandedDatabaseTree(
    database: DbInstance,
    expandedTableKeys: Set<string>,
    selectedDatabaseId: string,
    selectedTableName: string | null,
  ) {
    const tables = await loadTreeTables(database);
    if (!tables) return;
    for (const table of tables) {
      const key = `${database.id}.${table.name}`;
      if (
        expandedTableKeys.has(key) &&
        !(
          database.id === selectedDatabaseId && table.name === selectedTableName
        )
      ) {
        void loadTreeColumns(database, table.name);
      }
    }
  }

  async function loadTreeColumns(database: DbInstance, table: string) {
    const key = `${database.id}.${table}`;
    if (treeColumns[key] || loadingTreeTables.has(key)) return;
    setTreeColumnErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setLoadingTreeTables((current) => new Set(current).add(key));
    try {
      const search = new URLSearchParams({
        db: database.databaseName || database.name,
        limit: "1",
      });
      const result = await apiFetch<TableData>(
        `/api/databases/${encodeURIComponent(database.id)}/tables/${encodeURIComponent(table)}?${search}`,
      );
      setTreeColumns((current) => ({ ...current, [key]: result.columns }));
    } catch (error: unknown) {
      setTreeColumnErrors((current) => ({
        ...current,
        [key]: messageOf(error),
      }));
      setNotice({ kind: "error", message: messageOf(error) });
    } finally {
      setLoadingTreeTables((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  }

  function persistSidebarTreeState(
    databaseIds = expandedDatabases,
    tableKeys = expandedTreeTables,
  ) {
    try {
      sessionStorage.setItem(
        SIDEBAR_TREE_STATE_KEY,
        JSON.stringify({
          expandedDatabaseIds: [...databaseIds],
          expandedTableKeys: [...tableKeys],
        } satisfies SidebarTreeState),
      );
    } catch (error: unknown) {
      setNotice({
        kind: "error",
        message: `Could not save sidebar state: ${messageOf(error)}`,
      });
    }
  }

  function toggleDatabaseTree(database: DbInstance) {
    const next = new Set(expandedDatabases);
    if (next.has(database.id)) {
      next.delete(database.id);
      setExpandedDatabases(next);
      persistSidebarTreeState(next);
      return;
    }
    next.add(database.id);
    setExpandedDatabases(next);
    persistSidebarTreeState(next);
    void loadTreeTables(database);
  }

  function toggleTableTree(database: DbInstance, table: string) {
    const key = `${database.id}.${table}`;
    const next = new Set(expandedTreeTables);
    if (next.has(key)) {
      next.delete(key);
      setExpandedTreeTables(next);
      persistSidebarTreeState(expandedDatabases, next);
      return;
    }
    next.add(key);
    setExpandedTreeTables(next);
    persistSidebarTreeState(expandedDatabases, next);
    void loadTreeColumns(database, table);
  }

  function navigateToDatabase(
    path: string,
    databaseId?: string,
    tableKey?: string,
  ) {
    // Re-mount the manager instead of restoring a stale loading state from the client route cache.
    const databaseIds = new Set(expandedDatabases);
    const tableKeys = new Set(expandedTreeTables);
    if (databaseId) databaseIds.add(databaseId);
    if (tableKey) tableKeys.add(tableKey);
    persistSidebarTreeState(databaseIds, tableKeys);
    window.location.assign(path);
  }

  function selectTreeTable(database: DbInstance, table: string) {
    if (database.id !== id) {
      navigateToDatabase(
        `/console/${encodeURIComponent(database.id)}?table=${encodeURIComponent(table)}`,
        database.id,
        `${database.id}.${table}`,
      );
      return;
    }
    const key = `${database.id}.${table}`;
    const next = new Set(expandedTreeTables).add(key);
    setExpandedTreeTables(next);
    persistSidebarTreeState(expandedDatabases, next);
    chooseTable(table);
    void loadTreeColumns(database, table);
  }

  function selectDatabase(database: DbInstance) {
    if (database.id !== id) {
      navigateToDatabase(
        `/console/${encodeURIComponent(database.id)}`,
        database.id,
      );
      return;
    }
    const next = new Set(expandedDatabases).add(database.id);
    setExpandedDatabases(next);
    persistSidebarTreeState(next);
    if (selectedSchema) {
      chooseSchema(selectedSchema);
      refreshTables();
    }
    void loadTreeTables(database);
  }

  function chooseSchema(schema: string) {
    setSelectedSchema(schema);
    setTables([]);
    setSelectedTable("");
    setTableData(null);
    setLoadingTable(false);
    setSelectedRows(new Set());
    setTab("database");
    setPage(1);
    setOrder(null);
    setDirection("asc");
    setSearchQuery("");
    setSearchInput("");
  }

  function chooseTable(table: string, schema = selectedSchema) {
    if (table === selectedTable && schema === selectedSchema) {
      setHighlightedColumn("");
      setTab("browse");
      if (!tableData) {
        setLoadingTable(true);
        setTableRevision((value) => value + 1);
      }
      return;
    }

    setLoadingTable(true);
    const key = `${schema}.${table}`;
    setExpandedTreeTables((current) => new Set(current).add(key));
    setSelectedTable(table);
    setHighlightedColumn("");
    setTableData(null);
    setTab("browse");
    setPage(1);
    setOrder(null);
    setDirection("asc");
    setSearchQuery("");
    setSearchInput("");
  }

  function showSuccess(message: string) {
    setNotice({ kind: "success", message });
  }

  function openColumnForm(
    mode: "create" | "add-column" | "edit-column",
    column?: ColumnInfo,
  ) {
    setDialogError("");
    setEditingColumn(column ?? null);
    setTableFormMode(mode);
  }

  async function submitSchema(event?: FormEvent) {
    event?.preventDefault();
    setSchemaBusy(true);
    try {
      if (schemaModal === "create") {
        const result = await apiFetch<{ message: string }>(`${base}/schemas`, {
          method: "POST",
          body: JSON.stringify({
            name: schemaName,
            collation: schemaCollation || undefined,
          }),
        });
        setSchemaModal(null);
        setSchemaName("");
        setSchemaCollation("");
        showSuccess(result.message);
        refreshTables();
        chooseSchema(schemaName);
      } else {
        const result = await apiFetch<{ message: string }>(`${base}/schemas`, {
          method: "DELETE",
          body: JSON.stringify({ name: selectedSchema }),
        });
        setSchemaModal(null);
        showSuccess(result.message);
        setSelectedSchema("");
        setSelectedTable("");
        setTableData(null);
        setLoadingTables(true);
        const resultSchemas = await apiFetch<SchemaResponse>(`${base}/schemas`);
        const nextSchema = resultSchemas.schemas.includes(resultSchemas.current)
          ? resultSchemas.current
          : (resultSchemas.schemas[0] ?? "");
        setSelectedSchema(nextSchema);
        setTab("database");
      }
    } catch (error: unknown) {
      setDialogError(messageOf(error));
    } finally {
      setSchemaBusy(false);
    }
  }

  async function submitDatabase(event: FormEvent) {
    event.preventDefault();
    setDatabaseBusy(true);
    setDialogError("");
    try {
      if (databaseModalMode === "create") {
        const created = await apiFetch<{ id: string }>("/api/databases", {
          method: "POST",
          body: JSON.stringify({
            name: newDatabaseName,
            engine: "mysql",
          }),
        });
        setDatabaseModalMode(null);
        setNewDatabaseName("");
        navigateToDatabase(
          `/console/${encodeURIComponent(created.id)}`,
          created.id,
        );
        return;
      }

      if (!databaseTarget)
        throw new Error("Không tìm thấy database cần đổi tên.");
      const updated = await apiFetch<{ database: { name: string } }>(
        `/api/databases/${encodeURIComponent(databaseTarget.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ action: "rename", name: newDatabaseName }),
        },
      );
      setDatabases((current) =>
        current.map((database) =>
          database.id === databaseTarget.id
            ? { ...database, name: updated.database.name }
            : database,
        ),
      );
      if (databaseTarget.id === id) {
        setInstance((current) =>
          current ? { ...current, name: updated.database.name } : current,
        );
      }
      setDatabaseModalMode(null);
      setDatabaseTarget(null);
      showSuccess(`Đã đổi tên database thành "${updated.database.name}".`);
    } catch (error: unknown) {
      setDialogError(messageOf(error));
    } finally {
      setDatabaseBusy(false);
    }
  }

  async function deleteDatabase(database: DbInstance) {
    const confirmed = window.confirm(
      `Xóa database "${database.name}" và toàn bộ bảng, dữ liệu của nó? Hành động này không thể hoàn tác.`,
    );
    if (!confirmed) return;

    setDatabaseBusy(true);
    try {
      const result = await apiFetch<{ message: string }>(
        `/api/databases/${encodeURIComponent(database.id)}`,
        { method: "DELETE" },
      );
      setDatabases((current) =>
        current.filter((item) => item.id !== database.id),
      );
      if (database.id === id) {
        router.push("/console");
      } else {
        showSuccess(result.message);
      }
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
    } finally {
      setDatabaseBusy(false);
    }
  }

  async function submitTableForm(value: {
    table?: string;
    column: ColumnInput;
    columns?: ColumnInput[];
    after?: string;
  }) {
    setTableFormBusy(true);
    setDialogError("");
    try {
      if (tableFormMode === "create") {
        const result = await apiFetch<{ message: string }>(tablesUrl, {
          method: "POST",
          body: JSON.stringify({
            db: selectedSchema,
            table: value.table,
            columns: value.columns,
          }),
        });
        setTableFormMode(null);
        setEditingColumn(null);
        showSuccess(result.message);
        refreshTables();
        if (value.table) chooseTable(value.table);
      } else if (tableFormMode === "add-column" && selectedTable) {
        const result = await apiFetch<{ message: string }>(
          `${base}/tables/${encodeURIComponent(selectedTable)}/columns?db=${encodeURIComponent(selectedSchema)}`,
          {
            method: "POST",
            body: JSON.stringify({ column: value.column, after: value.after }),
          },
        );
        setTableFormMode(null);
        setEditingColumn(null);
        showSuccess(result.message);
        refreshTable();
      } else if (
        tableFormMode === "edit-column" &&
        selectedTable &&
        editingColumn
      ) {
        const updateColumn = (confirmDataLoss: boolean) =>
          apiFetch<{ message: string }>(
            `${base}/tables/${encodeURIComponent(selectedTable)}/columns?db=${encodeURIComponent(selectedSchema)}`,
            {
              method: "PATCH",
              body: JSON.stringify({
                name: editingColumn.name,
                column: value.column,
                after: value.after,
                confirmDataLoss,
              }),
            },
          );
        let result: { message: string };
        try {
          result = await updateColumn(false);
        } catch (error: unknown) {
          if (!(error instanceof ApiError) || !error.confirmationRequired)
            throw error;
          if (!window.confirm(error.message)) return;
          result = await updateColumn(true);
        }
        setTableFormMode(null);
        setEditingColumn(null);
        showSuccess(result.message);
        refreshTable();
      }
    } catch (error: unknown) {
      setDialogError(messageOf(error));
    } finally {
      setTableFormBusy(false);
    }
  }

  function rowIdentity(row: Record<string, unknown>) {
    return rowKey(row, tableData?.primaryKey ?? []);
  }

  async function submitRow(values: Record<string, unknown>) {
    if (!selectedTable || !tableData) return;
    setRowBusy(true);
    setRowError("");
    try {
      const editing = rowForm?.mode === "edit" && rowForm.row;
      const response = await apiFetch<{ message: string }>(
        `${base}/tables/${encodeURIComponent(selectedTable)}/rows?db=${encodeURIComponent(selectedSchema)}`,
        {
          method: editing ? "PATCH" : "POST",
          body: JSON.stringify({
            values,
            ...(editing
              ? {
                  keys: tableData.primaryKey.length
                    ? Object.fromEntries(
                        tableData.primaryKey.map((key) => [key, editing[key]]),
                      )
                    : editing,
                }
              : {}),
          }),
        },
      );
      setRowForm(null);
      showSuccess(response.message);
      refreshTable();
    } catch (error: unknown) {
      setRowError(messageOf(error));
    } finally {
      setRowBusy(false);
    }
  }

  async function deleteRows(rows: Record<string, unknown>[]) {
    if (!selectedTable || !tableData || rows.length === 0) return;
    if (
      !window.confirm(
        `Xóa ${rows.length} bản ghi đã chọn? Thao tác này không thể hoàn tác.`,
      )
    )
      return;
    try {
      const keysList = rows.map((row) =>
        tableData.primaryKey.length
          ? Object.fromEntries(
              tableData.primaryKey.map((key) => [key, row[key]]),
            )
          : row,
      );
      const result = await apiFetch<{ message: string }>(
        `${base}/tables/${encodeURIComponent(selectedTable)}/rows?db=${encodeURIComponent(selectedSchema)}`,
        { method: "DELETE", body: JSON.stringify({ keysList }) },
      );
      showSuccess(result.message);
      refreshTable();
      refreshTables();
      setPage(1);
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
    }
  }

  async function deleteTable() {
    if (
      !selectedTable ||
      !window.confirm(`Xóa bảng "${selectedTable}" cùng toàn bộ dữ liệu?`)
    )
      return;
    try {
      const result = await apiFetch<{ message: string }>(currentTableUrl, {
        method: "DELETE",
      });
      showSuccess(result.message);
      setSelectedTable("");
      setTableData(null);
      setLoadingTable(false);
      setTab("database");
      refreshTables();
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
    }
  }

  async function truncateTable() {
    if (
      !selectedTable ||
      !window.confirm(
        `Xóa toàn bộ dữ liệu trong "${selectedTable}"? Cấu trúc bảng sẽ được giữ lại.`,
      )
    )
      return;
    try {
      const result = await apiFetch<{ message: string }>(currentTableUrl, {
        method: "PATCH",
        body: JSON.stringify({ action: "truncate" }),
      });
      showSuccess(result.message);
      refreshTable();
      refreshTables();
      setPage(1);
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
    }
  }

  async function deleteColumn(column: ColumnInfo) {
    if (!selectedTable) return;
    const relatedIndexes =
      tableData?.indexes.filter((index) =>
        index.columns.includes(column.name),
      ) ?? [];
    const indexWarning =
      relatedIndexes.length > 0
        ? ` This column is used by ${relatedIndexes.map((index) => (index.primary ? "PRIMARY KEY" : index.unique ? `UNIQUE index "${index.name}"` : `index "${index.name}"`)).join(", ")}; those indexes may also be removed.`
        : "";
    if (
      !window.confirm(
        `Delete column "${column.name}" and all data stored in it?${indexWarning} This cannot be undone.`,
      )
    )
      return;
    try {
      const search = new URLSearchParams({
        db: selectedSchema,
        name: column.name,
      });
      if (relatedIndexes.length > 0) search.set("confirmIndexed", "1");
      const result = await apiFetch<{ message: string }>(
        `${base}/tables/${encodeURIComponent(selectedTable)}/columns?${search}`,
        { method: "DELETE" },
      );
      showSuccess(result.message);
      refreshTable();
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
    }
  }

  async function deleteIndex(index: IndexInfo) {
    if (
      !selectedTable ||
      index.primary ||
      !window.confirm(`Delete index "${index.name}"?`)
    )
      return;
    try {
      const result = await apiFetch<{ message: string }>(
        `${base}/tables/${encodeURIComponent(selectedTable)}/indexes?db=${encodeURIComponent(selectedSchema)}&name=${encodeURIComponent(index.name)}`,
        { method: "DELETE" },
      );
      showSuccess(result.message);
      refreshTable();
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
    }
  }

  async function submitRename(event: FormEvent) {
    event.preventDefault();
    if (!selectedTable || !renameTarget) return;
    setRenameBusy(true);
    setDialogError("");
    try {
      const result = await apiFetch<{ message: string }>(currentTableUrl, {
        method: "PATCH",
        body: JSON.stringify({ action: "rename", newName: renameValue }),
      });
      setRenameTarget(null);
      setSelectedTable(renameValue);
      setTableData(null);
      setLoadingTable(true);
      showSuccess(result.message);
      refreshTables();
    } catch (error: unknown) {
      setDialogError(messageOf(error));
    } finally {
      setRenameBusy(false);
    }
  }

  async function submitIndex(event: FormEvent) {
    event.preventDefault();
    if (!selectedTable) return;
    setIndexBusy(true);
    setDialogError("");
    try {
      const result = await apiFetch<{ message: string }>(
        `${base}/tables/${encodeURIComponent(selectedTable)}/indexes?db=${encodeURIComponent(selectedSchema)}`,
        {
          method: "POST",
          body: JSON.stringify({
            name: indexName,
            unique: indexUnique,
            columns: indexColumns,
          }),
        },
      );
      setIndexModalOpen(false);
      setIndexName("");
      setIndexColumns([]);
      setIndexUnique(false);
      showSuccess(result.message);
      refreshTable();
    } catch (error: unknown) {
      setDialogError(messageOf(error));
    } finally {
      setIndexBusy(false);
    }
  }

  async function runSql(event: FormEvent) {
    event.preventDefault();
    setSqlBusy(true);
    setSqlResults([]);
    try {
      const result = await apiFetch<SqlResponse>(`${base}/sql`, {
        method: "POST",
        body: JSON.stringify({ sql: queryInput, db: selectedSchema }),
      });
      setSqlResults(result.results);
      showSuccess(`${result.results.length} câu lệnh đã được thực thi.`);
      refreshTables();
      if (selectedTable) refreshTable();
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
    } finally {
      setSqlBusy(false);
    }
  }

  async function importSql(event: FormEvent) {
    event.preventDefault();
    if (!importText.trim()) return;
    setImportBusy(true);
    setSqlResults([]);
    try {
      const result = await apiFetch<SqlResponse>(`${base}/sql`, {
        method: "POST",
        body: JSON.stringify({ sql: importText, db: selectedSchema }),
      });
      setSqlResults(result.results);
      setImportText("");
      showSuccess(`Đã nhập và thực thi ${result.results.length} câu lệnh.`);
      refreshTables();
      if (selectedTable) refreshTable();
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
    } finally {
      setImportBusy(false);
    }
  }

  async function downloadTable(format: "sql" | "csv") {
    if (!selectedTable) return;
    try {
      const response = await fetch(
        `${base}/tables/${encodeURIComponent(selectedTable)}/export?db=${encodeURIComponent(selectedSchema)}&format=${format}`,
      );
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        throw new Error(
          payload.error ?? `Không thể xuất dữ liệu (HTTP ${response.status}).`,
        );
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${selectedTable}.${format}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showSuccess(`Đã tải xuống ${selectedTable}.${format}.`);
    } catch (error: unknown) {
      setNotice({ kind: "error", message: messageOf(error) });
    }
  }

  function toggleSort(column: string) {
    if (order === column)
      setDirection((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setOrder(column);
      setDirection("asc");
    }
    setPage(1);
  }

  const currentSchemaIsRoot =
    (instance?.databaseName || instance?.name) === selectedSchema;
  const databaseTitle = instance?.shared
    ? instance.name
    : selectedSchema || instance?.name || "";
  const pageCount = tableData
    ? Math.max(1, Math.ceil(tableData.total / limit))
    : 1;
  const allVisibleSelected = Boolean(
    tableData?.rows.length &&
    tableData.rows.every((row) => selectedRows.has(rowIdentity(row))),
  );

  if (loadingInstance) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-100 text-sm text-slate-500">
        Đang tải database...
      </main>
    );
  }

  if (!instance) {
    return (
      <main className="mx-auto max-w-xl p-8">
        <Notice kind="error">
          {notice?.message ?? "Không thể tải database instance."}
        </Notice>
        <Link href="/console" className={`${btnSecondary} mt-4`}>
          Quay lại Console
        </Link>
      </main>
    );
  }

  if (instance.engine !== "mysql") {
    return (
      <main className="min-h-screen bg-slate-100 p-6">
        <div className="mx-auto max-w-3xl space-y-4 rounded-xl border border-amber-200 bg-white p-6 shadow-sm">
          <Link
            href="/console"
            className="text-sm text-neutral-900 hover:underline"
          >
            ← Cloud Console
          </Link>
          <h1 className="text-2xl font-semibold text-slate-900">
            {instance.name}
          </h1>
          <Notice kind="info">
            Trình quản lý phpMyAdmin hiện hỗ trợ MySQL. PostgreSQL vẫn có thể
            kết nối bằng thông tin tại Cloud Console.
          </Notice>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-neutral-900 font-sans antialiased">
      <header className="flex min-h-14 items-center justify-between gap-3 border-b border-neutral-200 bg-white/90 backdrop-blur-md px-6 text-neutral-900 sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <Link
            href="/console"
            className="flex items-center space-x-2 font-bold text-lg tracking-tight text-black"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#141414] inline-block" />
            <span>
              CloudDB{" "}
              <span className="font-normal text-neutral-500">Manager</span>
            </span>
          </Link>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span
            className={`rounded-md border px-2.5 py-0.5 font-semibold ${
              instance.status === "RUNNING"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-200 bg-amber-50 text-amber-700"
            }`}
          >
            {instance.status}
          </span>
          <button
            type="button"
            className={btnSecondary}
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" });
              router.push("/");
            }}
          >
            Đăng xuất
          </button>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-3.5rem)] max-sm:flex-col">
        <aside className="w-72 shrink-0 border-r border-neutral-200 bg-slate-50 max-md:w-60 max-sm:max-h-64 max-sm:w-full max-sm:overflow-y-auto max-sm:border-b max-sm:border-r-0">
          <div className="border-b border-neutral-200 bg-white p-3">
            <label htmlFor="schema-search" className={labelClass}>
              MySQL Server
            </label>
            <input
              id="schema-search"
              value={schemaFilter}
              onChange={(event) => setSchemaFilter(event.target.value)}
              placeholder="Lọc database..."
              className={`${inputClass} mt-3`}
            />
          </div>
          <div className="border-b border-neutral-200 bg-white px-2 py-2">
            <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Databases
            </div>
            <input
              value={tableFilter}
              onChange={(event) => setTableFilter(event.target.value)}
              placeholder="Lọc bảng..."
              aria-label="Lọc bảng trong cây"
              className={`${inputClass} mt-2`}
            />
          </div>
          <nav
            aria-label="Database object tree"
            className="max-h-[calc(100vh-15rem)] overflow-y-auto p-2"
          >
            <div role="tree" className="space-y-0.5">
              {filteredDatabases.map((database) => {
                const databaseExpanded = expandedDatabases.has(database.id);
                const databaseTables = (treeTables[database.id] ?? []).filter(
                  (table) =>
                    table.name
                      .toLowerCase()
                      .includes(tableFilter.toLowerCase()),
                );
                const databaseLoading =
                  loadingTreeDatabases.has(database.id) ||
                  (database.id === id &&
                    loadingTables &&
                    !treeTables[database.id]);
                const databaseSelected = database.id === id;

                return (
                  <div
                    key={database.id}
                    role="treeitem"
                    aria-expanded={databaseExpanded}
                    aria-selected={databaseSelected && !selectedTable}
                  >
                    <div
                      className={`flex min-w-0 items-center rounded-sm ${
                        databaseSelected
                          ? "bg-neutral-200/80 text-black font-medium"
                          : "text-slate-700 hover:bg-slate-200/70"
                      }`}
                    >
                      <button
                        type="button"
                        aria-label={`${databaseExpanded ? "Thu gọn" : "Mở rộng"} database ${database.name}`}
                        aria-expanded={databaseExpanded}
                        onClick={() => toggleDatabaseTree(database)}
                        className="ml-1 grid h-4 w-4 shrink-0 place-items-center rounded-sm border border-slate-400 bg-white text-[11px] leading-none text-slate-600 hover:border-blue-500"
                      >
                        {databaseExpanded ? "−" : "+"}
                      </button>
                      <button
                        type="button"
                        onClick={() => selectDatabase(database)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 px-1.5 py-1 text-left text-xs"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 16 16"
                          className="h-3.5 w-3.5 shrink-0 fill-current text-amber-600"
                        >
                          <path d="M8 1.5c-3.6 0-6.5 1-6.5 2.25V12c0 1.38 2.9 2.5 6.5 2.5s6.5-1.12 6.5-2.5V3.75C14.5 2.5 11.6 1.5 8 1.5Zm0 1.25c3.18 0 5.25.88 5.25 1s-2.07 1-5.25 1-5.25-.88-5.25-1 2.07-1 5.25-1Zm0 10.5c-3.18 0-5.25-.97-5.25-1.25V9.8c1.2.62 3.2.95 5.25.95s4.05-.33 5.25-.95V12c0 .28-2.07 1.25-5.25 1.25Zm0-3.75c-3.18 0-5.25-.97-5.25-1.25V6.05c1.2.62 3.2.95 5.25.95s4.05-.33 5.25-.95v2.2c0 .28-2.07 1.25-5.25 1.25Z" />
                        </svg>
                        <span className="truncate" title={database.name}>
                          {database.name}
                        </span>
                      </button>
                      {database.shared && (
                        <div className="flex shrink-0 items-center">
                          <button
                            type="button"
                            aria-label={`Đổi tên database ${database.name}`}
                            title="Đổi tên database"
                            disabled={databaseBusy}
                            onClick={() => {
                              setDatabaseTarget(database);
                              setNewDatabaseName(database.name);
                              setDialogError("");
                              setDatabaseModalMode("rename");
                            }}
                            className="rounded px-1 text-xs text-slate-500 hover:bg-white hover:text-neutral-900 disabled:opacity-40"
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            aria-label={`Xóa database ${database.name}`}
                            title="Xóa database"
                            disabled={databaseBusy}
                            onClick={() => void deleteDatabase(database)}
                            className="rounded px-1 text-sm text-slate-500 hover:bg-white hover:text-red-700 disabled:opacity-40"
                          >
                            ×
                          </button>
                        </div>
                      )}
                    </div>

                    {databaseExpanded && (
                      <div
                        role="group"
                        className="ml-3 border-l border-neutral-200 pl-2"
                      >
                        {databaseSelected && (
                          <button
                            type="button"
                            disabled={!selectedSchema}
                            onClick={() => openColumnForm("create")}
                            className="flex w-full items-center gap-1.5 rounded-sm px-1.5 py-1 text-left text-xs text-neutral-900 hover:bg-neutral-100 disabled:opacity-40"
                          >
                            <span
                              aria-hidden="true"
                              className="text-emerald-600"
                            >
                              ＋
                            </span>
                            <span>Tạo bảng trong database</span>
                          </button>
                        )}
                        {databaseLoading && (
                          <div className="px-2 py-1 text-xs text-slate-400">
                            Đang tải tables...
                          </div>
                        )}
                        {!databaseLoading && databaseTables.length === 0 && (
                          <div className="px-2 py-1 text-xs text-slate-400">
                            Chưa có bảng
                          </div>
                        )}
                        {databaseTables.map((table) => {
                          const key = `${database.id}.${table.name}`;
                          const tableExpanded = expandedTreeTables.has(key);
                          const columns = treeColumns[key] ?? [];
                          const columnsLoading =
                            loadingTreeTables.has(key) ||
                            (database.id === id &&
                              selectedTable === table.name &&
                              loadingTable &&
                              !treeColumns[key]);

                          return (
                            <div
                              key={key}
                              role="treeitem"
                              aria-expanded={tableExpanded}
                              aria-selected={
                                databaseSelected && table.name === selectedTable
                              }
                            >
                              <div
                                className={`flex min-w-0 items-center rounded-sm ${
                                  databaseSelected &&
                                  table.name === selectedTable
                                    ? "bg-neutral-200/80 text-black font-medium"
                                    : "text-slate-700 hover:bg-slate-200/70"
                                }`}
                              >
                                <button
                                  type="button"
                                  aria-label={`${tableExpanded ? "Thu gọn" : "Mở rộng"} bảng ${table.name}`}
                                  aria-expanded={tableExpanded}
                                  onClick={() =>
                                    toggleTableTree(database, table.name)
                                  }
                                  className="ml-1 grid h-4 w-4 shrink-0 place-items-center rounded-sm border border-slate-400 bg-white text-[11px] leading-none text-slate-600 hover:border-blue-500"
                                >
                                  {tableExpanded ? "−" : "+"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    selectTreeTable(database, table.name)
                                  }
                                  className="flex min-w-0 flex-1 items-center gap-1.5 px-1.5 py-1 text-left text-xs"
                                >
                                  <svg
                                    aria-hidden="true"
                                    viewBox="0 0 16 16"
                                    className="h-3.5 w-3.5 shrink-0 fill-none stroke-current text-slate-500"
                                    strokeWidth="1.3"
                                  >
                                    <rect
                                      x="1.75"
                                      y="2.25"
                                      width="12.5"
                                      height="11.5"
                                      rx="1"
                                    />
                                    <path d="M2 5.5h12M6 5.5v8M10 5.5v8" />
                                  </svg>
                                  <span className="truncate" title={table.name}>
                                    {table.name}
                                  </span>
                                </button>
                                <span className="pr-1 text-[10px] text-slate-400">
                                  {table.rowCount ?? "—"}
                                </span>
                              </div>

                              {tableExpanded && (
                                <div
                                  role="group"
                                  className="ml-3 border-l border-neutral-200 pl-2"
                                >
                                  {columnsLoading && (
                                    <div
                                      role="status"
                                      className="px-2 py-1 text-xs text-slate-400"
                                    >
                                      Loading columns...
                                    </div>
                                  )}
                                  {!columnsLoading && treeColumnErrors[key] && (
                                    <div className="flex items-center gap-2 px-2 py-1 text-xs text-red-600">
                                      <span
                                        className="min-w-0 flex-1 truncate"
                                        title={treeColumnErrors[key]}
                                      >
                                        Could not load columns
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void loadTreeColumns(
                                            database,
                                            table.name,
                                          )
                                        }
                                        className="shrink-0 text-neutral-900 hover:underline"
                                      >
                                        Retry
                                      </button>
                                    </div>
                                  )}
                                  {!columnsLoading &&
                                    !treeColumnErrors[key] &&
                                    treeColumns[key]?.length === 0 && (
                                      <div className="px-2 py-1 text-xs text-slate-400">
                                        No columns
                                      </div>
                                    )}
                                  {!columnsLoading &&
                                    !treeColumnErrors[key] &&
                                    columns.map((column) => {
                                      const columnSelected =
                                        databaseSelected &&
                                        table.name === selectedTable &&
                                        column.name === highlightedColumn;
                                      return (
                                        <button
                                          type="button"
                                          key={column.name}
                                          aria-current={
                                            columnSelected ? "true" : undefined
                                          }
                                          onClick={() => {
                                            if (database.id !== id) {
                                              navigateToDatabase(
                                                `/console/${encodeURIComponent(database.id)}?table=${encodeURIComponent(table.name)}&tab=structure&column=${encodeURIComponent(column.name)}`,
                                                database.id,
                                                `${database.id}.${table.name}`,
                                              );
                                            } else {
                                              selectTreeTable(
                                                database,
                                                table.name,
                                              );
                                              setHighlightedColumn(column.name);
                                              setTab("structure");
                                            }
                                          }}
                                          className={`flex w-full min-w-0 items-center gap-1.5 rounded-sm px-1.5 py-1 text-left text-xs hover:bg-slate-200/70 ${
                                            columnSelected
                                              ? "bg-amber-50 text-amber-900"
                                              : databaseSelected &&
                                                  table.name === selectedTable
                                                ? "text-slate-800"
                                                : "text-slate-600"
                                          }`}
                                          title={`${column.name} (${column.columnType})`}
                                        >
                                          {column.key === "PRI" ? (
                                            <svg
                                              aria-label="Primary key"
                                              viewBox="0 0 16 16"
                                              className="h-3 w-3 shrink-0 fill-none stroke-current text-amber-600"
                                              strokeWidth="1.5"
                                            >
                                              <circle cx="5" cy="5" r="2.5" />
                                              <path d="m6.8 6.8 6.4 6.4m-2.5-2.5 1.7-1.7m-3.4 0 1.7-1.7" />
                                            </svg>
                                          ) : (
                                            <svg
                                              aria-hidden="true"
                                              viewBox="0 0 16 16"
                                              className="h-3 w-3 shrink-0 fill-none stroke-current text-sky-700"
                                              strokeWidth="1.2"
                                            >
                                              <rect
                                                x="3"
                                                y="2"
                                                width="10"
                                                height="12"
                                                rx="1"
                                              />
                                              <path d="M3 6h10" />
                                            </svg>
                                          )}
                                          <span className="min-w-0 flex-1 truncate">
                                            {column.name}
                                          </span>
                                          <span className="max-w-20 shrink text-[10px] text-slate-400 truncate">
                                            ({column.columnType})
                                          </span>
                                        </button>
                                      );
                                    })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
              {filteredDatabases.length === 0 && databases.length > 0 && (
                <p className="px-2 py-3 text-xs text-slate-400">
                  Không tìm thấy database.
                </p>
              )}
              {databases.length === 0 && (
                <p className="px-2 py-3 text-xs text-slate-400">
                  Chưa có database.
                </p>
              )}
            </div>
          </nav>
        </aside>

        <main className="min-w-0 flex-1 p-4 md:p-6">
          <div className="mx-auto max-w-[1500px] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="mb-1 text-xs text-slate-500">
                  <Link href="/console" className="hover:text-neutral-900">
                    Console
                  </Link>
                  <span className="px-1.5">/</span>
                  <span>{databaseTitle}</span>
                  {selectedTable && (
                    <>
                      <span className="px-1.5">/</span>
                      <span className="font-medium text-slate-700">
                        {selectedTable}
                      </span>
                    </>
                  )}
                </div>
                <h1 className="text-xl font-semibold text-slate-900">
                  {selectedTable || databaseTitle}
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  MySQL 8.0 · Database: {databaseTitle}
                </p>
                <details className="mt-1 text-xs text-slate-500">
                  <summary className="w-fit cursor-pointer hover:text-neutral-900">
                    Thông tin kết nối chi tiết
                  </summary>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md border border-neutral-200 bg-white p-2">
                    <dt>Host</dt>
                    <dd>
                      <span suppressHydrationWarning>
                        {typeof window === "undefined"
                          ? "localhost"
                          : window.location.hostname}
                      </span>
                      :{instance.port}
                    </dd>
                    <dt>Database</dt>
                    <dd className="break-all">
                      {instance.databaseName || instance.name}
                    </dd>
                    <dt>Username</dt>
                    <dd className="break-all">{instance.username}</dd>
                  </dl>
                </details>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btnSecondary}
                  onClick={() =>
                    selectedTable ? refreshTable() : refreshTables()
                  }
                >
                  ↻ Làm mới
                </button>
                {selectedSchema && !instance.shared && (
                  <button
                    type="button"
                    className={btnSecondary}
                    onClick={() => {
                      setDialogError("");
                      setSchemaModal("delete");
                    }}
                    disabled={currentSchemaIsRoot}
                  >
                    Xóa database
                  </button>
                )}
              </div>
            </div>

            {notice && (
              <Notice kind={notice.kind} onClose={() => setNotice(null)}>
                {notice.message}
              </Notice>
            )}

            {!selectedSchema ? (
              <section className="rounded-xl border border-neutral-200 bg-white p-8 text-center shadow-sm">
                <h2 className="font-semibold text-slate-800">
                  Chọn database để bắt đầu
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Chọn một database ở thanh bên hoặc tạo database mới.
                </p>
              </section>
            ) : (
              <>
                <section className="rounded-lg border border-neutral-200 bg-white px-3 py-2 shadow-sm">
                  <div
                    className="flex flex-wrap gap-1"
                    role="tablist"
                    aria-label="Database tools"
                  >
                    {TAB_ITEMS.filter((item) =>
                      selectedTable
                        ? item.key !== "database"
                        : item.key === "database" ||
                          item.key === "sql" ||
                          item.key === "operations",
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        role="tab"
                        aria-selected={tab === item.key}
                        onClick={() => setTab(item.key)}
                        className={`rounded-md px-3 py-2 text-sm transition ${
                          tab === item.key
                            ? "bg-[#141414] font-semibold text-white"
                            : "text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </section>

                {!selectedTable && tab === "database" && (
                  <section className="space-y-4 rounded-lg border border-neutral-200 bg-white p-4 shadow-sm md:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                          Database
                        </p>
                        <h2 className="mt-1 break-all text-lg font-semibold text-slate-900">
                          {databaseTitle}
                        </h2>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-md border border-neutral-200 bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Engine</p>
                        <p className="mt-1 font-medium text-slate-800">
                          MySQL 8.0
                        </p>
                      </div>
                      <div className="rounded-md border border-neutral-200 bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Tổng số Tables</p>
                        <p className="mt-1 font-medium text-slate-800">
                          {loadingTables ? "Đang tải..." : tables.length}
                        </p>
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-800">
                          Tables trong database
                        </h3>
                        <span className="text-xs text-slate-500">
                          {filteredTables.length} hiển thị
                        </span>
                      </div>
                      {loadingTables ? (
                        <div
                          role="status"
                          className="rounded-md border border-neutral-200 bg-slate-50 p-4 text-sm text-slate-500"
                        >
                          Đang tải danh sách Tables...
                        </div>
                      ) : tables.length === 0 ? (
                        <div className="rounded-md border border-dashed border-neutral-200 p-6 text-center">
                          <p className="text-sm font-medium text-slate-700">
                            Database chưa có Table
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Tạo bảng để bắt đầu lưu trữ dữ liệu.
                          </p>
                        </div>
                      ) : filteredTables.length === 0 ? (
                        <p className="rounded-md border border-neutral-200 p-4 text-sm text-slate-500">
                          Không tìm thấy Table khớp với bộ lọc.
                        </p>
                      ) : (
                        <div className="overflow-x-auto rounded-md border border-neutral-200">
                          <table className="w-full min-w-[400px] text-left text-sm">
                            <thead className="bg-slate-50 text-xs text-slate-500">
                              <tr>
                                <th className="px-3 py-2 font-medium">
                                  Tên Table
                                </th>
                                <th className="px-3 py-2 font-medium">
                                  Engine
                                </th>
                                <th className="px-3 py-2 text-right font-medium">
                                  Rows
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredTables.map((table) => (
                                <tr
                                  key={table.name}
                                  className="hover:bg-neutral-100/60"
                                >
                                  <td className="px-3 py-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        selectTreeTable(instance, table.name)
                                      }
                                      className="font-medium text-neutral-900 hover:underline"
                                    >
                                      {table.name}
                                    </button>
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">
                                    {table.engine}
                                  </td>
                                  <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                                    {table.rowCount ?? "—"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </section>
                )}

                {tab === "browse" && selectedTable && tableData && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white p-3 shadow-sm">
                      <form
                        className="flex flex-wrap items-center gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          setSearchQuery(searchInput.trim());
                          setPage(1);
                        }}
                      >
                        <label
                          htmlFor="table-search"
                          className="text-xs text-slate-600"
                        >
                          Tìm kiếm:
                        </label>
                        <input
                          id="table-search"
                          value={searchInput}
                          onChange={(event) =>
                            setSearchInput(event.target.value)
                          }
                          className={`${inputClass} w-56`}
                          placeholder="Tìm trong các cột..."
                        />
                        <button type="submit" className={btnSecondary}>
                          Tìm
                        </button>
                        {searchQuery && (
                          <button
                            type="button"
                            className="text-xs text-slate-500 hover:underline"
                            onClick={() => {
                              setSearchInput("");
                              setSearchQuery("");
                              setPage(1);
                            }}
                          >
                            Xóa lọc
                          </button>
                        )}
                      </form>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedRows.size > 0 && (
                          <button
                            type="button"
                            className={btnDanger}
                            onClick={() =>
                              deleteRows(
                                tableData.rows.filter((row) =>
                                  selectedRows.has(rowIdentity(row)),
                                ),
                              )
                            }
                          >
                            Xóa đã chọn ({selectedRows.size})
                          </button>
                        )}
                        <button
                          type="button"
                          className={btnPrimary}
                          onClick={() => {
                            setRowError("");
                            setRowForm({ mode: "insert" });
                          }}
                        >
                          + Chèn
                        </button>
                      </div>
                    </div>

                    <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-2 text-xs text-slate-500">
                        <span>
                          Hiển thị{" "}
                          {tableData.total === 0 ? 0 : (page - 1) * limit + 1}–
                          {Math.min(page * limit, tableData.total)} trong{" "}
                          {tableData.total} bản ghi
                          {searchQuery ? ` · lọc: “${searchQuery}”` : ""}
                        </span>
                        <label className="flex items-center gap-2">
                          Dòng mỗi trang
                          <select
                            value={limit}
                            onChange={(event) => {
                              setLimit(Number(event.target.value));
                              setPage(1);
                            }}
                            className="rounded border border-neutral-200 bg-white px-2 py-1"
                          >
                            {[10, 25, 50, 100, 200].map((size) => (
                              <option key={size} value={size}>
                                {size}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="min-w-full border-collapse text-left text-xs">
                          <thead className="bg-slate-50 text-slate-600">
                            <tr>
                              <th className="w-9 border-b border-neutral-200 px-3 py-2">
                                <input
                                  type="checkbox"
                                  aria-label="Chọn tất cả dòng trên trang"
                                  checked={allVisibleSelected}
                                  onChange={(event) =>
                                    setSelectedRows(
                                      event.target.checked
                                        ? new Set(
                                            tableData.rows.map(rowIdentity),
                                          )
                                        : new Set(),
                                    )
                                  }
                                />
                              </th>
                              <th className="border-b border-neutral-200 px-3 py-2">
                                Thao tác
                              </th>
                              {tableData.columns.map((column) => (
                                <th
                                  key={column.name}
                                  className="whitespace-nowrap border-b border-neutral-200 px-3 py-2"
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleSort(column.name)}
                                    className="font-semibold hover:text-neutral-900"
                                  >
                                    {column.name}
                                    {order === column.name
                                      ? direction === "asc"
                                        ? " ↑"
                                        : " ↓"
                                      : ""}
                                  </button>
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {tableData.rows.map((row) => {
                              const key = rowIdentity(row);
                              return (
                                <tr
                                  key={key}
                                  className="hover:bg-neutral-100/40"
                                >
                                  <td className="px-3 py-2">
                                    <input
                                      type="checkbox"
                                      aria-label={`Chọn bản ghi ${key}`}
                                      checked={selectedRows.has(key)}
                                      onChange={(event) =>
                                        setSelectedRows((current) => {
                                          const next = new Set(current);
                                          if (event.target.checked)
                                            next.add(key);
                                          else next.delete(key);
                                          return next;
                                        })
                                      }
                                    />
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2">
                                    <button
                                      type="button"
                                      className="mr-2 text-neutral-900 hover:underline"
                                      onClick={() => {
                                        setRowError("");
                                        setRowForm({ mode: "edit", row });
                                      }}
                                    >
                                      Sửa
                                    </button>
                                    <button
                                      type="button"
                                      className="text-red-600 hover:underline"
                                      onClick={() => deleteRows([row])}
                                    >
                                      Xóa
                                    </button>
                                  </td>
                                  {tableData.columns.map((column) => (
                                    <td
                                      key={column.name}
                                      className="max-w-[360px] px-3 py-2 align-top font-mono text-[11px] text-slate-700"
                                    >
                                      <CellValue value={row[column.name]} />
                                    </td>
                                  ))}
                                </tr>
                              );
                            })}
                            {tableData.rows.length === 0 && (
                              <tr>
                                <td
                                  colSpan={tableData.columns.length + 2}
                                  className="px-4 py-10 text-center text-slate-400"
                                >
                                  Không tìm thấy bản ghi nào.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex items-center justify-between border-t border-neutral-200 px-4 py-2">
                        <span className="text-xs text-slate-500">
                          Trang {page} / {pageCount}
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className={btnSecondary}
                            disabled={page <= 1}
                            onClick={() => setPage((value) => value - 1)}
                          >
                            Trước
                          </button>
                          <button
                            type="button"
                            className={btnSecondary}
                            disabled={page >= pageCount}
                            onClick={() => setPage((value) => value + 1)}
                          >
                            Sau
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {tab === "structure" && selectedTable && tableData && (
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="font-semibold text-slate-900">
                          Structure: {selectedTable}
                        </h2>
                        <p className="text-xs text-slate-500">
                          {tableData.columns.length} columns ·{" "}
                          {tableData.indexes.length} indexes
                        </p>
                      </div>
                      <button
                        type="button"
                        className={btnPrimary}
                        onClick={() => openColumnForm("add-column")}
                      >
                        + Add column
                      </button>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white shadow-sm">
                      <table className="min-w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            {[
                              "Name",
                              "Type",
                              "NULL",
                              "Default",
                              "Key",
                              "Extra",
                              "Comment",
                              "Actions",
                            ].map((item) => (
                              <th
                                key={item}
                                className="border-b border-neutral-200 px-3 py-2"
                              >
                                {item}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {tableData.columns.map((column) => (
                            <tr
                              key={column.name}
                              ref={(element) => {
                                if (element)
                                  structureColumnRefs.current.set(
                                    column.name,
                                    element,
                                  );
                                else
                                  structureColumnRefs.current.delete(
                                    column.name,
                                  );
                              }}
                              className={
                                highlightedColumn === column.name
                                  ? "bg-amber-50 outline outline-1 outline-amber-300"
                                  : undefined
                              }
                            >
                              <td className="px-3 py-2 font-semibold text-slate-800">
                                {column.name}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                {column.columnType}
                              </td>
                              <td className="px-3 py-2">
                                {column.nullable ? "YES" : "NO"}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                {column.defaultValue ?? "NULL"}
                              </td>
                              <td className="px-3 py-2">{column.key || "—"}</td>
                              <td className="px-3 py-2">
                                {column.extra || "—"}
                              </td>
                              <td className="px-3 py-2">
                                {column.comment || "—"}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2">
                                <button
                                  type="button"
                                  className="mr-2 text-neutral-900 hover:underline"
                                  onClick={() =>
                                    openColumnForm("edit-column", column)
                                  }
                                >
                                  Change
                                </button>
                                <button
                                  type="button"
                                  className="text-red-600 hover:underline"
                                  onClick={() => void deleteColumn(column)}
                                >
                                  Delete
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white shadow-sm">
                      <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-800">
                            Indexes
                          </h3>
                          <p className="text-xs text-slate-500">
                            Primary, unique, and regular indexes
                          </p>
                        </div>
                        <button
                          type="button"
                          className={btnSecondary}
                          onClick={() => {
                            setDialogError("");
                            setIndexModalOpen(true);
                          }}
                        >
                          + Add index
                        </button>
                      </div>
                      <table className="min-w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            {["Name", "Type", "Columns", "Actions"].map(
                              (item) => (
                                <th
                                  key={item}
                                  className="border-b border-neutral-200 px-3 py-2"
                                >
                                  {item}
                                </th>
                              ),
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {tableData.indexes.map((index) => (
                            <tr key={index.name}>
                              <td className="px-3 py-2 font-semibold">
                                {index.name}
                              </td>
                              <td className="px-3 py-2">
                                {index.primary
                                  ? "PRIMARY"
                                  : index.unique
                                    ? "UNIQUE"
                                    : "INDEX"}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                {index.columns.join(", ")}
                              </td>
                              <td className="px-3 py-2">
                                {!index.primary && (
                                  <button
                                    type="button"
                                    className="text-red-600 hover:underline"
                                    onClick={() => deleteIndex(index)}
                                  >
                                    Delete
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                          {tableData.indexes.length === 0 && (
                            <tr>
                              <td
                                colSpan={4}
                                className="px-3 py-5 text-center text-slate-400"
                              >
                                No indexes.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                {tab === "sql" && (
                  <section className="space-y-4">
                    <form
                      onSubmit={runSql}
                      className="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3">
                        <div>
                          <h2 className="text-sm font-semibold text-slate-900">
                            Trình soạn SQL
                          </h2>
                          <p className="text-xs text-slate-500">
                            Tối đa 50 câu lệnh trong mỗi lần chạy · ngăn cách
                            bằng dấu chấm phẩy
                          </p>
                        </div>
                        <button
                          type="button"
                          className={btnSecondary}
                          onClick={() =>
                            setQueryInput(
                              selectedTable
                                ? `SELECT * FROM ${quotedName(selectedTable)} LIMIT 25;`
                                : "SHOW TABLES;",
                            )
                          }
                        >
                          Mẫu truy vấn
                        </button>
                      </div>
                      <textarea
                        value={queryInput}
                        onChange={(event) => setQueryInput(event.target.value)}
                        spellCheck={false}
                        className="min-h-64 w-full resize-y border-0 bg-slate-950 p-4 font-mono text-sm text-emerald-100 outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500"
                        placeholder={`SELECT * FROM ${selectedTable ? quotedName(selectedTable) : "your_table"} LIMIT 25;`}
                        aria-label="Câu lệnh SQL"
                      />
                      <div className="flex justify-end border-t border-neutral-200 px-4 py-3">
                        <button
                          type="submit"
                          className={btnPrimary}
                          disabled={sqlBusy || !queryInput.trim()}
                        >
                          {sqlBusy ? "Đang chạy..." : "▶ Thực thi"}
                        </button>
                      </div>
                    </form>
                    <SqlResults results={sqlResults} loading={sqlBusy} />
                  </section>
                )}

                {tab === "transfer" && (
                  <section className="grid gap-4 xl:grid-cols-2">
                    <div className="space-y-4 rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
                      <div>
                        <h2 className="font-semibold text-slate-900">
                          Xuất dữ liệu
                        </h2>
                        <p className="mt-1 text-xs text-slate-500">
                          Tải toàn bộ bảng đang chọn, bao gồm cấu trúc khi xuất
                          SQL.
                        </p>
                      </div>
                      {selectedTable ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className={btnPrimary}
                            onClick={() => downloadTable("sql")}
                          >
                            Tải SQL
                          </button>
                          <button
                            type="button"
                            className={btnSecondary}
                            onClick={() => downloadTable("csv")}
                          >
                            Tải CSV
                          </button>
                        </div>
                      ) : (
                        <Notice kind="info">
                          Chọn một bảng từ thanh bên để xuất SQL hoặc CSV.
                        </Notice>
                      )}
                    </div>
                    <form
                      onSubmit={importSql}
                      className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4 shadow-sm"
                    >
                      <div>
                        <h2 className="font-semibold text-slate-900">
                          Nhập script SQL
                        </h2>
                        <p className="mt-1 text-xs text-slate-500">
                          Chạy script trên database đang chọn. Kiểm tra kỹ câu
                          lệnh trước khi nhập.
                        </p>
                      </div>
                      <input
                        type="file"
                        accept=".sql,.txt,text/plain,application/sql"
                        className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border file:border-neutral-200 file:bg-white file:px-3 file:py-1.5 file:text-xs"
                        onChange={async (event) => {
                          const file = event.target.files?.[0];
                          if (!file) return;
                          setImportText(await file.text());
                          event.target.value = "";
                        }}
                      />
                      <textarea
                        value={importText}
                        onChange={(event) => setImportText(event.target.value)}
                        className={`${inputClass} min-h-52 font-mono text-xs`}
                        placeholder="Hoặc dán SQL vào đây..."
                      />
                      <button
                        type="submit"
                        className={btnPrimary}
                        disabled={importBusy || !importText.trim()}
                      >
                        {importBusy ? "Đang nhập..." : "Thực thi script"}
                      </button>
                    </form>
                    <div className="xl:col-span-2">
                      <SqlResults results={sqlResults} loading={importBusy} />
                    </div>
                  </section>
                )}

                {tab === "operations" && (
                  <section className="space-y-4">
                    <div className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
                      <h2 className="font-semibold text-slate-900">
                        Database: {databaseTitle}
                      </h2>
                      <p className="mt-1 text-sm text-slate-500">
                        Quản lý database hiện tại và các bảng trong đó.
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        {!instance.shared && (
                          <>
                            <button
                              type="button"
                              className={btnSecondary}
                              onClick={() => {
                                setDialogError("");
                                setSchemaName(selectedSchema);
                                setSchemaModal("create");
                              }}
                            >
                              Tạo database khác
                            </button>
                            <button
                              type="button"
                              className={btnDanger}
                              disabled={currentSchemaIsRoot}
                              onClick={() => {
                                setDialogError("");
                                setSchemaModal("delete");
                              }}
                            >
                              Xóa database hiện tại
                            </button>
                          </>
                        )}
                      </div>
                      {!instance.shared && currentSchemaIsRoot && (
                        <p className="mt-2 text-xs text-slate-500">
                          Database mặc định của instance không thể xóa tại đây.
                        </p>
                      )}
                    </div>
                    {selectedTable && (
                      <div className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
                        <h2 className="font-semibold text-slate-900">
                          Bảng: {selectedTable}
                        </h2>
                        <p className="mt-1 text-sm text-slate-500">
                          Đổi tên, xóa dữ liệu hoặc xóa hẳn bảng.
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            className={btnSecondary}
                            onClick={() => {
                              setDialogError("");
                              setRenameTarget({ kind: "table" });
                              setRenameValue(selectedTable);
                            }}
                          >
                            Đổi tên bảng
                          </button>
                          <button
                            type="button"
                            className={btnDanger}
                            onClick={truncateTable}
                          >
                            Xóa toàn bộ dòng
                          </button>
                          <button
                            type="button"
                            className={btnDanger}
                            onClick={deleteTable}
                          >
                            Xóa bảng
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {loadingTable && !tableData && (
                  <div className="rounded-lg border border-neutral-200 bg-white p-8 text-center text-sm text-slate-500">
                    Đang tải cấu trúc và dữ liệu bảng...
                  </div>
                )}
                {selectedTable && !tableData && !loadingTable && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                    Chưa tải được thông tin bảng. Hãy thử làm mới hoặc chọn lại
                    bảng.
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      <Modal
        open={databaseModalMode !== null}
        onClose={() => {
          if (!databaseBusy) {
            setDatabaseModalMode(null);
            setDatabaseTarget(null);
            setDialogError("");
          }
        }}
        title={
          databaseModalMode === "rename"
            ? "Đổi tên database"
            : "Tạo database mới"
        }
      >
        <form
          onSubmit={(event) => void submitDatabase(event)}
          className="space-y-4"
        >
          {dialogError && <Notice kind="error">{dialogError}</Notice>}
          <label className="block">
            <span className={labelClass}>Tên database</span>
            <input
              required
              autoFocus
              minLength={1}
              maxLength={48}
              pattern="[a-zA-Z0-9_]+"
              value={newDatabaseName}
              onChange={(event) => setNewDatabaseName(event.target.value)}
              className={inputClass}
            />
          </label>
          {databaseModalMode === "create" && (
            <p className="text-sm text-slate-500">
              Tài khoản kết nối được tạo tự động và chỉ có quyền trên database
              này.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setDatabaseModalMode(null);
                setDatabaseTarget(null);
                setDialogError("");
              }}
              disabled={databaseBusy}
            >
              Hủy
            </button>
            <button
              type="submit"
              className={btnPrimary}
              disabled={databaseBusy}
            >
              {databaseBusy
                ? "Đang lưu..."
                : databaseModalMode === "rename"
                  ? "Lưu tên mới"
                  : "Tạo database"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={schemaModal !== null}
        onClose={() => {
          if (!schemaBusy) {
            setSchemaModal(null);
            setDialogError("");
          }
        }}
        title={schemaModal === "delete" ? "Xóa database" : "Tạo database"}
      >
        {schemaModal === "delete" ? (
          <div className="space-y-4">
            {dialogError && <Notice kind="error">{dialogError}</Notice>}
            <Notice kind="error">
              Xóa database “{selectedSchema}” sẽ xóa vĩnh viễn toàn bộ bảng và
              dữ liệu.
            </Notice>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={btnSecondary}
                onClick={() => setSchemaModal(null)}
                disabled={schemaBusy}
              >
                Hủy
              </button>
              <button
                type="button"
                className={btnDanger}
                disabled={schemaBusy || currentSchemaIsRoot}
                onClick={() => void submitSchema()}
              >
                {schemaBusy ? "Đang xóa..." : "Xóa database"}
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(event) => void submitSchema(event)}
            className="space-y-4"
          >
            {dialogError && <Notice kind="error">{dialogError}</Notice>}
            <label className="block">
              <span className={labelClass}>Tên database</span>
              <input
                required
                autoFocus
                value={schemaName}
                onChange={(event) => setSchemaName(event.target.value)}
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Collation (tùy chọn)</span>
              <select
                value={schemaCollation}
                onChange={(event) => setSchemaCollation(event.target.value)}
                className={inputClass}
              >
                <option value="">Mặc định MySQL</option>
                <option value="utf8mb4_0900_ai_ci">utf8mb4_0900_ai_ci</option>
                <option value="utf8mb4_unicode_ci">utf8mb4_unicode_ci</option>
                <option value="utf8mb4_general_ci">utf8mb4_general_ci</option>
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={btnSecondary}
                onClick={() => setSchemaModal(null)}
                disabled={schemaBusy}
              >
                Hủy
              </button>
              <button
                type="submit"
                className={btnPrimary}
                disabled={schemaBusy}
              >
                {schemaBusy ? "Đang tạo..." : "Tạo database"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {tableFormMode !== null && (
        <TableForm
          key={`${tableFormMode}-${editingColumn?.name ?? ""}`}
          open
          mode={tableFormMode}
          table={selectedTable}
          columns={
            tableData?.columns ?? treeColumns[`${id}.${selectedTable}`] ?? []
          }
          initialColumn={
            editingColumn ? columnToInput(editingColumn) : undefined
          }
          editingColumnName={editingColumn?.name}
          busy={tableFormBusy}
          error={dialogError}
          onClose={() => {
            if (!tableFormBusy) {
              setTableFormMode(null);
              setEditingColumn(null);
              setDialogError("");
            }
          }}
          onSubmit={(value) => void submitTableForm(value)}
        />
      )}

      {rowForm && tableData && selectedTable && (
        <RowForm
          key={`${rowForm.mode}-${rowForm.row ? rowIdentity(rowForm.row) : "new"}`}
          open
          mode={rowForm.mode}
          table={selectedTable}
          columns={tableData.columns}
          initial={rowForm.row}
          busy={rowBusy}
          error={rowError}
          onClose={() => {
            if (!rowBusy) setRowForm(null);
          }}
          onSubmit={(values) => void submitRow(values)}
        />
      )}

      <Modal
        open={renameTarget !== null}
        onClose={() => {
          if (!renameBusy) {
            setRenameTarget(null);
            setDialogError("");
          }
        }}
        title="Rename table"
      >
        <form onSubmit={submitRename} className="space-y-4">
          {dialogError && <Notice kind="error">{dialogError}</Notice>}
          <label className="block">
            <span className={labelClass}>New name</span>
            <input
              required
              autoFocus
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              className={inputClass}
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setRenameTarget(null)}
              disabled={renameBusy}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary} disabled={renameBusy}>
              {renameBusy ? "Saving..." : "Save"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={indexModalOpen}
        onClose={() => {
          if (!indexBusy) {
            setIndexModalOpen(false);
            setDialogError("");
          }
        }}
        title="Create index"
      >
        <form onSubmit={submitIndex} className="space-y-4">
          {dialogError && <Notice kind="error">{dialogError}</Notice>}
          <label className="block">
            <span className={labelClass}>Index name</span>
            <input
              required
              value={indexName}
              onChange={(event) => setIndexName(event.target.value)}
              className={inputClass}
            />
          </label>
          <fieldset>
            <legend className={labelClass}>Columns to index</legend>
            <div className="max-h-40 space-y-2 overflow-auto rounded-lg border border-neutral-200 p-3">
              {(tableData?.columns ?? []).map((column) => (
                <label
                  key={column.name}
                  className="flex items-center gap-2 text-sm text-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={indexColumns.includes(column.name)}
                    onChange={(event) =>
                      setIndexColumns((current) =>
                        event.target.checked
                          ? [...current, column.name]
                          : current.filter((name) => name !== column.name),
                      )
                    }
                  />
                  {column.name}{" "}
                  <span className="font-mono text-xs text-slate-400">
                    {column.columnType}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={indexUnique}
              onChange={(event) => setIndexUnique(event.target.checked)}
            />
            UNIQUE (duplicate values are not allowed)
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className={btnSecondary}
              onClick={() => setIndexModalOpen(false)}
              disabled={indexBusy}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={btnPrimary}
              disabled={indexBusy || indexColumns.length === 0}
            >
              {indexBusy ? "Creating..." : "Create index"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function SqlResults({
  results,
  loading,
}: {
  results: QueryResult[];
  loading: boolean;
}) {
  if (loading)
    return (
      <div className="rounded-lg border border-neutral-200 bg-white p-5 text-sm text-slate-500">
        Đang thực thi câu lệnh...
      </div>
    );
  if (results.length === 0) return null;
  return (
    <div className="space-y-3">
      {results.map((result, index) => (
        <section
          key={`${index}-${result.statement}`}
          className="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-slate-50 px-4 py-2 text-xs">
            <code
              className="max-w-[80%] truncate text-slate-700"
              title={result.statement}
            >
              {result.statement}
            </code>
            <span className="text-slate-500">{result.durationMs} ms</span>
          </div>
          {result.kind === "affected" ? (
            <p className="p-4 text-sm text-emerald-700">
              Hoàn tất · {result.affectedRows ?? 0} dòng bị ảnh hưởng
              {result.insertId ? ` · insert id ${result.insertId}` : ""}
            </p>
          ) : (
            <div className="max-h-[32rem] overflow-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="sticky top-0 bg-white">
                  <tr>
                    {(result.columns ?? []).map((column) => (
                      <th
                        key={column}
                        className="border-b border-neutral-200 px-3 py-2 font-semibold text-slate-600"
                      >
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(result.rows ?? []).map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {(result.columns ?? []).map((column) => (
                        <td
                          key={column}
                          className="max-w-80 px-3 py-2 font-mono text-[11px]"
                        >
                          <CellValue value={row[column]} />
                        </td>
                      ))}
                    </tr>
                  ))}
                  {(result.rows ?? []).length === 0 && (
                    <tr>
                      <td
                        colSpan={result.columns?.length ?? 1}
                        className="px-3 py-5 text-center text-slate-400"
                      >
                        Truy vấn không trả về dòng dữ liệu.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
