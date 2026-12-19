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
import {
  browseTable,
  buildDropTableSql,
  buildRenameTableSql,
  buildTruncateSql,
  describeTable,
} from "@/lib/mysql-web";

type Params = { params: Promise<{ id: string; table: string }> };

/** Đọc cấu trúc bảng kèm một trang dữ liệu (tab Browse + Structure). */
export async function GET(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id, table } = await params;
    const instance = await getInstanceForUser(request, id);
    const search = request.nextUrl.searchParams;
    const schema = search.get("db")
      ? assertIdentifier(search.get("db"), "Tên database")
      : getInstanceSchema(instance);
    assertDatabaseAccess(instance, schema);
    const tableName = assertIdentifier(table, "Tên bảng");

    const pool = getPool(instance);
    const structure = await describeTable(pool, schema, tableName);
    const page = await browseTable(pool, schema, tableName, structure, {
      page: Number(search.get("page")) || 1,
      limit: Number(search.get("limit")) || 25,
      order: search.get("order"),
      dir: search.get("dir"),
      search: search.get("q"),
    });

    return NextResponse.json({
      database: schema,
      table: tableName,
      columns: structure.columns,
      indexes: structure.indexes,
      primaryKey: structure.primaryKey,
      rows: page.rows,
      total: page.total,
      page: page.page,
      limit: page.limit,
      order: page.order,
      dir: page.dir,
    });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    console.error("Lỗi đọc bảng:", apiError.message);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

/** Xóa (DROP) bảng khỏi database. */
export async function DELETE(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id, table } = await params;
    const instance = await getInstanceForUser(request, id);
    const schema = request.nextUrl.searchParams.get("db")
      ? assertIdentifier(request.nextUrl.searchParams.get("db"), "Tên database")
      : getInstanceSchema(instance);
    assertDatabaseAccess(instance, schema);
    const tableName = assertIdentifier(table, "Tên bảng");

    const pool = getPool(instance);
    await pool.query(buildDropTableSql(schema, tableName));
    return NextResponse.json({ message: `Đã xóa bảng "${tableName}".` });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    console.error("Lỗi xóa bảng:", apiError.message);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

/** Đổi tên bảng hoặc xóa toàn bộ các dòng nhưng giữ nguyên cấu trúc. */
export async function PATCH(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id, table } = await params;
    const instance = await getInstanceForUser(request, id);
    const schema = request.nextUrl.searchParams.get("db")
      ? assertIdentifier(request.nextUrl.searchParams.get("db"), "Tên database")
      : getInstanceSchema(instance);
    assertDatabaseAccess(instance, schema);
    const tableName = assertIdentifier(table, "Tên bảng");
    const body = (await request.json()) as { action?: unknown; newName?: unknown };
    const pool = getPool(instance);

    if (body.action === "truncate") {
      await pool.query(buildTruncateSql(schema, tableName));
      return NextResponse.json({ message: `Đã xóa toàn bộ dữ liệu trong "${tableName}".` });
    }
    if (body.action === "rename") {
      const newName = assertIdentifier(body.newName, "Tên bảng mới");
      await pool.query(buildRenameTableSql(schema, tableName, newName));
      return NextResponse.json({ message: `Đã đổi tên bảng thành "${newName}".` });
    }
    return NextResponse.json({ error: "Thao tác bảng không hợp lệ." }, { status: 400 });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}
