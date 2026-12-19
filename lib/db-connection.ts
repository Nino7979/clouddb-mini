import mysql from "mysql2/promise";
import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  decryptDatabaseCredential,
  encryptDatabaseCredential,
} from "@/lib/db-credentials";
import { prisma } from "@/lib/prisma";

/**
 * Lỗi nghiệp vụ có kèm HTTP status để route handler trả về đúng mã.
 */
export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Các schema hệ thống không cho phép xóa bằng tay. */
export const SYSTEM_SCHEMAS = new Set([
  "mysql",
  "information_schema",
  "performance_schema",
  "sys",
  "pg_catalog",
  "postgres",
  "template0",
  "template1",
]);

/** Cache connection pool theo instanceId để không tạo pool mới mỗi request. */
const pools = new Map<string, mysql.Pool>();

export type DbInstance = {
  id: string;
  name: string;
  engine: string;
  port: number;
  username: string;
  password: string;
  passwordEncrypted: boolean;
  schemaName: string | null;
  mysqlServerId: string | null;
  status: string;
};

export function getInstanceSchema(instance: Pick<DbInstance, "name" | "schemaName">) {
  return instance.schemaName || instance.name;
}

export function assertDatabaseAccess(
  instance: Pick<DbInstance, "name" | "schemaName" | "mysqlServerId">,
  schema: string,
) {
  if (instance.mysqlServerId && schema !== getInstanceSchema(instance)) {
    throw new ApiError(403, "Bạn không có quyền truy cập database này.");
  }
}

/**
 * Host mà container database được publish ra. Khi Next.js chạy ngoài Docker
 * Desktop (Windows/macOS) thì mặc định localhost là đúng; khi chạy trong
 * container thì cần trỏ tới gateway của Docker.
 */
export function getDbHost(): string {
  return process.env.DBAAS_DB_HOST?.trim() || "127.0.0.1";
}

/**
 * Lấy instance và kiểm tra quyền truy cập: ADMIN xem được tất cả,
 * USER chỉ xem được database của chính mình.
 */
export async function getInstanceForUser(
  request: NextRequest,
  id: string,
): Promise<DbInstance> {
  const user = await getCurrentUser(request);
  if (!user) throw new ApiError(401, "Chưa đăng nhập.");

  const instance = await prisma.databaseInstance.findFirst({
    where: { id, ...(user.role === "ADMIN" ? {} : { userId: user.id }) },
    select: {
      id: true,
      name: true,
      engine: true,
      port: true,
      username: true,
      password: true,
      passwordEncrypted: true,
      schemaName: true,
      mysqlServerId: true,
      status: true,
    },
  });

  if (!instance) throw new ApiError(404, "Không tìm thấy database.");
  if (instance.passwordEncrypted) {
    return {
      ...instance,
      password: decryptDatabaseCredential(instance.password),
    };
  }

  const password = instance.password;
  await prisma.databaseInstance.update({
    where: { id: instance.id },
    data: {
      password: encryptDatabaseCredential(password),
      passwordEncrypted: true,
    },
  });
  return { ...instance, password, passwordEncrypted: true };
}

export async function encryptLegacyDatabasePasswords(
  userId: string,
  isAdmin: boolean,
) {
  const legacyInstances = await prisma.databaseInstance.findMany({
    where: {
      passwordEncrypted: false,
      ...(isAdmin ? {} : { userId }),
    },
    select: { id: true, password: true },
  });

  for (const instance of legacyInstances) {
    await prisma.databaseInstance.updateMany({
      where: { id: instance.id, passwordEncrypted: false },
      data: {
        password: encryptDatabaseCredential(instance.password),
        passwordEncrypted: true,
      },
    });
  }
}

/**
 * Trả về pool MySQL cho instance, tạo mới nếu chưa có.
 */
export function getPool(instance: DbInstance): mysql.Pool {
  if (instance.engine !== "mysql") {
    throw new ApiError(
      400,
      "Trình quản lý bảng hiện chỉ hỗ trợ MySQL. Instance PostgreSQL vẫn dùng được qua chuỗi kết nối.",
    );
  }
  if (instance.status !== "RUNNING") {
    throw new ApiError(
      409,
      "Database đang không chạy. Hãy bấm Start ở trang Console rồi thử lại.",
    );
  }

  const cached = pools.get(instance.id);
  if (cached) return cached;

  const host = getDbHost();
  const pool = mysql.createPool({
    host,
    port: instance.port,
    user: instance.username,
    password: instance.password,
    database: getInstanceSchema(instance),
    waitForConnections: true,
    connectionLimit: 5,
    maxIdle: 5,
    idleTimeout: 60_000,
    queueLimit: 0,
    connectTimeout: 10_000,
    charset: "utf8mb4",
    allowPublicKeyRetrieval:
      host === "127.0.0.1" || host === "localhost" || host === "::1",
    // Cần cho tab SQL: cho phép chạy nhiều câu lệnh trong một lần gửi.
    multipleStatements: true,
    dateStrings: true,
  });

  pools.set(instance.id, pool);
  return pool;
}

/** Giải phóng pool khi instance bị xóa. */
export async function disposePool(instanceId: string) {
  const pool = pools.get(instanceId);
  if (!pool) return;
  pools.delete(instanceId);
  await pool.end().catch(() => {});
}

/** Kiểm tra tên định danh SQL (bảng, cột, database). */
const IDENTIFIER_RE = /^[A-Za-z0-9_$\u0080-\uFFFF]{1,64}$/;

export function isValidIdentifier(value: unknown): value is string {
  return typeof value === "string" && IDENTIFIER_RE.test(value);
}

export function assertIdentifier(value: unknown, label = "Tên"): string {
  if (!isValidIdentifier(value)) {
    throw new ApiError(
      400,
      `${label} không hợp lệ. Chỉ dùng chữ, số, dấu gạch dưới (tối đa 64 ký tự).`,
    );
  }
  return value;
}

/** Bọc tên định danh trong backtick an toàn. */
export function quoteId(value: string): string {
  assertIdentifier(value);
  return `\`${value.replace(/`/g, "``")}\``;
}

/** Chuyển lỗi bất kỳ thành ApiError để route handler xử lý thống nhất. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;

  const code = (error as { code?: string } | null)?.code;
  if (code === "ER_ACCESS_DENIED_ERROR") {
    return new ApiError(503, "Không thể xác thực với MySQL Server.");
  }
  if (
    code === "ER_DBACCESS_DENIED_ERROR" ||
    code === "ER_TABLEACCESS_DENIED_ERROR"
  ) {
    return new ApiError(403, "Tài khoản không có quyền truy cập database hoặc bảng này.");
  }
  if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ENOTFOUND") {
    return new ApiError(
      503,
      `Không kết nối được tới ${getDbHost()}:${
        (error as { port?: number }).port ?? "?"
      }. Kiểm tra container đang chạy và cổng đã publish.`,
    );
  }

  const message =
    error instanceof Error ? error.message : "Lỗi không xác định khi truy vấn.";
  return new ApiError(400, message);
}
