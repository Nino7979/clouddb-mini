import { NextResponse } from "next/server";
import docker from "@/lib/docker";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { NextRequest } from "next/server";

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

    const container = docker.getContainer(instance.containerId);
    await container.stop().catch(() => {});
    await container.remove().catch(() => {});

    await prisma.databaseInstance.delete({ where: { id } });
    return NextResponse.json({ message: "Đã xóa thành công" });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Lỗi không xác định";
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
    const { action } = await req.json();
    if (action !== "start" && action !== "stop") return NextResponse.json({ error: "Thao tác không hợp lệ." }, { status: 400 });
    const instance = await prisma.databaseInstance.findFirst({
      where: { id, ...(user.role === "ADMIN" ? {} : { userId: user.id }) },
    });
    if (!instance)
      return NextResponse.json({ error: "Không tìm thấy" }, { status: 404 });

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
    const message =
      error instanceof Error ? error.message : "Lỗi không xác định";
    console.error("Lỗi bật/tắt DB:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
