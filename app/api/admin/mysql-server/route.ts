import { NextRequest, NextResponse } from "next/server";
import { disposePool } from "@/lib/db-connection";
import docker, { dockerErrorMessage } from "@/lib/docker";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  SHARED_MYSQL_SERVER_ID,
  startSharedMySQLServer,
  stopSharedMySQLServer,
} from "@/lib/shared-mysql";

function isNotFound(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    error.statusCode === 404
  );
}

async function getServerStatus() {
  const [server, databaseCount] = await Promise.all([
    prisma.sharedMySQLServer.findUnique({
      where: { id: SHARED_MYSQL_SERVER_ID },
      select: { containerId: true, port: true, createdAt: true, status: true },
    }),
    prisma.databaseInstance.count({
      where: { mysqlServerId: SHARED_MYSQL_SERVER_ID },
    }),
  ]);

  if (!server) {
    return { status: "NOT_CREATED", port: null, createdAt: null, databaseCount };
  }

  let status = server.status;
  if (server.containerId) {
    try {
      const container = await docker.getContainer(server.containerId).inspect();
      status = container.State.Running ? "RUNNING" : "STOPPED";
    } catch (error) {
      if (isNotFound(error)) status = "STOPPED";
      else throw error;
    }
  }

  return { status, port: server.port, createdAt: server.createdAt, databaseCount };
}

async function requireAdmin(request: NextRequest) {
  const user = await getCurrentUser(request);
  if (!user) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ error: "Bạn không có quyền thực hiện thao tác này." }, { status: 403 });
  }
  return null;
}

export async function GET(request: NextRequest) {
  const denied = await requireAdmin(request);
  if (denied) return denied;

  try {
    return NextResponse.json(await getServerStatus());
  } catch (error) {
    const message = dockerErrorMessage(error);
    console.error("Lỗi đọc trạng thái MySQL shared server:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const denied = await requireAdmin(request);
  if (denied) return denied;

  try {
    const body = await request.json();
    if (body.action !== "start" && body.action !== "stop") {
      return NextResponse.json({ error: "Thao tác không hợp lệ." }, { status: 400 });
    }

    if (body.action === "stop") {
      const databases = await prisma.databaseInstance.findMany({
        where: { mysqlServerId: SHARED_MYSQL_SERVER_ID },
        select: { id: true },
      });
      await Promise.all(databases.map(({ id }) => disposePool(id)));
      await stopSharedMySQLServer();
    } else {
      await startSharedMySQLServer();
    }

    return NextResponse.json({
      message: `Đã ${body.action === "start" ? "khởi động" : "dừng"} MySQL Server dùng chung.`,
      server: await getServerStatus(),
    });
  } catch (error) {
    const message = dockerErrorMessage(error);
    console.error("Lỗi quản lý MySQL shared server:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
