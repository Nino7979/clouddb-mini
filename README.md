# CloudDB Atlas (mini DBaaS)

Đồ án Điện toán đám mây: nền tảng **Database-as-a-Service** thu nhỏ. Người dùng đăng ký, đăng nhập rồi tự tạo, bật/tắt, xóa database **MySQL 8.0** hoặc **PostgreSQL 16** chạy trong container Docker riêng, mỗi container giới hạn 512MB RAM.

## Tính năng

- Đăng ký, đăng nhập, đăng xuất (phiên lưu bằng cookie đã ký HMAC, mật khẩu băm bằng scrypt)
- Phân quyền `USER` / `ADMIN`
- Cloud Console: tạo, start, stop, xóa database instance
- Cấp phát cổng động, bắt đầu từ cổng `10000` và tự tăng khi cổng đã được dùng
- Trang Admin: xem danh sách người dùng, khóa/mở khóa tài khoản, đổi quyền

## Công nghệ

Next.js 16 (App Router), React 19, Tailwind CSS 4, Prisma 6 + SQLite, dockerode.

## Yêu cầu

| Thành phần | Dùng để | Bắt buộc |
|---|---|---|
| Node.js 20 trở lên và npm | Chạy ứng dụng | Có |
| Docker (Linux, socket `/var/run/docker.sock`) | Tạo database instance | Chỉ khi dùng chức năng tạo database |

> **Lưu ý cho Windows:** `lib/docker.ts` đang dùng socket `/var/run/docker.sock`, nên chức năng tạo database chỉ chạy được trên Linux (ví dụ AWS EC2) hoặc trong WSL2 có bật Docker. Trên Windows thuần, đăng ký, đăng nhập và trang Admin vẫn hoạt động bình thường, riêng bước tạo database sẽ báo lỗi kết nối Docker.

### 1. Clone và cài thư viện

```bash
git clone https://github.com/pvd9725/dbaas-mini.git
cd dbaas-mini
npm install
```

### 2. Tạo file `.env`

```bash
# Linux / macOS / Git Bash
cp .env.example .env

# Windows PowerShell / CMD
copy .env.example .env
```

Mở `.env` và điền:

```env
DATABASE_URL="file:./dev.db"
SESSION_SECRET="chuoi-ngau-nhien-it-nhat-32-ky-tu"
```

Tạo `SESSION_SECRET` ngẫu nhiên (chạy được trên mọi hệ điều hành):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

`SESSION_SECRET` bắt buộc phải có và dài ít nhất 32 ký tự, nếu thiếu thì đăng ký/đăng nhập sẽ báo lỗi 500. **Không commit file `.env`** (đã nằm trong `.gitignore`).

### 3. Khởi tạo Prisma và cơ sở dữ liệu

```bash
npx prisma generate
npx prisma db push
```

- `generate` tạo Prisma Client. Nếu bỏ bước này, API sẽ lỗi `@prisma/client did not initialize yet`.
- `db push` tạo các bảng `User` và `DatabaseInstance` trong `prisma/dev.db`. Nếu bỏ bước này, đăng ký/đăng nhập sẽ lỗi vì thiếu bảng.

### 4. Chạy

```bash
npm run dev
```

Mở http://localhost:3000.

### 5. Tạo tài khoản Admin

Đăng ký công khai luôn tạo tài khoản `USER`. Cách nâng quyền cho tài khoản đầu tiên:

1. Đăng ký một tài khoản trên web.
2. Mở Prisma Studio:
   ```bash
   npx prisma studio
   ```
3. Vào bảng `User`, đổi cột `role` của tài khoản đó từ `USER` thành `ADMIN`, bấm Save.
4. Đăng xuất rồi đăng nhập lại, bạn sẽ được chuyển vào `/admin`.