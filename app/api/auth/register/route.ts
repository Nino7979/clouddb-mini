import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSessionToken, hashPassword, sessionCookieOptions, sessionCookieName } from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
    }
    const payload = body as Record<string, unknown>;
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    const password = typeof payload.password === "string" ? payload.password : "";
    if (name.length < 2 || name.length > 80) return NextResponse.json({ error: "Họ tên phải từ 2 đến 80 ký tự." }, { status: 400 });
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 190) return NextResponse.json({ error: "Email không hợp lệ." }, { status: 400 });
    if (password.length < 8 || password.length > 128) return NextResponse.json({ error: "Mật khẩu phải từ 8 đến 128 ký tự." }, { status: 400 });
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return NextResponse.json({ error: "Email đã được sử dụng." }, { status: 409 });

    // Public registration always creates USER. Promote the first/admin account manually via Prisma.
    const user = await prisma.user.create({
      data: { name, email, passwordHash: await hashPassword(password), role: "USER" },
      select: { id: true, name: true, email: true, role: true },
    });
    const response = NextResponse.json({ user }, { status: 201 });
    response.cookies.set(sessionCookieName, createSessionToken(user), sessionCookieOptions());
    return response;
  } catch (error) {
    console.error("Register error:", error);
    return NextResponse.json({ error: "Không thể tạo tài khoản. Kiểm tra cấu hình máy chủ." }, { status: 500 });
  }
}
