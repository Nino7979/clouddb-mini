import { NextResponse } from "next/server";
import docker, { dockerErrorMessage } from "@/lib/docker";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { NextRequest } from "next/server";
import { disposePool } from "@/lib/db-connection";
import {
  dropSharedMySQLDatabase,
  SHARED_MYSQL_SERVER_ID,
  startSharedMySQLServer,
  stopSharedMySQLServer,
} from "@/lib/shared-mysql";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser(req);
  if (!user) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  try {
    const { id } = await params;
    const instance = await prisma.databaseInstance.findFirst({
      where: { id, ...(user.role === "ADMIN" ? {} : { userId: user.id }) },
    });
    if (!instance)
      return NextResponse.json({ error: "Không tìm thấy" }, { status: 404 });

    if (instance.mysqlServerId) {
      const server = await prisma.sharedMySQLServer.findUnique({
        where: { id: instance.mysqlServerId },
        select: { status: true },
      });
      if (server?.status === "STOPPED") {
        return NextResponse.json(
          { error: "MySQL Server đang dừng. Hãy nhờ Admin khởi động lại trước khi xóa database." },
          { status: 409 },
        );
      }
      await disposePool(instance.id);
      await dropSharedMySQLDatabase(instance);
    } else {
      const container = docker.getContainer(instance.containerId);
      await container.stop().catch(() => {});
      await container.remove({ v: true }).catch(() => {});
    }

    await prisma.databaseInstance.delete({ where: { id } });
    return NextResponse.json({ message: "Đã xóa thành công" });
  } catch (error: unknown) {
    const message = dockerErrorMessage(error);
    console.error("Lỗi xóa DB:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser(req);
  if (!user) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  try {
    const { id } = await params;
    const body = await req.json();
    const instance = await prisma.databaseInstance.findFirst({
      where: { id, ...(user.role === "ADMIN" ? {} : { userId: user.id }) },
    });
    if (!instance)
      return NextResponse.json({ error: "Không tìm thấy" }, { status: 404 });

    if (body.action === "rename") {
      if (instance.mysqlServerId !== SHARED_MYSQL_SERVER_ID) {
        return NextResponse.json({ error: "Chỉ hỗ trợ đổi tên database trên MySQL Server dùng chung." }, { status: 400 });
      }
      if (typeof body.name !== "string" || !/^[a-zA-Z0-9_]{1,48}$/.test(body.name)) {
        return NextResponse.json({ error: "Tên database chỉ được chứa chữ, số và dấu gạch dưới (tối đa 48 ký tự)." }, { status: 400 });
      }
      const duplicate = await prisma.databaseInstance.findFirst({
        where: {
          id: { not: id },
          userId: instance.userId,
          engine: "mysql",
          name: body.name,
        },
        select: { id: true },
      });
      if (duplicate) {
        return NextResponse.json({ error: "Bạn đã có database cùng tên." }, { status: 409 });
      }
      const updated = await prisma.databaseInstance.update({
        where: { id },
        data: { name: body.name },
        select: { id: true, name: true },
      });
      return NextResponse.json({ database: updated });
    }

    const { action } = body;
    if (action !== "start" && action !== "stop") return NextResponse.json({ error: "Thao tác không hợp lệ." }, { status: 400 });
    if (instance.mysqlServerId) {
      if (user.role !== "ADMIN") {
        return NextResponse.json(
          { error: "Chỉ Admin mới được bật hoặc tắt MySQL Server dùng chung." },
          { status: 403 },
        );
      }

      if (action === "stop") {
        const sharedInstances = await prisma.databaseInstance.findMany({
          where: { mysqlServerId: instance.mysqlServerId },
          select: { id: true },
        });
        await Promise.all(sharedInstances.map(({ id: sharedId }) => disposePool(sharedId)));
        await stopSharedMySQLServer();
      } else {
        await startSharedMySQLServer();
      }
      return NextResponse.json({ message: `Đã ${action} MySQL Server dùng chung.` });
    }

    const container = docker.getContainer(instance.containerId);
    if (action === "stop") {
      await container.stop();
    } else if (action === "start") {
      await container.start();
    }

    const updated = await prisma.databaseInstance.update({
      where: { id },
      data: { status: action === "start" ? "RUNNING" : "STOPPED" },
    });

    return NextResponse.json({ id: updated.id, name: updated.name, engine: updated.engine, port: updated.port, username: updated.username, status: updated.status });
  } catch (error: unknown) {
    const message = dockerErrorMessage(error);
    console.error("Lỗi bật/tắt DB:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
