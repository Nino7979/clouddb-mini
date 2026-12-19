import { NextResponse } from "next/server";
import { sessionCookieName, sessionCookieOptions } from "@/lib/auth";

export async function POST() {
  const response = NextResponse.json({ message: "Đã đăng xuất." });
  response.cookies.set(sessionCookieName, "", sessionCookieOptions(0));
  return response;
}
