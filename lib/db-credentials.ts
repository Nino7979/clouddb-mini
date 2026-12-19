import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const PREFIX = "enc:v1:";

function getEncryptionKey() {
  const secret =
    process.env.DB_CREDENTIALS_KEY || process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "DB_CREDENTIALS_KEY hoặc SESSION_SECRET phải có ít nhất 32 ký tự.",
    );
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function encryptDatabaseCredential(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return [
    PREFIX.slice(0, -1),
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

export function decryptDatabaseCredential(value: string) {
  const [prefix, version, ivText, authTagText, ciphertextText, extra] =
    value.split(":");
  if (
    prefix !== "enc" ||
    version !== "v1" ||
    !ivText ||
    !authTagText ||
    !ciphertextText ||
    extra
  ) {
    throw new Error("Định dạng mật khẩu database đã mã hóa không hợp lệ.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(ivText, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(authTagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
