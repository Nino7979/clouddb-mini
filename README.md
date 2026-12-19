# CloudDB Atlas (mini DBaaS)

Đồ án Điện toán đám mây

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
DB_CREDENTIALS_KEY=""
```

Tạo `SESSION_SECRET` ngẫu nhiên (chạy được trên mọi hệ điều hành):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

`SESSION_SECRET` bắt buộc phải có và dài ít nhất 32 ký tự, nếu thiếu thì đăng ký/đăng nhập sẽ báo lỗi 500. **Không commit file `.env`** (đã nằm trong `.gitignore`).
`DB_CREDENTIALS_KEY` là tùy chọn; nếu bỏ trống, ứng dụng dùng `SESSION_SECRET` để mã hóa thông tin đăng nhập MySQL bằng AES-256-GCM. Hãy giữ khóa này ổn định; đổi khóa sẽ khiến ứng dụng không giải mã được mật khẩu đã lưu.

### 3. Khởi tạo Prisma và cơ sở dữ liệu

```bash
npx prisma generate
npx prisma db push
```

- `generate` tạo Prisma Client. Nếu bỏ bước này, API sẽ lỗi `@prisma/client did not initialize yet`.
- `db push` tạo các bảng metadata trong `prisma/dev.db`. Nếu bỏ bước này, đăng ký/đăng nhập và cấp phát database sẽ lỗi vì thiếu bảng.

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

### MySQL dùng chung và phân quyền

- Các MySQL database mới dùng chung một Docker container `dbaas_mysql_shared`; mỗi database có schema và MySQL user riêng, chỉ được cấp quyền trên schema đó. Một User có thể tạo nhiều database từ cây `Databases` trong Database Manager.
- Mật khẩu database và mật khẩu quản trị nội bộ được mã hóa AES-256-GCM trong metadata SQLite.
- Dữ liệu MySQL được lưu trong Docker named volume `dbaas_mysql_shared_data` và tồn tại sau khi container restart.
- User chỉ xem, tạo, đổi tên và xóa database của mình. Admin có thể xem database toàn hệ thống và quản lý trạng thái shared MySQL Server tại `/admin`.
- Mỗi database có tài khoản riêng; API xác thực quyền sở hữu trước khi cho phép duyệt bảng, chạy SQL hoặc thay đổi dữ liệu. Tạo database mới không tạo container hoặc volume mới.
- Các database MySQL tạo bằng phiên bản cũ vẫn giữ container riêng để tránh di chuyển hoặc xóa dữ liệu tự động; mật khẩu cũ được mã hóa khi tài khoản truy cập lại.