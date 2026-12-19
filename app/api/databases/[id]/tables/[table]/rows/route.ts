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
import { deleteRow, deleteRows, describeTable, insertRow, updateRow } from "@/lib/mysql-web";

type Params = { params: Promise<{ id: string; table: string }> };

type RowPayload = {
  values?: Record<string, unknown>;
  keys?: Record<string, unknown>;
};

async function resolve(request: NextRequest, id: string, table: string) {
  const instance = await getInstanceForUser(request, id);
  const schema = request.nextUrl.searchParams.get("db")
    ? assertIdentifier(request.nextUrl.searchParams.get("db"), "Tên database")
    : getInstanceSchema(instance);
  assertDatabaseAccess(instance, schema);
  const tableName = assertIdentifier(table, "Tên bảng");
  const pool = getPool(instance);
  return { pool, schema, tableName };
}

/** Chèn một bản ghi mới. */
export async function POST(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id, table } = await params;
    const { pool, schema, tableName } = await resolve(request, id, table);
    const body = (await request.json().catch(() => ({}))) as RowPayload;
    const values = body.values ?? {};

    const entries = Object.entries(values);
    const columns = entries.map(([name]) => assertIdentifier(name, "Tên cột"));
    const result = await insertRow(
      pool,
      schema,
      tableName,
      columns,
      entries.map(([, value]) => value),
    );

    return NextResponse.json(
      {
        message: `Đã chèn ${result.affectedRows} bản ghi.`,
        insertId: result.insertId,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

/** Cập nhật một bản ghi, xác định bởi khóa chính gửi trong `keys`. */
export async function PATCH(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id, table } = await params;
    const { pool, schema, tableName } = await resolve(request, id, table);
    const body = (await request.json().catch(() => ({}))) as RowPayload;
    if (!body.keys || typeof body.keys !== "object") {
      return NextResponse.json(
        { error: "Thiếu thông tin định danh bản ghi." },
        { status: 400 },
      );
    }

    const structure = await describeTable(pool, schema, tableName);
    const affected = await updateRow(
      pool,
      schema,
      tableName,
      structure,
      body.values ?? {},
      body.keys,
    );

    if (affected === 0) {
      return NextResponse.json(
        { error: "Không tìm thấy bản ghi cần cập nhật (có thể dữ liệu đã thay đổi)." },
        { status: 404 },
      );
    }
    return NextResponse.json({ message: `Đã cập nhật ${affected} bản ghi.` });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

/** Xóa một bản ghi, xác định bởi khóa chính gửi trong `keys`. */
export async function DELETE(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id, table } = await params;
    const { pool, schema, tableName } = await resolve(request, id, table);
    const body = (await request.json().catch(() => ({}))) as RowPayload & {
      keysList?: Record<string, unknown>[];
    };
    const structure = await describeTable(pool, schema, tableName);
    if (Array.isArray(body.keysList)) {
      if (body.keysList.length === 0) {
        return NextResponse.json({ error: "Chưa chọn bản ghi cần xóa." }, { status: 400 });
      }
      const affected = await deleteRows(pool, schema, tableName, structure, body.keysList);
      return NextResponse.json({ message: `Đã xóa ${affected} bản ghi.`, affected });
    }
    if (!body.keys || typeof body.keys !== "object") {
      return NextResponse.json(
        { error: "Thiếu thông tin định danh bản ghi." },
        { status: 400 },
      );
    }

    const affected = await deleteRow(pool, schema, tableName, structure, body.keys);
    if (affected === 0) {
      return NextResponse.json(
        { error: "Không tìm thấy bản ghi cần xóa." },
        { status: 404 },
      );
    }
    return NextResponse.json({ message: `Đã xóa ${affected} bản ghi.` });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}
