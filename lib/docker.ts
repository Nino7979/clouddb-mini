import Docker from "dockerode";

const docker = new Docker();

export default docker;

export function dockerErrorMessage(error: unknown): string {
  const code =
    error instanceof Error && "code" in error && typeof error.code === "string"
      ? error.code
      : null;

  if (code === "ENOENT" || code === "ECONNREFUSED") {
    return "Không kết nối được Docker Engine. Hãy cài đặt và khởi động Docker Desktop, rồi thử lại.";
  }

  return error instanceof Error ? error.message : "Lỗi Docker không xác định.";
}
