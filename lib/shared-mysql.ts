import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import mysql, { type Pool } from "mysql2/promise";
import { decryptDatabaseCredential, encryptDatabaseCredential } from "@/lib/db-credentials";
import docker from "@/lib/docker";
import { getDbHost, quoteId } from "@/lib/db-connection";
import { prisma } from "@/lib/prisma";

const SERVER_ID = "shared-mysql";
const CONTAINER_NAME = "dbaas_mysql_shared";
const DATA_VOLUME = "dbaas_mysql_shared_data";
const MYSQL_IMAGE = "mysql:8.0";
const MYSQL_PORT = "3306/tcp";
const MYSQL_ROOT_USER = "root";
const MYSQL_READY_TIMEOUT_MS = 60_000;
const MYSQL_HOST_BIND_ADDRESS = "127.0.0.1";

let serverStartup: Promise<Awaited<ReturnType<typeof getServerRecord>>> | null =
  null;

function quoteAccount(username: string) {
  if (!/^u_[a-f0-9]{24}$/.test(username)) {
    throw new Error("Tên tài khoản MySQL được tạo không hợp lệ.");
  }
  return `'${username}'@'%'`;
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Lỗi không xác định.";
}

async function canBindPort(port: number) {
  return new Promise<boolean>((resolve, reject) => {
    const server = createServer();
    server.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE" || error.code === "EACCES") {
        resolve(false);
      } else {
        reject(error);
      }
    });
    server.listen(port, MYSQL_HOST_BIND_ADDRESS, () => {
      server.close((error) => {
        if (error) reject(error);
        else resolve(true);
      });
    });
  });
}

async function allocateHostPort() {
  const instances = await prisma.databaseInstance.findMany({
    select: { port: true },
  });
  const usedPorts = new Set(instances.map((instance) => instance.port));

  for (let port = 10_000; port <= 65_535; port += 1) {
    if (!usedPorts.has(port) && (await canBindPort(port))) return port;
  }
  throw new Error("Không còn cổng host khả dụng cho MySQL shared server.");
}

function isNotFound(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    error.statusCode === 404
  );
}

async function getServerRecord() {
  const existing = await prisma.sharedMySQLServer.findUnique({
    where: { id: SERVER_ID },
  });
  if (existing) return existing;

  const rootPassword = randomBytes(32).toString("base64url");
  const port = await allocateHostPort();
  try {
    return await prisma.sharedMySQLServer.create({
      data: {
        id: SERVER_ID,
        port,
        rootPasswordEncrypted: encryptDatabaseCredential(rootPassword),
        status: "STARTING",
      },
    });
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? error.code
        : null;
    if (code !== "P2002") throw error;

    const concurrentRecord = await prisma.sharedMySQLServer.findUnique({
      where: { id: SERVER_ID },
    });
    if (!concurrentRecord) throw error;
    return concurrentRecord;
  }
}

async function pullMySQLImage() {
  await new Promise<void>((resolve, reject) => {
    docker.pull(
      MYSQL_IMAGE,
      (error: Error | null, stream?: NodeJS.ReadableStream) => {
        if (error || !stream) {
          reject(error ?? new Error("Không tạo được stream tải MySQL image."));
          return;
        }
        docker.modem.followProgress(
          stream,
          (progressError: Error | null) => {
            if (progressError) reject(progressError);
            else resolve();
          },
        );
      },
    );
  });
}

function createRootPool(port: number, rootPassword: string): Pool {
  const host = getDbHost();
  return mysql.createPool({
    host,
    port,
    user: MYSQL_ROOT_USER,
    password: rootPassword,
    waitForConnections: true,
    connectionLimit: 2,
    connectTimeout: 10_000,
    allowPublicKeyRetrieval:
      host === "127.0.0.1" || host === "localhost" || host === "::1",
  });
}

async function waitForMySQL(port: number, rootPassword: string) {
  const deadline = Date.now() + MYSQL_READY_TIMEOUT_MS;
  let lastError: unknown = new Error("MySQL chưa sẵn sàng.");

  while (Date.now() < deadline) {
    let connection: Awaited<ReturnType<typeof mysql.createConnection>> | null =
      null;
    try {
      connection = await mysql.createConnection({
        host: getDbHost(),
        port,
        user: MYSQL_ROOT_USER,
        password: rootPassword,
        connectTimeout: 2_000,
        allowPublicKeyRetrieval:
          getDbHost() === "127.0.0.1" ||
          getDbHost() === "localhost" ||
          getDbHost() === "::1",
      });
      await connection.ping();
      await connection.end();
      return;
    } catch (error) {
      lastError = error;
      if (connection) {
        try {
          await connection.end();
        } catch (closeError) {
          console.error("Không đóng được connection kiểm tra MySQL:", closeError);
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }

  throw new Error(
    `MySQL không sẵn sàng sau ${MYSQL_READY_TIMEOUT_MS / 1_000} giây: ${messageOf(lastError)}`,
  );
}

async function startOrCreateServer() {
  let server = await getServerRecord();
  const rootPassword = decryptDatabaseCredential(server.rootPasswordEncrypted);
  let container = docker.getContainer(CONTAINER_NAME);
  let inspection: Awaited<ReturnType<typeof container.inspect>> | null = null;

  try {
    inspection = await container.inspect();
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  try {
    if (inspection) {
      const currentBinding = inspection.HostConfig.PortBindings?.[MYSQL_PORT]?.[0];
      const currentPort = Number(currentBinding?.HostPort);
      const fixedBinding =
        currentPort === server.port &&
        currentBinding?.HostIp === MYSQL_HOST_BIND_ADDRESS;
      if (!fixedBinding) {
        if (inspection.State.Running) await container.stop();
        await container.remove();
        inspection = null;
      }
    }

    if (!inspection) {
      if (server.port < 1 || !(await canBindPort(server.port))) {
        server = await prisma.sharedMySQLServer.update({
          where: { id: SERVER_ID },
          data: { port: await allocateHostPort() },
        });
      }
      await pullMySQLImage();
      container = await docker.createContainer({
        Image: MYSQL_IMAGE,
        name: CONTAINER_NAME,
        Env: [`MYSQL_ROOT_PASSWORD=${rootPassword}`],
        ExposedPorts: { [MYSQL_PORT]: {} },
        HostConfig: {
          Binds: [`${DATA_VOLUME}:/var/lib/mysql`],
          PortBindings: {
            [MYSQL_PORT]: [
              {
                HostIp: MYSQL_HOST_BIND_ADDRESS,
                HostPort: String(server.port),
              },
            ],
          },
          Memory: 512 * 1024 * 1024,
          RestartPolicy: { Name: "unless-stopped" },
        },
      });
      await container.start();
      inspection = await container.inspect();
    } else if (!inspection.State.Running) {
      await container.start();
      inspection = await container.inspect();
    }

    const publishedPort = Number(
      inspection.NetworkSettings?.Ports?.[MYSQL_PORT]?.[0]?.HostPort,
    );
    if (!Number.isInteger(publishedPort) || publishedPort < 1) {
      throw new Error("Docker không cấp được cổng cho MySQL shared server.");
    }

    await waitForMySQL(publishedPort, rootPassword);
    server = await prisma.sharedMySQLServer.update({
      where: { id: SERVER_ID },
      data: {
        containerId: inspection.Id,
        port: publishedPort,
        status: "RUNNING",
      },
    });
    await prisma.databaseInstance.updateMany({
      where: { mysqlServerId: SERVER_ID },
      data: {
        containerId: inspection.Id,
        port: publishedPort,
        status: "RUNNING",
      },
    });
    return server;
  } catch (error) {
    try {
      await prisma.sharedMySQLServer.update({
        where: { id: SERVER_ID },
        data: { status: "ERROR" },
      });
    } catch (statusError) {
      console.error("Không cập nhật được trạng thái MySQL shared server:", statusError);
    }
    throw error;
  }
}

export async function ensureSharedMySQLServer() {
  if (!serverStartup) serverStartup = startOrCreateServer();
  const startup = serverStartup;
  try {
    return await startup;
  } finally {
    if (serverStartup === startup) serverStartup = null;
  }
}

async function withRootPool<T>(
  server: Awaited<ReturnType<typeof getServerRecord>>,
  action: (pool: Pool) => Promise<T>,
) {
  const password = decryptDatabaseCredential(server.rootPasswordEncrypted);
  const pool = createRootPool(server.port, password);
  try {
    return await action(pool);
  } finally {
    await pool.end();
  }
}

export async function createSharedMySQLDatabase(
  userId: string,
  name: string,
  password: string,
) {
  const server = await ensureSharedMySQLServer();
  const schemaName = `db_${name}_${randomBytes(6).toString("hex")}`;
  const username = `u_${randomBytes(12).toString("hex")}`;
  let schemaCreated = false;
  let userCreated = false;

  try {
    return await withRootPool(server, async (pool) => {
      await pool.query(
        `CREATE DATABASE ${quoteId(schemaName)} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
      );
      schemaCreated = true;
      await pool.query(
        `CREATE USER ${quoteAccount(username)} IDENTIFIED BY ?`,
        [password],
      );
      userCreated = true;
      await pool.query(
        `GRANT ALL PRIVILEGES ON ${quoteId(schemaName)}.* TO ${quoteAccount(username)}`,
      );

      return await prisma.databaseInstance.create({
        data: {
          name,
          engine: "mysql",
          containerId: server.containerId ?? CONTAINER_NAME,
          port: server.port,
          username,
          password: encryptDatabaseCredential(password),
          passwordEncrypted: true,
          schemaName,
          mysqlServerId: server.id,
          status: "RUNNING",
          userId,
        },
      });
    });
  } catch (error) {
    try {
      await withRootPool(server, async (pool) => {
        if (userCreated) {
          await pool.query(`DROP USER IF EXISTS ${quoteAccount(username)}`);
        }
        if (schemaCreated) {
          await pool.query(`DROP DATABASE IF EXISTS ${quoteId(schemaName)}`);
        }
      });
    } catch (cleanupError) {
      console.error("Không dọn được database MySQL tạo dở:", cleanupError);
    }
    throw error;
  }
}

export async function dropSharedMySQLDatabase(instance: {
  mysqlServerId: string | null;
  schemaName: string | null;
  username: string;
}) {
  const schemaName = instance.schemaName;
  if (instance.mysqlServerId !== SERVER_ID || !schemaName) {
    throw new Error("Database không thuộc MySQL shared server.");
  }
  const server = await ensureSharedMySQLServer();
  await withRootPool(server, async (pool) => {
    await pool.query(`DROP DATABASE IF EXISTS ${quoteId(schemaName)}`);
    await pool.query(`DROP USER IF EXISTS ${quoteAccount(instance.username)}`);
  });
}

export async function stopSharedMySQLServer() {
  const server = await prisma.sharedMySQLServer.findUnique({
    where: { id: SERVER_ID },
  });
  if (!server?.containerId) {
    throw new Error("Không tìm thấy MySQL shared server.");
  }
  const container = docker.getContainer(server.containerId);
  const inspection = await container.inspect();
  if (inspection.State.Running) await container.stop();

  await prisma.sharedMySQLServer.update({
    where: { id: SERVER_ID },
    data: { status: "STOPPED" },
  });
  await prisma.databaseInstance.updateMany({
    where: { mysqlServerId: SERVER_ID },
    data: { status: "STOPPED" },
  });
}

export async function startSharedMySQLServer() {
  const server = await ensureSharedMySQLServer();
  await prisma.sharedMySQLServer.update({
    where: { id: SERVER_ID },
    data: { status: "RUNNING" },
  });
  await prisma.databaseInstance.updateMany({
    where: { mysqlServerId: SERVER_ID },
    data: { status: "RUNNING" },
  });
  return server;
}

export const SHARED_MYSQL_SERVER_ID = SERVER_ID;
