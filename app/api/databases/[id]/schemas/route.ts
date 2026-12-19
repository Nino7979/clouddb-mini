import { connection, NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  assertIdentifier,
  getInstanceSchema,
  getInstanceForUser,
  getPool,
  quoteId,
  SYSTEM_SCHEMAS,
  toApiError,
} from "@/lib/db-connection";
import { listSchemas } from "@/lib/mysql-web";

type Params = { params: Promise<{ id: string }> };

const COLLATION_RE = /^[A-Za-z0-9_]{1,64}$/;

/** Liệt kê các database (schema) người dùng hiện có trong instance. */
export async function GET(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id } = await params;
    const instance = await getInstanceForUser(request, id);
    const pool = getPool(instance);
    const schemas = await listSchemas(pool);
    return NextResponse.json({ schemas, current: getInstanceSchema(instance) });
  } catch (error) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

/** Tạo database mới bên trong instance. */
export async function POST(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id } = await params;
    const instance = await getInstanceForUser(request, id);
    if (instance.mysqlServerId) {
      return NextResponse.json(
        { error: "Database dùng chung chỉ cho phép quản lý database riêng được cấp." },
        { status: 403 },
      );
    }
    const pool = getPool(instance);

    const body = (await request.json().catch(() => ({}))) as {
      name?: unknown;
      collation?: unknown;
    };
    const name = assertIdentifier(body.name, "Tên database");
    const collation =
      typeof body.collation === "string" && COLLATION_RE.test(body.collation)
        ? body.collation
        : null;

    const sql = `CREATE DATABASE ${quoteId(name)} CHARACTER SET utf8mb4${
      collation ? ` COLLATE ${collation}` : ""
    }`;
    await pool.query(sql);

    return NextResponse.json({ message: `Đã tạo database "${name}".` }, { status: 201 });
  } catch (error) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

/** Xóa một database (không cho xóa schema hệ thống và database gốc của instance). */
export async function DELETE(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const { id } = await params;
    const instance = await getInstanceForUser(request, id);
    if (instance.mysqlServerId) {
      return NextResponse.json(
        { error: "Xóa database riêng tại Cloud Console để thu hồi đúng tài khoản." },
        { status: 403 },
      );
    }
    const pool = getPool(instance);

    const body = (await request.json().catch(() => ({}))) as { name?: unknown };
    const name = assertIdentifier(body.name, "Tên database");

    if (SYSTEM_SCHEMAS.has(name)) {
      return NextResponse.json(
        { error: `Không thể xóa database hệ thống "${name}".` },
        { status: 400 },
      );
    }
    if (name === getInstanceSchema(instance)) {
      return NextResponse.json(
        { error: "Đây là database gốc của instance, không xóa tại đây được." },
        { status: 400 },
      );
    }

    await pool.query(`DROP DATABASE ${quoteId(name)}`);
    return NextResponse.json({ message: `Đã xóa database "${name}".` });
  } catch (error) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}
