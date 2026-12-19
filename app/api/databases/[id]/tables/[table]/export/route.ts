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
import { exportTable } from "@/lib/mysql-web";

type Params = { params: Promise<{ id: string; table: string }> };

/** Tải toàn bộ dữ liệu bảng dưới dạng SQL hoặc CSV. */
export async function GET(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id, table } = await params;
    const instance = await getInstanceForUser(request, id);
    const schema = request.nextUrl.searchParams.get("db")
      ? assertIdentifier(request.nextUrl.searchParams.get("db"), "Tên database")
      : getInstanceSchema(instance);
    assertDatabaseAccess(instance, schema);
    const tableName = assertIdentifier(table, "Tên bảng");
    const format = request.nextUrl.searchParams.get("format") === "csv" ? "csv" : "sql";
    const content = await exportTable(getPool(instance), schema, tableName, format);
    const extension = format;
    return new Response(content, {
      headers: {
        "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(tableName)}.${extension}"`,
      },
    });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}
