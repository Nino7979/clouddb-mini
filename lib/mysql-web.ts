import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { ApiError, assertIdentifier, quoteId } from "@/lib/db-connection";

/**
 * Lớp tiện ích mô phỏng các thao tác của phpMyAdmin trên một instance MySQL:
 * liệt kê schema/bảng, đọc cấu trúc, đọc dữ liệu, dựng DDL và kết xuất SQL.
 */

export type ColumnInfo = {
  name: string;
  columnType: string;
  dataType: string;
  nullable: boolean;
  defaultValue: string | null;
  collation: string | null;
  extra: string;
  key: string;
  comment: string;
  ordinalPosition: number;
  generationExpression: string;
};

export type IndexInfo = {
  name: string;
  columns: string[];
  unique: boolean;
  primary: boolean;
};

export type TableSummary = {
  name: string;
  engine: string;
  collation: string;
  comment: string;
  rowCount: number | null;
};

const SYSTEM_SCHEMA_LIST = new Set([
  "information_schema",
  "performance_schema",
  "mysql",
  "sys",
]);

/** Số bảng tối đa được đếm chính xác số dòng (tránh quét quá lâu). */
const EXACT_COUNT_LIMIT = 60;


/** Danh sách schema người dùng, ẩn các schema hệ thống. */
export async function listSchemas(pool: Pool): Promise<string[]> {
  const [rows] = await pool.query<RowDataPacket[]>("SHOW DATABASES");
  return rows
    .map((row) => String(row.Database))
    .filter((name) => !SYSTEM_SCHEMA_LIST.has(name));
}

/** Liệt kê bảng kèm số dòng (đếm chính xác cho tối đa EXACT_COUNT_LIMIT bảng). */
export async function listTables(
  pool: Pool,
  schema: string,
): Promise<TableSummary[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT TABLE_NAME AS name, ENGINE AS engine, TABLE_COLLATION AS collation, TABLE_COMMENT AS comment
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'
     ORDER BY TABLE_NAME`,
    [schema],
  );

  const tables: TableSummary[] = rows.map((row) => ({
    name: String(row.name),
    engine: row.engine ? String(row.engine) : "—",
    collation: row.collation ? String(row.collation) : "—",
    comment: row.comment ? String(row.comment) : "",
    rowCount: null,
  }));

  await Promise.all(
    tables.slice(0, EXACT_COUNT_LIMIT).map(async (table) => {
      try {
        const [counts] = await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS total FROM ${quoteId(schema)}.${quoteId(table.name)}`,
        );
        table.rowCount = Number(counts[0]?.total ?? 0);
      } catch {
        table.rowCount = null;
      }
    }),
  );

  return tables;
}

export type TableStructure = {
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  primaryKey: string[];
};

/** Đọc cấu trúc bảng: cột, chỉ mục, khóa chính. */
export async function describeTable(
  pool: Pool,
  schema: string,
  table: string,
): Promise<TableStructure> {
  const [columnRows] = await pool.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS columnType, DATA_TYPE AS dataType,
            IS_NULLABLE AS isNullable, COLUMN_DEFAULT AS defaultValue, COLLATION_NAME AS collation,
            EXTRA AS extra, COLUMN_KEY AS \`columnKey\`, COLUMN_COMMENT AS comment,
            ORDINAL_POSITION AS ordinalPosition, GENERATION_EXPRESSION AS generationExpression
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
     ORDER BY ORDINAL_POSITION`,
    [schema, table],
  );

  const columns: ColumnInfo[] = columnRows.map((row) => ({
    name: String(row.name),
    columnType: String(row.columnType),
    dataType: String(row.dataType),
    nullable: String(row.isNullable).toUpperCase() === "YES",
    defaultValue: row.defaultValue === null ? null : String(row.defaultValue),
    collation: row.collation ? String(row.collation) : null,
    extra: row.extra ? String(row.extra) : "",
    key: row.columnKey ? String(row.columnKey) : "",
    comment: row.comment ? String(row.comment) : "",
    ordinalPosition: Number(row.ordinalPosition),
    generationExpression: row.generationExpression ? String(row.generationExpression) : "",
  }));

  const [indexRows] = await pool.query<RowDataPacket[]>(
    `SELECT INDEX_NAME AS name, COLUMN_NAME AS columnName, NON_UNIQUE AS nonUnique
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
     ORDER BY INDEX_NAME, SEQ_IN_INDEX`,
    [schema, table],
  );

  const indexMap = new Map<string, IndexInfo>();
  for (const row of indexRows) {
    const name = String(row.name);
    const entry = indexMap.get(name) ?? {
      name,
      columns: [],
      unique: Number(row.nonUnique) === 0,
      primary: name === "PRIMARY",
    };
    if (row.columnName) entry.columns.push(String(row.columnName));
    indexMap.set(name, entry);
  }

  const indexes = [...indexMap.values()].sort(
    (a, b) => Number(b.primary) - Number(a.primary),
  );

  return {
    columns,
    indexes,
    primaryKey: (indexMap.get("PRIMARY")?.columns ?? []).slice(),
  };
}

/** Các kiểu dữ liệu không cast sang CHAR khi tìm kiếm (tránh quét blob lớn). */
const BINARY_TYPES = new Set([
  "blob",
  "tinyblob",
  "mediumblob",
  "longblob",
  "binary",
  "varbinary",
  "bit",
  "geometry",
  "point",
  "linestring",
  "polygon",
]);

export type PageOptions = {
  page?: number;
  limit?: number;
  order?: string | null;
  dir?: string | null;
  search?: string | null;
};

export type TablePage = {
  rows: Record<string, unknown>[];
  total: number;
  page: number;
  limit: number;
  order: string | null;
  dir: "asc" | "desc";
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

function serializeValue(value: unknown): unknown {
  if (Buffer.isBuffer(value)) return `0x${value.toString("hex")}`;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object") return JSON.stringify(value);
  return value;
}

function serializeRow(row: RowDataPacket): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    result[key] = serializeValue(value);
  }
  return result;
}

/** Lấy một trang dữ liệu của bảng: sắp xếp, phân trang, tìm kiếm. */
export async function browseTable(
  pool: Pool,
  schema: string,
  table: string,
  structure: TableStructure,
  options: PageOptions = {},
): Promise<TablePage> {
  const limit = clamp(Number(options.limit) || 25, 1, 200);
  const page = Math.max(1, Math.floor(Number(options.page) || 1));
  const offset = (page - 1) * limit;

  const columnNames = new Set(structure.columns.map((c) => c.name));
  const order = options.order && columnNames.has(options.order) ? options.order : null;
  const dir = String(options.dir).toLowerCase() === "desc" ? "desc" : "asc";

  const search = (options.search ?? "").trim();
  const searchable = structure.columns.filter(
    (c) =>
      !BINARY_TYPES.has(c.dataType) &&
      !/blob|binary|geometry/i.test(c.dataType) &&
      !/geography/i.test(c.dataType),
  );

  const whereClause =
    search.length > 0 && searchable.length > 0
      ? ` WHERE ${searchable
          .map((c) => `CAST(${quoteId(c.name)} AS CHAR) LIKE ?`)
          .join(" OR ")}`
      : "";
  const params = search.length > 0 ? searchable.map(() => `%${search}%`) : [];

  const from = `${quoteId(schema)}.${quoteId(table)}`;

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM ${from}${whereClause}`,
    params,
  );
  const total = Number(countRows[0]?.total ?? 0);

  const orderClause = order
    ? ` ORDER BY ${quoteId(order)} ${dir === "desc" ? "DESC" : "ASC"}`
    : "";

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM ${from}${whereClause}${orderClause} LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  return {
    rows: rows.map(serializeRow),
    total,
    page,
    limit,
    order,
    dir,
  };
}

/**
 * Chuẩn hóa giá trị input từ form trước khi truyền làm tham số.
 * Chuỗi rỗng chuyển thành NULL là hành vi thân thiện kiểu phpMyAdmin? Không:
 * phpMyAdmin giữ chuỗi rỗng cho cột chuỗi. Ta giữ nguyên, chỉ đổi khi cột
 * có kiểu số nguyên/ngày tháng thì để MySQL tự xử lý lỗi rõ ràng.
 */
function normalizeCellValue(value: unknown) {
  // Chỉ giá trị không được gửi lên mới coi là NULL. Chuỗi rỗng được giữ nguyên
  // để chèn được vào cột NOT NULL (giống hành vi của phpMyAdmin).
  if (value === undefined) return null;
  return value;
}

/** Thêm một bản ghi. Trả về số bản ghi đã chèn và insertId. */
export async function insertRow(
  pool: Pool,
  schema: string,
  table: string,
  columns: string[],
  values: unknown[],
): Promise<{ affectedRows: number; insertId: number | null }> {
  if (columns.length !== values.length) {
    throw new ApiError(400, "Số lượng cột và giá trị không khớp.");
  }

  const sql =
    columns.length === 0
      ? `INSERT INTO ${quoteId(schema)}.${quoteId(table)} () VALUES ()`
      : `INSERT INTO ${quoteId(schema)}.${quoteId(table)} (${columns
          .map((c) => quoteId(c))
          .join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;

  const [result] = await pool.query<ResultSetHeader>(sql, values.map(normalizeCellValue));
  return {
    affectedRows: result.affectedRows ?? 0,
    insertId: result.insertId ? Number(result.insertId) : null,
  };
}

/** Xây mệnh đề WHERE định danh đúng một bản ghi (ưu tiên khóa chính). */
function buildRowWhere(
  structure: TableStructure,
  row: Record<string, unknown>,
): { clause: string; params: unknown[] } {
  const pk = structure.primaryKey;
  if (pk.length > 0) {
    const parts: unknown[] = [];
    for (const column of pk) {
      if (!(column in row)) {
        throw new ApiError(400, `Thiếu giá trị khóa chính ${column}.`);
      }
      parts.push(row[column]);
    }
    return {
      clause: pk.map((c) => `${quoteId(c)} <=> ?`).join(" AND "),
      params: parts,
    };
  }

  // Không có khóa chính: so khớp toàn bộ cột hiện có của dòng.
  const entries = Object.entries(row).filter(([key]) =>
    structure.columns.some((c) => c.name === key),
  );
  if (entries.length === 0) {
    throw new ApiError(400, "Không đủ thông tin để xác định bản ghi.");
  }
  return {
    clause: entries
      .map(([key, value]) =>
        value === null ? `${quoteId(key)} IS NULL` : `${quoteId(key)} <=> ?`,
      )
      .join(" AND "),
    params: entries.filter(([, v]) => v !== null).map(([, v]) => v),
  };
}

/** Cập nhật một bản ghi, xác định bởi khóa chính (hoặc toàn bộ cột nếu không có PK). */
export async function updateRow(
  pool: Pool,
  schema: string,
  table: string,
  structure: TableStructure,
  changes: Record<string, unknown>,
  whereRow: Record<string, unknown>,
): Promise<number> {
  const assignments = Object.keys(changes).filter((key) =>
    structure.columns.some((c) => c.name === key),
  );
  if (assignments.length === 0) throw new ApiError(400, "Không có thay đổi nào.");
  for (const name of assignments) {
    const column = structure.columns.find((item) => item.name === name);
    if (column && !column.nullable && (changes[name] === null || changes[name] === undefined)) {
      throw new ApiError(400, `Column "${name}" cannot be set to NULL.`);
    }
  }

  const { clause, params } = buildRowWhere(structure, whereRow);

  const sql = `UPDATE ${quoteId(schema)}.${quoteId(table)} SET ${assignments
    .map((c) => `${quoteId(c)} = ?`)
    .join(", ")} WHERE ${clause} LIMIT 1`;

  const [result] = await pool.query<ResultSetHeader>(
    sql,
    [...assignments.map((c) => normalizeCellValue(changes[c])), ...params],
  );
  return result.affectedRows ?? 0;
}

/** Xóa một bản ghi. */
export async function deleteRow(
  pool: Pool,
  schema: string,
  table: string,
  structure: TableStructure,
  whereRow: Record<string, unknown>,
): Promise<number> {
  const { clause, params } = buildRowWhere(structure, whereRow);
  const sql = `DELETE FROM ${quoteId(schema)}.${quoteId(table)} WHERE ${clause} LIMIT 1`;
  const [result] = await pool.query<ResultSetHeader>(sql, params);
  return result.affectedRows ?? 0;
}

/** Xóa nhiều bản ghi cùng lúc. */
export async function deleteRows(
  pool: Pool,
  schema: string,
  table: string,
  structure: TableStructure,
  rows: Record<string, unknown>[],
): Promise<number> {
  let deleted = 0;
  for (const row of rows) {
    deleted += await deleteRow(pool, schema, table, structure, row);
  }
  return deleted;
}

/** Các kiểu dữ liệu được phép chọn trong form tạo bảng. */
export const BASE_TYPES = [
  "int",
  "bigint",
  "mediumint",
  "smallint",
  "tinyint",
  "decimal",
  "float",
  "double",
  "varchar",
  "char",
  "binary",
  "varbinary",
  "tinytext",
  "text",
  "mediumtext",
  "longtext",
  "tinyblob",
  "blob",
  "mediumblob",
  "longblob",
  "date",
  "datetime",
  "timestamp",
  "time",
  "year",
  "json",
  "boolean",
] as const;

const TYPE_SET = new Set<string>(BASE_TYPES);
const NUMERIC_TYPE_RE = /int|decimal|numeric|float|double|real|year/;

export type ColumnInput = {
  name: string;
  type: string;
  length?: string | null;
  unsigned?: boolean;
  zerofill?: boolean;
  binary?: boolean;
  nullable?: boolean;
  defaultValue?: string | null;
  collation?: string | null;
  autoIncrement?: boolean;
  primaryKey?: boolean;
  comment?: string | null;
  generatedType?: "virtual" | "stored" | null;
  generationExpression?: string | null;
};

function validateGeneratedExpression(expression: string): string {
  const value = expression.trim();
  if (
    !value ||
    value.length > 1000 ||
    !/^[A-Za-z0-9_`'"().,\s+\-*/%<>!=|&^?:$]+$/.test(value) ||
    /--|\/\*|\*\/|#|;/.test(value)
  ) {
    throw new ApiError(400, "Generated column expression is invalid.");
  }

  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  const stack: string[] = [];
  let quote = "";
  let escaped = false;
  for (const char of value) {
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === quote) {
        quote = "";
      }
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
    } else if (char === "(" || char === "[" || char === "{") {
      stack.push(char);
    } else if (char in pairs && stack.pop() !== pairs[char]) {
      throw new ApiError(400, "Generated column expression is invalid.");
    }
  }
  if (quote || stack.length) {
    throw new ApiError(400, "Generated column expression is invalid.");
  }
  return value;
}

/** Dựng định nghĩa một cột trong câu lệnh DDL. */
export function buildColumnDefinitionSql(pool: Pool, column: ColumnInput): string {
  for (const [field, value] of Object.entries({
    unsigned: column.unsigned,
    zerofill: column.zerofill,
    binary: column.binary,
    nullable: column.nullable,
    autoIncrement: column.autoIncrement,
    primaryKey: column.primaryKey,
  })) {
    if (value !== undefined && typeof value !== "boolean") {
      throw new ApiError(400, `Invalid column attribute: ${field}.`);
    }
  }
  if (
    column.generatedType !== undefined &&
    column.generatedType !== null &&
    column.generatedType !== "virtual" &&
    column.generatedType !== "stored"
  ) {
    throw new ApiError(400, "Invalid generated column type.");
  }
  if (
    column.generationExpression !== undefined &&
    column.generationExpression !== null &&
    typeof column.generationExpression !== "string"
  ) {
    throw new ApiError(400, "Generated column expression must be text.");
  }

  const name = assertIdentifier(column.name, "Column name");
  const type = String(column.type ?? "").trim().toLowerCase();
  if (!TYPE_SET.has(type)) {
    throw new ApiError(400, `Data type "${column.type}" is not supported.`);
  }

  let suffix = "";
  if (column.length) {
    const length = String(column.length).trim();
    if (!/^\d{1,5}(,\d{1,2})?$/.test(length)) {
      throw new ApiError(400, `Invalid length/values for column ${name}.`);
    }
    suffix = `(${length})`;
  }
  const numericType = NUMERIC_TYPE_RE.test(type);
  const characterType = /^(char|varchar|tinytext|text|mediumtext|longtext)$/.test(type);
  const binaryType = /^(char|varchar)$/.test(type);
  if (column.zerofill && !numericType) {
    throw new ApiError(400, "ZEROFILL is only supported for numeric types.");
  }
  if (column.binary && !binaryType) {
    throw new ApiError(400, "BINARY is only supported for CHAR and VARCHAR.");
  }
  if (column.zerofill) suffix += " UNSIGNED ZEROFILL";
  else if (column.unsigned && numericType) suffix += " UNSIGNED";
  if (column.binary) suffix += " BINARY";
  if (column.collation) {
    if (
      typeof column.collation !== "string" ||
      !characterType ||
      !/^[A-Za-z0-9_]{1,64}$/.test(column.collation)
    ) {
      throw new ApiError(400, "Collation is invalid for this data type.");
    }
    suffix += ` COLLATE ${column.collation}`;
  }

  const parts = [`${quoteId(name)} ${type.toUpperCase()}${suffix}`];
  if (column.generatedType) {
    if (column.autoIncrement || column.primaryKey || String(column.defaultValue ?? "").trim()) {
      throw new ApiError(400, "Generated columns do not support DEFAULT, AUTO_INCREMENT, or PRIMARY KEY.");
    }
    const expression = validateGeneratedExpression(String(column.generationExpression ?? ""));
    parts.push(`GENERATED ALWAYS AS (${expression}) ${column.generatedType.toUpperCase()}`);
  } else if (column.generationExpression) {
    throw new ApiError(400, "Select VIRTUAL or STORED for a generated column.");
  }
  parts.push(column.nullable === false ? "NOT NULL" : "NULL");

  const rawDefault =
    column.defaultValue === undefined || column.defaultValue === null
      ? ""
      : String(column.defaultValue).trim();

  if (rawDefault.length > 0) {
    if (/^(CURRENT_TIMESTAMP(\(\d\))?|NOW\(\)|NULL|TRUE|FALSE)$/i.test(rawDefault)) {
      parts.push(`DEFAULT ${rawDefault.toUpperCase().replace("NOW()", "CURRENT_TIMESTAMP")}`);
    } else if (/^-?\d+(\.\d+)?$/.test(rawDefault) && NUMERIC_TYPE_RE.test(type)) {
      parts.push(`DEFAULT ${rawDefault}`);
    } else {
      parts.push(`DEFAULT ${pool.escape(rawDefault)}`);
    }
  } else if (!column.generatedType && column.nullable !== false) {
    parts.push("DEFAULT NULL");
  }

  if (column.autoIncrement) {
    if (!/int/.test(type)) {
      throw new ApiError(400, `Cột ${name}: AUTO_INCREMENT chỉ dùng cho kiểu số nguyên.`);
    }
    parts.push("AUTO_INCREMENT");
  }
  if (column.comment) parts.push(`COMMENT ${pool.escape(String(column.comment))}`);

  return parts.join(" ");
}

/** Dựng câu CREATE TABLE từ form tạo bảng. */
export function buildCreateTableSql(
  pool: Pool,
  schema: string,
  table: string,
  columns: ColumnInput[],
  engine?: string | null,
  collation?: string | null,
): string {
  assertIdentifier(table, "Tên bảng");
  if (!Array.isArray(columns) || columns.length === 0) {
    throw new ApiError(400, "Bảng cần ít nhất một cột.");
  }
  if (columns.length > 64) {
    throw new ApiError(400, "Mỗi bảng tối đa 64 cột.");
  }

  const seen = new Set<string>();
  for (const column of columns) {
    if (seen.has(column.name)) {
      throw new ApiError(400, `Cột "${column.name}" bị trùng tên.`);
    }
    seen.add(column.name);
  }

  const definitions = columns.map((column) => buildColumnDefinitionSql(pool, column));
  const primaryKey = columns.filter((c) => c.primaryKey).map((c) => quoteId(c.name));
  if (primaryKey.length > 0) definitions.push(`PRIMARY KEY (${primaryKey.join(", ")})`);

  const engineName = /^[A-Za-z0-9_]{1,32}$/.test(String(engine ?? ""))
    ? String(engine)
    : "InnoDB";

  let sql = `CREATE TABLE ${quoteId(schema)}.${quoteId(table)} (\n  ${definitions.join(
    ",\n  ",
  )}\n) ENGINE=${engineName} DEFAULT CHARSET=utf8mb4`;

  if (collation && /^[A-Za-z0-9_]{1,64}$/.test(collation)) {
    sql += ` COLLATE=${collation}`;
  }
  return sql;
}

/** Dựng câu ALTER TABLE ... ADD COLUMN. */
export function buildAddColumnSql(
  pool: Pool,
  schema: string,
  table: string,
  column: ColumnInput,
  after?: string | null,
): string {
  let sql = `ALTER TABLE ${quoteId(schema)}.${quoteId(table)} ADD COLUMN ${buildColumnDefinitionSql(
    pool,
    column,
  )}`;
  if (after === ":FIRST:") sql += " FIRST";
  else if (after) sql += ` AFTER ${quoteId(assertIdentifier(after, "Cột tham chiếu"))}`;
  return sql;
}

/** Dựng câu ALTER TABLE ... MODIFY/CHANGE COLUMN cho toàn bộ định nghĩa cột. */
export function buildModifyColumnSql(
  pool: Pool,
  schema: string,
  table: string,
  currentName: string,
  column: ColumnInput,
  after?: string | null,
): string {
  const oldName = assertIdentifier(currentName, "Tên cột hiện tại");
  let sql = `ALTER TABLE ${quoteId(schema)}.${quoteId(table)} ${
    oldName === column.name ? "MODIFY COLUMN" : `CHANGE COLUMN ${quoteId(oldName)}`
  } ${buildColumnDefinitionSql(pool, column)}`;
  if (after === ":FIRST:") sql += " FIRST";
  else if (after) sql += ` AFTER ${quoteId(assertIdentifier(after, "Cột tham chiếu"))}`;
  return sql;
}

/** Xóa cột khỏi bảng. */
export function buildDropColumnSql(
  schema: string,
  table: string,
  column: string,
): string {
  return `ALTER TABLE ${quoteId(schema)}.${quoteId(table)} DROP COLUMN ${quoteId(column)}`;
}

/** Xóa bảng. */
export function buildDropTableSql(schema: string, table: string): string {
  return `DROP TABLE ${quoteId(schema)}.${quoteId(table)}`;
}

/** Xóa (truncate) toàn bộ dữ liệu bảng. */
export function buildTruncateSql(schema: string, table: string): string {
  return `TRUNCATE TABLE ${quoteId(schema)}.${quoteId(table)}`;
}

/** Đổi tên bảng. */
export function buildRenameTableSql(
  schema: string,
  table: string,
  newName: string,
): string {
  return `RENAME TABLE ${quoteId(schema)}.${quoteId(table)} TO ${quoteId(schema)}.${quoteId(
    newName,
  )}`;
}

/** Dựng câu ALTER TABLE ... DROP INDEX. */
export function buildDropIndexSql(
  schema: string,
  table: string,
  indexName: string,
): string {
  if (indexName === "PRIMARY") {
    throw new ApiError(400, "Không thể xóa khóa chính bằng thao tác này.");
  }
  return `ALTER TABLE ${quoteId(schema)}.${quoteId(table)} DROP INDEX ${quoteId(indexName)}`;
}

/** Dựng câu ALTER TABLE ... ADD INDEX / UNIQUE. */
export function buildAddIndexSql(
  schema: string,
  table: string,
  indexName: string,
  columns: string[],
  unique: boolean,
): string {
  if (columns.length === 0) throw new ApiError(400, "Chỉ mục cần ít nhất một cột.");
  const keyword = unique ? "UNIQUE INDEX" : "INDEX";
  return `ALTER TABLE ${quoteId(schema)}.${quoteId(table)} ADD ${keyword} ${quoteId(
    indexName,
  )} (${columns.map((c) => quoteId(c)).join(", ")})`;
}

/** Đổi tên cột (MySQL 8.0 giữ nguyên kiểu dữ liệu và định nghĩa). */
export function buildRenameColumnSql(
  schema: string,
  table: string,
  oldName: string,
  newName: string,
): string {
  return `ALTER TABLE ${quoteId(schema)}.${quoteId(table)} RENAME COLUMN ${quoteId(
    oldName,
  )} TO ${quoteId(newName)}`;
}

export type QueryResult = {
  /** Câu lệnh đã thực thi. */
  statement: string;
  /** Loại kết quả: 'rows' cho SELECT/SHOW/DESCRIBE, 'affected' cho INSERT/UPDATE/DELETE/DDL. */
  kind: "rows" | "affected";
  columns?: string[];
  rows?: Record<string, unknown>[];
  affectedRows?: number;
  insertId?: number | null;
  warningStatus?: number;
  durationMs: number;
};

/** Chia script SQL thành từng câu lệnh, bỏ comment và chuỗi rỗng. */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let quote: string | null = null;

  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    const next = sql[i + 1];

    if (quote) {
      current += char;
      if (char === "\\") {
        current += next ?? "";
        i += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }

    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      current += char;
      continue;
    }

    if (char === "-" && next === "-" && (sql[i + 2] === " " || sql[i + 2] === "\n" || sql[i + 2] === "\r")) {
      while (i < sql.length && sql[i] !== "\n") i += 1;
      current += "\n";
      continue;
    }

    if (char === "#") {
      while (i < sql.length && sql[i] !== "\n") i += 1;
      current += "\n";
      continue;
    }

    if (char === "/" && next === "*") {
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i += 1;
      i += 1;
      current += " ";
      continue;
    }

    if (char === ";") {
      if (current.trim()) statements.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  if (current.trim()) statements.push(current.trim());
  return statements;
}

function rowsToObjects(rows: RowDataPacket[]): Record<string, unknown>[] {
  return rows.map((row) => {
    const record: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      const safe = serializeValue(value);
      record[key] = safe;
    }
    return record;
  });
}

/** Thực thi một script SQL tùy ý, trả kết quả cho từng câu lệnh. */
/**
 * Nguồn thực thi tối thiểu: cả Pool và PoolConnection của mysql2 đều thoả.
 * Cần kiểu này để tab SQL có thể USE một schema rồi chạy nhiều câu trên
 * cùng một connection (nếu dùng pool, mỗi câu có thể rơi vào connection khác).
 */
export type SqlRunner = {
  query: (sql: string) => Promise<unknown>;
};

export async function executeSql(runner: SqlRunner, sql: string): Promise<QueryResult[]> {
  const statements = splitSqlStatements(sql);
  if (statements.length === 0) {
    throw new ApiError(400, "Không có câu lệnh SQL nào để thực thi.");
  }
  if (statements.length > 50) {
    throw new ApiError(400, "Tối đa 50 câu lệnh mỗi lần thực thi.");
  }

  const results: QueryResult[] = [];
  for (const statement of statements) {
    const startedAt = Date.now();
    try {
      const raw = (await runner.query(statement)) as [unknown, unknown];
      const result = raw[0];
      const durationMs = Date.now() - startedAt;

      if (Array.isArray(result)) {
        const rows = result as RowDataPacket[];
        results.push({
          statement,
          kind: "rows",
          columns: rows.length > 0 ? Object.keys(rows[0]) : [],
          rows: rowsToObjects(rows),
          durationMs,
        });
      } else {
        const header = result as ResultSetHeader;
        results.push({
          statement,
          kind: "affected",
          affectedRows: header.affectedRows ?? 0,
          insertId: header.insertId ? Number(header.insertId) : null,
          warningStatus: header.warningStatus,
          durationMs,
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Lỗi SQL không xác định.";
      const code =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : null;
      const status =
        code === "ER_DBACCESS_DENIED_ERROR" ||
        code === "ER_TABLEACCESS_DENIED_ERROR"
          ? 403
          : 400;
      throw new ApiError(status, `Lỗi SQL: ${message}`);
    }
  }
  return results;
}

/** Trích xuất lỗi MySQL dạng gọn để hiển thị. */
export function formatSqlError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  const err = error as { code?: string; sqlMessage?: string; message?: string };
  if (err?.sqlMessage) return `${err.code ? `${err.code}: ` : ""}${err.sqlMessage}`;
  return err?.message ?? "Lỗi không xác định.";
}


/** Kết xuất SHOW CREATE TABLE thành câu lệnh SQL hoàn chỉnh. */
export async function showCreateTable(
  pool: Pool,
  schema: string,
  table: string,
): Promise<string> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SHOW CREATE TABLE ${quoteId(schema)}.${quoteId(table)}`,
  );
  const row = rows[0] as Record<string, unknown> | undefined;
  const ddl = row?.["Create Table"];
  if (typeof ddl !== "string") {
    throw new ApiError(404, "Không đọc được cấu trúc bảng.");
  }
  return `${ddl};`;
}

/** Kết xuất toàn bộ một bảng thành SQL hoặc CSV. */
export async function exportTable(
  pool: Pool,
  schema: string,
  table: string,
  format: "sql" | "csv",
): Promise<string> {
  const structure = await describeTable(pool, schema, table);
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM ${quoteId(schema)}.${quoteId(table)}`,
  );

  if (format === "csv") {
    const fields = structure.columns.map((column) => column.name);
    const csvValue = (value: unknown) => {
      const text = Buffer.isBuffer(value)
        ? `0x${value.toString("hex")}`
        : value && typeof value === "object"
          ? JSON.stringify(value)
          : value === null || value === undefined
            ? ""
            : String(value);
      return `"${text.replace(/"/g, '""')}"`;
    };
    return [
      fields.map(csvValue).join(","),
      ...rows.map((row) => fields.map((field) => csvValue(row[field])).join(",")),
    ].join("\r\n");
  }

  const statements = [await showCreateTable(pool, schema, table)];
  if (rows.length > 0) {
    const fields = structure.columns.map((column) => quoteId(column.name));
    const values = rows.map((row) => {
      const rowValues = structure.columns.map((column) => {
        const value = row[column.name];
        if (Buffer.isBuffer(value)) return `X'${value.toString("hex")}'`;
        if (value && typeof value === "object") return pool.escape(JSON.stringify(value));
        return pool.escape(value);
      });
      return `(${rowValues.join(", ")})`;
    });
    statements.push(
      `INSERT INTO ${quoteId(schema)}.${quoteId(table)} (${fields.join(", ")}) VALUES\n${values.join(",\n")};`,
    );
  }
  return statements.join("\n\n");
}

/** Đếm số dòng ước lượng của bảng (dùng để hiển thị nhanh). */
export async function getTableRowCount(
  pool: Pool,
  schema: string,
  table: string,
): Promise<number | null> {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM ${quoteId(schema)}.${quoteId(table)}`,
    );
    return Number(rows[0]?.total ?? 0);
  } catch {
    return null;
  }
}

