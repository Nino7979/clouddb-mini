import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  const current = await getCurrentUser(request);
  if (!current) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (current.role !== "ADMIN") return NextResponse.json({ error: "Bạn không có quyền truy cập." }, { status: 403 });
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, email: true, role: true, status: true, createdAt: true, _count: { select: { databases: true } } },
  });
  return NextResponse.json({ users });
}

export async function PATCH(request: NextRequest) {
  const current = await getCurrentUser(request);
  if (!current) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  if (current.role !== "ADMIN") return NextResponse.json({ error: "Bạn không có quyền thực hiện thao tác này." }, { status: 403 });
  const { userId, status, role } = await request.json();
  const changingStatus = status !== undefined;
  const changingRole = role !== undefined;
  if (typeof userId !== "string" || changingStatus === changingRole ||
      (changingStatus && !["ACTIVE", "SUSPENDED"].includes(status)) ||
      (changingRole && !["USER", "ADMIN"].includes(role))) {
    return NextResponse.json({ error: "Dữ liệu cập nhật không hợp lệ." }, { status: 400 });
  }
  if (userId === current.id && (status === "SUSPENDED" || role === "USER")) {
    return NextResponse.json({ error: "Không thể tự khóa hoặc tự hạ quyền tài khoản đang đăng nhập." }, { status: 400 });
  }
  const updated = await prisma.user.update({
    where: { id: userId },
    data: status ? { status } : { role },
    select: { id: true, name: true, email: true, role: true, status: true },
  });
  return NextResponse.json({ user: updated });
}
