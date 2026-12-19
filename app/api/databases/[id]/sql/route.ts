import { connection, NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  assertDatabaseAccess,
  assertIdentifier,
  getInstanceSchema,
  getInstanceForUser,
  getPool,
  quoteId,
  toApiError,
} from "@/lib/db-connection";
import { executeSql } from "@/lib/mysql-web";

type Params = { params: Promise<{ id: string }> };

/** Chạy script SQL tùy ý trên một connection duy nhất (tab SQL của phpMyAdmin). */
export async function POST(request: NextRequest, { params }: Params) {
  await connection();
  try {
    const originHeader = request.headers.get("origin");
    const host =
      request.headers.get("x-forwarded-host")?.split(",")[0].trim() ||
      request.headers.get("host");
    const protocol =
      request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ||
      request.nextUrl.protocol.slice(0, -1);
    let requestOrigin = "";
    let suppliedOrigin = "";
    try {
      if (host) requestOrigin = new URL(`${protocol}://${host}`).origin;
      if (originHeader) suppliedOrigin = new URL(originHeader).origin;
    } catch {
      requestOrigin = "";
    }

    if (!requestOrigin || suppliedOrigin !== requestOrigin || originHeader !== suppliedOrigin) {
      return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
    }

    const contentType = request.headers.get("content-type") ?? "";
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
      return NextResponse.json({ error: "Content-Type must be application/json." }, { status: 415 });
    }

    const { id } = await params;
    const instance = await getInstanceForUser(request, id);
    const body = (await request.json()) as { sql?: unknown; db?: unknown };

    if (typeof body.sql !== "string" || body.sql.trim() === "") {
      return NextResponse.json(
        { error: "Vui lòng nhập câu lệnh SQL." },
        { status: 400 },
      );
    }

    const schema =
      typeof body.db === "string" && body.db !== ""
        ? assertIdentifier(body.db, "Tên database")
        : getInstanceSchema(instance);
    assertDatabaseAccess(instance, schema);

    const pool = getPool(instance);
    const conn = await pool.getConnection();
    try {
      if (schema !== getInstanceSchema(instance)) {
        await conn.query(`USE ${quoteId(schema)}`);
      }
      const results = await executeSql(conn, body.sql);
      return NextResponse.json({ database: schema, results });
    } finally {
      conn.release();
    }
  } catch (error) {
    const apiError = toApiError(error);
    console.error("Lỗi chạy SQL:", apiError.message);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}
