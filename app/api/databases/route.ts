import { NextResponse } from "next/server";
import docker from "@/lib/docker";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { NextRequest } from "next/server";

async function getAvailablePort(): Promise<number> {
  const usedPorts = await prisma.databaseInstance.findMany({
    select: { port: true },
  });
const usedSet = new Set(usedPorts.map((p: { port: number }) => p.port));  let port = 10000;
  while (usedSet.has(port)) {
    port++;
  }
  return port;
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser(req);
  if (!user) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const instances = await prisma.databaseInstance.findMany({
    where: user.role === "ADMIN" ? {} : { userId: user.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, engine: true, port: true, username: true, status: true, createdAt: true },
  });
  return NextResponse.json(instances);
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser(req);
  if (!user) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  try {
    const { name, engine, password } = await req.json();

    if (!name || !engine || !password) {
      return NextResponse.json({ error: "Thiếu thông tin bắt buộc" }, { status: 400 });
    }
    if (!/^[a-zA-Z0-9_]{1,48}$/.test(name)) {
      return NextResponse.json({ error: "Tên database chỉ được chứa chữ, số và dấu gạch dưới (tối đa 48 ký tự)." }, { status: 400 });
    }
    if (engine !== "mysql" && engine !== "postgres") {
      return NextResponse.json({ error: "Database engine không hợp lệ." }, { status: 400 });
    }
    if (password.length < 8 || password.length > 128) {
      return NextResponse.json({ error: "Mật khẩu database phải từ 8 đến 128 ký tự." }, { status: 400 });
    }

    const hostPort = await getAvailablePort();
    const isMysql = engine === "mysql";
    const image = isMysql ? "mysql:8.0" : "postgres:16-alpine";
    const containerPort = isMysql ? "3306/tcp" : "5432/tcp";
    const username = isMysql ? "root" : "postgres";

    const envVars = isMysql
      ? [`MYSQL_ROOT_PASSWORD=${password}`, `MYSQL_DATABASE=${name}`]
      : [`POSTGRES_PASSWORD=${password}`, `POSTGRES_DB=${name}`];

    await new Promise<void>((resolve, reject) => {
      docker.pull(
        image,
        (err: Error | null, stream?: NodeJS.ReadableStream) => {
          if (err || !stream)
            return reject(err || new Error("Không tạo được stream tải image"));
          docker.modem.followProgress(stream, (progressErr: Error | null) => {
            if (progressErr) return reject(progressErr);
            resolve();
          });
        },
      );
    });

    const container = await docker.createContainer({
      Image: image,
      name: `dbaas_${engine}_${Date.now()}`,
      Env: envVars,
      ExposedPorts: { [containerPort]: {} },
      HostConfig: {
        PortBindings: {
          [containerPort]: [{ HostPort: hostPort.toString() }],
        },
        Memory: 512 * 1024 * 1024,
      },
    });

    await container.start();

    const newDb = await prisma.databaseInstance.create({
      data: {
        name,
        engine,
        containerId: container.id,
        port: hostPort,
        username,
        password,
        status: "RUNNING",
        userId: user.id,
      },
    });

    return NextResponse.json({ id: newDb.id, name: newDb.name, engine: newDb.engine, port: newDb.port, username: newDb.username, status: newDb.status }, { status: 201 });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Lỗi không xác định";
    console.error("Lỗi tạo DB:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
