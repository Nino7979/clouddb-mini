import { connection, NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import {
  assertDatabaseAccess,
  assertIdentifier,
  getInstanceSchema,
  getInstanceForUser,
  getPool,
  quoteId,
  toApiError,
} from "@/lib/db-connection";
import {
  buildAddColumnSql,
  buildDropColumnSql,
  buildModifyColumnSql,
  buildRenameColumnSql,
  describeTable,
} from "@/lib/mysql-web";
import type { ColumnInput } from "@/lib/mysql-web";

type Params = { params: Promise<{ id: string; table: string }> };

/** Thêm một cột vào bảng hiện có (ALTER TABLE ... ADD COLUMN). */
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
      column?: ColumnInput;
      after?: string | null;
    };
    if (!body.column || typeof body.column !== "object") {
      return NextResponse.json({ error: "Thiếu thông tin cột cần thêm." }, { status: 400 });
    }

    const pool = getPool(instance);
    if (body.column.collation) {
      if (typeof body.column.collation !== "string") {
        return NextResponse.json({ error: "Invalid collation." }, { status: 400 });
      }
      const [collations] = await pool.query<RowDataPacket[]>(
        "SELECT COLLATION_NAME FROM information_schema.COLLATIONS WHERE COLLATION_NAME = ?",
        [body.column.collation],
      );
      if (collations.length === 0) {
        return NextResponse.json({ error: "Unsupported collation." }, { status: 400 });
      }
    }
    const sql = buildAddColumnSql(pool, schema, tableName, body.column, body.after ?? null);
    await pool.query(sql);

    return NextResponse.json(
      { message: `Đã thêm cột "${body.column.name}".`, sql },
      { status: 201 },
    );
  } catch (error: unknown) {
    const apiError = toApiError(error);
    console.error("Lỗi thêm cột:", apiError.message);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

/** Xóa một cột khỏi bảng. */
export async function DELETE(request: NextRequest, { params }: Params) {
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
    const column = assertIdentifier(search.get("name"), "Tên cột");

    const pool = getPool(instance);
    const structure = await describeTable(pool, schema, tableName);
    const relatedIndexes = structure.indexes.filter((index) => index.columns.includes(column));
    if (relatedIndexes.length > 0 && search.get("confirmIndexed") !== "1") {
      return NextResponse.json(
        {
          error: `Column "${column}" belongs to ${relatedIndexes.map((index) => index.primary ? "PRIMARY KEY" : index.unique ? `UNIQUE index "${index.name}"` : `index "${index.name}"`).join(", ")}. Confirm index removal before deleting the column.`,
          confirmationRequired: true,
        },
        { status: 409 },
      );
    }
    await pool.query(buildDropColumnSql(schema, tableName, column));

    return NextResponse.json({ message: `Đã xóa cột "${column}".` });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    console.error("Lỗi xóa cột:", apiError.message);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}

/** Đổi tên cột, giữ nguyên kiểu dữ liệu và các thuộc tính hiện có. */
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
    const body = (await request.json()) as {
      name?: unknown;
      newName?: unknown;
      column?: ColumnInput;
      after?: unknown;
      confirmDataLoss?: unknown;
    };
    const pool = getPool(instance);

    if (body.column && typeof body.column === "object") {
      const currentName = assertIdentifier(body.name, "Tên cột");
      const structure = await describeTable(pool, schema, tableName);
      const current = structure.columns.find((item) => item.name === currentName);
      if (!current) {
        return NextResponse.json({ error: `Column "${currentName}" was not found.` }, { status: 404 });
      }

      const after = body.after === ":FIRST:"
        ? ":FIRST:"
        : body.after
          ? assertIdentifier(body.after, "Cột tham chiếu")
          : null;
      if (after && after !== ":FIRST:") {
        if (after === currentName || !structure.columns.some((item) => item.name === after)) {
          return NextResponse.json({ error: "The selected position is invalid." }, { status: 400 });
        }
      }

      const alterSql = buildModifyColumnSql(
        pool,
        schema,
        tableName,
        currentName,
        body.column,
        after,
      );
      if (
        body.column.collation !== undefined &&
        body.column.collation !== null &&
        typeof body.column.collation !== "string"
      ) {
        return NextResponse.json({ error: "Invalid collation." }, { status: 400 });
      }
      if (body.column.collation) {
        const [collations] = await pool.query<RowDataPacket[]>(
          "SELECT COLLATION_NAME FROM information_schema.COLLATIONS WHERE COLLATION_NAME = ?",
          [body.column.collation],
        );
        if (collations.length === 0) {
          return NextResponse.json({ error: "Unsupported collation." }, { status: 400 });
        }
      }

      const oldLength = current.columnType.match(/\((\d+)(?:,(\d+))?\)/);
      const newLength = String(body.column.length ?? "").match(/^(\d+)(?:,(\d+))?$/);
      const narrowerLength = Boolean(
        oldLength &&
          newLength &&
          (Number(newLength[1]) < Number(oldLength[1]) ||
            Number(newLength[2] ?? 0) < Number(oldLength[2] ?? 0)),
      );
      const currentGeneratedType = /STORED GENERATED/i.test(current.extra)
        ? "stored"
        : /VIRTUAL GENERATED/i.test(current.extra)
          ? "virtual"
          : null;
      const riskyDefinitionChange =
        current.dataType.toLowerCase() !== String(body.column.type).toLowerCase() ||
        narrowerLength ||
        /\bunsigned\b/i.test(current.columnType) !== Boolean(body.column.unsigned || body.column.zerofill) ||
        /\bzerofill\b/i.test(current.columnType) !== Boolean(body.column.zerofill) ||
        currentGeneratedType !== (body.column.generatedType ?? null) ||
        (currentGeneratedType !== null &&
          current.generationExpression !== String(body.column.generationExpression ?? "").trim());

      let confirmationMessage = "";
      if (riskyDefinitionChange) {
        const [counts] = await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS total FROM ${quoteId(schema)}.${quoteId(tableName)}`,
        );
        if (Number(counts[0]?.total ?? 0) > 0) {
          confirmationMessage =
            "This column has existing data. Changing its type, length, attributes, or generated expression may convert or truncate values. Continue?";
        }
      }
      if (!confirmationMessage && current.nullable && body.column.nullable === false) {
        const [nullRows] = await pool.query<RowDataPacket[]>(
          `SELECT 1 FROM ${quoteId(schema)}.${quoteId(tableName)} WHERE ${quoteId(currentName)} IS NULL LIMIT 1`,
        );
        if (nullRows.length > 0) {
          confirmationMessage =
            "This column contains NULL values. Making it NOT NULL may fail or require changing existing values. Continue?";
        }
      }
      if (confirmationMessage && body.confirmDataLoss !== true) {
        return NextResponse.json(
          { error: confirmationMessage, confirmationRequired: true },
          { status: 409 },
        );
      }

      await pool.query(alterSql);
      return NextResponse.json({ message: `Column "${currentName}" was updated.` });
    }

    const name = assertIdentifier(body.name, "Tên cột");
    const newName = assertIdentifier(body.newName, "Tên cột mới");
    await pool.query(buildRenameColumnSql(schema, tableName, name, newName));
    return NextResponse.json({ message: `Đã đổi tên cột "${name}" thành "${newName}".` });
  } catch (error: unknown) {
    const apiError = toApiError(error);
    return NextResponse.json({ error: apiError.message }, { status: apiError.status });
  }
}
