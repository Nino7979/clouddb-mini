/** Kiểu dữ liệu dùng chung giữa các tab của trình quản lý database. */

export type DbInstance = {
  id: string;
  name: string;
  engine: string;
  port: number;
  username: string;
  databaseName?: string;
  shared?: boolean;
  canManageServer?: boolean;
  owner?: { name: string; email: string } | null;
  status: string;
  createdAt?: string;
};

export type TableSummary = {
  name: string;
  engine: string;
  collation: string;
  comment: string;
  rowCount: number | null;
};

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

export type TableStructure = {
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  primaryKey: string[];
};

export type TableData = TableStructure & {
  database: string;
  table: string;
  rows: Record<string, unknown>[];
  total: number;
  page: number;
  limit: number;
  order: string | null;
  dir: "asc" | "desc";
};

export type QueryResult = {
  statement: string;
  kind: "rows" | "affected";
  columns?: string[];
  rows?: Record<string, unknown>[];
  affectedRows?: number;
  insertId?: number | null;
  durationMs: number;
};

export type ColumnInput = {
  name: string;
  type: string;
  length: string;
  unsigned: boolean;
  zerofill: boolean;
  binary: boolean;
  nullable: boolean;
  defaultValue: string;
  collation: string;
  autoIncrement: boolean;
  primaryKey: boolean;
  comment: string;
  generatedType: "virtual" | "stored" | null;
  generationExpression: string;
};

export type TabKey = "browse" | "structure" | "sql" | "transfer";

export const SUPPORTED_COLUMN_TYPES = [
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

/** Cột có kiểu số nguyên — dùng để bật/tắt AUTO_INCREMENT trong form. */
export function isIntegerType(type: string): boolean {
  return /^(tinyint|smallint|mediumint|int|integer|bigint)$/i.test(type);
}

/** Cột kiểu văn bản dài — hiển thị bằng textarea khi nhập liệu. */
export function isLongTextType(type: string): boolean {
  return /(text|json|blob)$/i.test(type);
}
