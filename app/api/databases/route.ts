import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import docker, { dockerErrorMessage } from "@/lib/docker";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { encryptDatabaseCredential } from "@/lib/db-credentials";
import {
  ensureSharedMySQLServer,
  SHARED_MYSQL_SERVER_ID,
} from "@/lib/shared-mysql";
import { encryptLegacyDatabasePasswords } from "@/lib/db-connection";

async function getAvailablePort(): Promise<number> {
  const usedPorts = await prisma.databaseInstance.findMany({
    select: { port: true },
  });
  const usedSet = new Set(usedPorts.map((p: { port: number }) => p.port));
  const sharedServer = await prisma.sharedMySQLServer.findUnique({
    where: { id: SHARED_MYSQL_SERVER_ID },
    select: { port: true },
  });
  if (sharedServer && sharedServer.port > 0) usedSet.add(sharedServer.port);
  let port = 10000;
  while (usedSet.has(port)) {
    port++;
  }
  return port;
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser(req);
  if (!user)
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const sharedServer = await prisma.sharedMySQLServer.findUnique({
    where: { id: SHARED_MYSQL_SERVER_ID },
    select: { status: true },
  });
  if (sharedServer && sharedServer.status !== "STOPPED") {
    try {
      await ensureSharedMySQLServer();
    } catch (error) {
      const message = dockerErrorMessage(error);
      console.error("Lỗi khởi động MySQL shared server:", message);
      return NextResponse.json({ error: message }, { status: 503 });
    }
  }
  await encryptLegacyDatabasePasswords(user.id, user.role === "ADMIN");
  const instances = await prisma.databaseInstance.findMany({
    where: user.role === "ADMIN" ? {} : { userId: user.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      engine: true,
      port: true,
      username: true,
      schemaName: true,
      mysqlServerId: true,
      status: true,
      createdAt: true,
      user: { select: { name: true, email: true } },
    },
  });
  return NextResponse.json(
    instances.map((instance) => ({
      id: instance.id,
      name: instance.name,
      engine: instance.engine,
      port: instance.port,
      username: instance.username,
      databaseName: instance.schemaName || instance.name,
      shared: Boolean(instance.mysqlServerId),
      canManageServer: user.role === "ADMIN",
      owner: user.role === "ADMIN" ? instance.user : null,
      status: instance.status,
      createdAt: instance.createdAt,
    })),
  );
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser(req);
  if (!user)
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  try {
    const body = (await req.json()) as {
      name?: unknown;
      engine?: unknown;
      password?: unknown;
    };
    const { name, engine } = body;

    if (
      typeof name !== "string" ||
      typeof engine !== "string" ||
      !name ||
      !engine
    ) {
      return NextResponse.json(
        { error: "Thiếu thông tin bắt buộc" },
        { status: 400 },
      );
    }
    if (!/^[a-zA-Z0-9_]{1,48}$/.test(name)) {
      return NextResponse.json(
        {
          error:
            "Tên database chỉ được chứa chữ, số và dấu gạch dưới (tối đa 48 ký tự).",
        },
        { status: 400 },
      );
    }
    if (engine !== "mysql" && engine !== "postgres") {
      return NextResponse.json(
        { error: "Database engine không hợp lệ." },
        { status: 400 },
      );
    }
    if (body.password !== undefined && typeof body.password !== "string") {
      return NextResponse.json(
        { error: "Mật khẩu database không hợp lệ." },
        { status: 400 },
      );
    }
    if (engine === "postgres" && !body.password) {
      return NextResponse.json(
        { error: "Thiếu thông tin bắt buộc" },
        { status: 400 },
      );
    }
    const password =
      typeof body.password === "string" && body.password.length > 0
        ? body.password
        : randomBytes(32).toString("base64url");
    if (password.length < 8 || password.length > 128) {
      return NextResponse.json(
        { error: "Mật khẩu database phải từ 8 đến 128 ký tự." },
        { status: 400 },
      );
    }

    if (engine === "mysql") {
      const duplicate = await prisma.databaseInstance.findFirst({
        where: { userId: user.id, name, engine: "mysql" },
        select: { id: true },
      });
      if (duplicate) {
        return NextResponse.json(
          { error: "Bạn đã có database cùng tên." },
          { status: 409 },
        );
      }

      const hostPort = await getAvailablePort();
      const image = "mysql:8.0";
      const containerPort = "3306/tcp";
      const username = `u_${randomBytes(6).toString("hex")}`;
      const rootPassword = randomBytes(24).toString("base64url");
      const envVars = [
        `MYSQL_ROOT_PASSWORD=${rootPassword}`,
        `MYSQL_DATABASE=${name}`,
        `MYSQL_USER=${username}`,
        `MYSQL_PASSWORD=${password}`,
      ];

      await new Promise<void>((resolve, reject) => {
        docker.pull(
          image,
          (err: Error | null, stream?: NodeJS.ReadableStream) => {
            if (err || !stream)
              return reject(
                err || new Error("Không tạo được stream tải image"),
              );
            docker.modem.followProgress(stream, (progressErr: Error | null) => {
              if (progressErr) return reject(progressErr);
              resolve();
            });
          },
        );
      });

      const container = await docker.createContainer({
        Image: image,
        name: `dbaas_mysql_${Date.now()}`,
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
          engine: "mysql",
          containerId: container.id,
          port: hostPort,
          username,
          password: encryptDatabaseCredential(password),
          passwordEncrypted: true,
          status: "RUNNING",
          userId: user.id,
        },
      });

      return NextResponse.json(
        {
          id: newDb.id,
          name: newDb.name,
          engine: newDb.engine,
          port: newDb.port,
          username: newDb.username,
          databaseName: newDb.name,
          shared: false,
          status: newDb.status,
        },
        { status: 201 },
      );
    }

    const hostPort = await getAvailablePort();
    const image = "postgres:16-alpine";
    const containerPort = "5432/tcp";
    const username = "postgres";
    const envVars = [`POSTGRES_PASSWORD=${password}`, `POSTGRES_DB=${name}`];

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
        password: encryptDatabaseCredential(password),
        passwordEncrypted: true,
        status: "RUNNING",
        userId: user.id,
      },
    });

    return NextResponse.json(
      {
        id: newDb.id,
        name: newDb.name,
        engine: newDb.engine,
        port: newDb.port,
        username: newDb.username,
        status: newDb.status,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    const message = dockerErrorMessage(error);
    console.error("Lỗi tạo DB:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
