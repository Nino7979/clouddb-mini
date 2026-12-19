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
import { buildAddIndexSql, buildDropIndexSql } from "@/lib/mysql-web";

type Params = { params: Promise<{ id: string; table: string }> };

/** Tạo hoặc xóa chỉ mục của bảng. */
export async function POST(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id, table } = await params;
    const instance = await getInstanceForUser(request, id);
    const schema = request.nextUrl.searchParams.get("db")
      ? assertIdentifier(request.nextUrl.searchParams.get("db"), "Tên database")
      : getInstanceSchema(instance);
    assertDatabaseAccess(instance, schema);
    const tableName = assertIdentifier(table, "Tên bảng");
    const body = (await request.json()) as {
      name?: unknown;
      columns?: unknown;
      unique?: unknown;
    };
    const name = assertIdentifier(body.name, "Tên chỉ mục");
    if (!Array.isArray(body.columns) || body.columns.length === 0) {
      return NextResponse.json({ error: "Chỉ mục cần ít nhất một cột." }, { status: 400 });
    }
    const columns = body.columns.map((column) => assertIdentifier(column, "Tên cột"));
    const sql = buildAddIndexSql(schema, tableName, name, columns, body.unique === true);
    await getPool(instance).query(sql);
    return NextResponse.json({ message: `Đã tạo chỉ mục "${name}".`, sql }, { status: 201 });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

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
    const name = assertIdentifier(request.nextUrl.searchParams.get("name"), "Tên chỉ mục");
    await getPool(instance).query(buildDropIndexSql(schema, tableName, name));
    return NextResponse.json({ message: `Đã xóa chỉ mục "${name}".` });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}
