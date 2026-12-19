import { connection, NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  assertDatabaseAccess,
  assertIdentifier,
  getInstanceSchema,
  getInstanceForUser,
  getPool,
  toApiError,
} from "@/lib/db-connection";
import { buildCreateTableSql, listTables } from "@/lib/mysql-web";
import type { ColumnInput } from "@/lib/mysql-web";

type Params = { params: Promise<{ id: string }> };

/** Xác định schema đang thao tác: tham số ?db= hoặc database mặc định của instance. */
function schemaOf(
  instance: { name: string; schemaName: string | null; mysqlServerId: string | null },
  db: string | null,
): string {
  const schema = db ? assertIdentifier(db, "Tên database") : getInstanceSchema(instance);
  assertDatabaseAccess(instance, schema);
  return schema;
}

/** Liệt kê bảng của một database. */
export async function GET(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id } = await params;
    const instance = await getInstanceForUser(request, id);
    const schema = schemaOf(instance, request.nextUrl.searchParams.get("db"));
    const pool = getPool(instance);
    const tables = await listTables(pool, schema);
    return NextResponse.json({ database: schema, tables });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    console.error("Lỗi liệt kê bảng:", apiError.message);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

/** Tạo bảng mới từ form dựng bảng. */
export async function POST(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id } = await params;
    const instance = await getInstanceForUser(request, id);
    const body = (await request.json()) as {
      db?: string | null;
      table?: unknown;
      engine?: string | null;
      collation?: string | null;
      columns?: ColumnInput[];
    };

    const schema = schemaOf(instance, body.db ?? null);
    const table = assertIdentifier(body.table, "Tên bảng");
    if (!Array.isArray(body.columns) || body.columns.length === 0) {
      return NextResponse.json({ error: "Bảng cần ít nhất một cột." }, { status: 400 });
    }

    const pool = getPool(instance);
    const sql = buildCreateTableSql(
      pool,
      schema,
      table,
      body.columns,
      body.engine ?? "InnoDB",
      body.collation ?? null,
    );
    await pool.query(sql);
    return NextResponse.json(
      { message: `Đã tạo bảng "${table}".`, sql },
      { status: 201 },
    );
  } catch (error: unknown) {
    const apiError = toApiError(error);
    console.error("Lỗi tạo bảng:", apiError.message);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}
