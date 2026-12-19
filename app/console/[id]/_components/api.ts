export class ApiError extends Error {
  status: number;
  confirmationRequired: boolean;

  constructor(status: number, message: string, confirmationRequired = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.confirmationRequired = confirmationRequired;
  }
}

/**
 * Gọi API nội bộ, tự động chuyển hướng về /login khi phiên đăng nhập hết hạn
 * và chuẩn hóa lỗi trả về thành ApiError để component bắt và hiển thị.
 */
export async function apiFetch<T>(input: string, init?: RequestInit): Promise<T> {
  const hasBody = init?.body !== undefined && init?.body !== null;
  const res = await fetch(input, {
    ...init,
    headers: {
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    window.location.replace("/login");
    throw new ApiError(401, "Phiên đăng nhập đã hết hạn.");
  }

  const text = await res.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    const message =
      (payload as { error?: string } | null)?.error ??
      `Yêu cầu thất bại (HTTP ${res.status}).`;
    throw new ApiError(
      res.status,
      message,
      (payload as { confirmationRequired?: boolean } | null)?.confirmationRequired === true,
    );
  }

  return payload as T;
}

/** Lấy thông điệp lỗi hiển thị được từ một lỗi bất kỳ. */
export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Đã xảy ra lỗi không xác định.";
}
