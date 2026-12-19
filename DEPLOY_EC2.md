# Triển khai DBaaS Mini lên AWS EC2

Hướng dẫn này triển khai ứng dụng hiện tại trên một máy chủ Ubuntu EC2. Next.js
chạy dưới dạng dịch vụ systemd, Caddy cung cấp HTTPS, còn ứng dụng quản lý
container MySQL dùng chung thông qua Docker socket của máy chủ.

> **Chỉ dùng để kiểm thử:** tài khoản thuộc nhóm `docker` về cơ bản có quyền
> tương đương root trên máy EC2. Ứng dụng cho phép người dùng đã đăng nhập quản
> lý database và có chức năng đăng ký công khai. Hãy dùng EC2 riêng cho kiểm thử
> cùng dữ liệu không nhạy cảm; không xem cấu hình này là dịch vụ đa người dùng đã
> được gia cố bảo mật để chạy production.

## 1. Tạo máy chủ EC2

1. Trên AWS, khởi chạy máy Ubuntu Server 24.04 LTS.
2. Dùng key pair do bạn quản lý và cấu hình Security Group với các luật inbound:
   - SSH (TCP 22): **chỉ cho phép IP của bạn**.
   - HTTP (TCP 80): cho phép từ mọi nơi để xác thực chứng chỉ HTTPS.
   - HTTPS (TCP 443): cho phép bạn bè truy cập kiểm thử.
3. **Không** mở TCP 3000, TCP 3306 hoặc dải cổng host của MySQL ra Internet.
   Ứng dụng chỉ publish MySQL trên loopback.
4. Nếu cần địa chỉ IP ổn định, hãy cấp phát Elastic IP. Trỏ bản ghi DNS `A`, ví
   dụ `db-test.example.com`, về địa chỉ đó. Đợi DNS phân giải được rồi mới cấu
   hình HTTPS.

Cookie đăng nhập production được đánh dấu `Secure`; hãy dùng URL HTTPS thay vì
đăng nhập qua HTTP thường hoặc địa chỉ IP EC2.

## 2. Cài các thành phần hệ thống

Kết nối SSH bằng tài khoản Ubuntu:

```bash
ssh -i /path/to/key.pem ubuntu@EC2_PUBLIC_IP
```

Cài Node.js 22, Git và Docker:

```bash
sudo apt update
sudo apt install -y ca-certificates curl git
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs docker.io
sudo systemctl enable --now docker
node --version
docker --version
```

Node.js phải đáp ứng phiên bản tối thiểu của bản Next.js đang dùng. Node.js 22
đáp ứng yêu cầu hiện tại của dự án.

## 3. Tạo tài khoản chạy ứng dụng và tải mã nguồn

Ứng dụng cần truy cập `/var/run/docker.sock` để khởi chạy/quản lý container
MySQL dùng chung. Thêm tài khoản dịch vụ vào nhóm `docker` sẽ cấp quyền gần
tương đương root trên máy chủ; hãy giới hạn SSH và Security Group.

```bash
sudo useradd --system --create-home --home-dir /opt/dbaas-mini --shell /usr/sbin/nologin dbaas
sudo usermod -aG docker dbaas
sudo -u dbaas -H git clone https://github.com/pvd9725/dbaas-mini.git /opt/dbaas-mini
sudo mkdir -p /var/lib/dbaas-mini
sudo chown -R dbaas:dbaas /var/lib/dbaas-mini
```

Nếu GitHub yêu cầu thông tin xác thực, không chèn token vào URL clone hoặc commit
token vào mã nguồn. Hãy cấu hình SSH deploy key được phê duyệt hoặc phương thức
truy cập repository phù hợp trên EC2.

## 4. Cấu hình secret production và metadata lưu bền

Ứng dụng dùng SQLite để lưu tài khoản và metadata database. Đặt file này bên
ngoài repository để các lần triển khai không ghi đè. Dữ liệu MySQL được lưu
trong Docker named volume `dbaas_mysql_shared_data`.

Tạo file môi trường riêng tư cho ứng dụng:

```bash
sudo -u dbaas touch /opt/dbaas-mini/.env
sudo chmod 600 /opt/dbaas-mini/.env
sudo nano /opt/dbaas-mini/.env
```

Thêm các giá trị sau và thay hai secret mẫu bằng hai chuỗi hex ngẫu nhiên riêng
biệt, mỗi chuỗi dài 64 ký tự:

```env
DATABASE_URL="file:/var/lib/dbaas-mini/dev.db"
SESSION_SECRET="REPLACE_WITH_64_HEX_CHARACTERS"
DB_CREDENTIALS_KEY="REPLACE_WITH_A_DIFFERENT_64_HEX_CHARACTERS"
DBAAS_DB_HOST="127.0.0.1"
```

Tạo từng secret ngay trên EC2 bằng lệnh:

```bash
openssl rand -hex 32
```

Giữ bí mật và ổn định các giá trị này. Đổi `SESSION_SECRET` sẽ làm mất hiệu lực
các phiên đăng nhập; đổi `DB_CREDENTIALS_KEY` khiến ứng dụng không thể giải mã
các thông tin đăng nhập database đã lưu. Sao lưu file môi trường một cách an
toàn. Không đưa secret vào mã nguồn, tài liệu này hoặc nội dung chat.

## 5. Cài dependency và khởi tạo database của ứng dụng

Chạy các lệnh bằng tài khoản dịch vụ:

```bash
sudo -u dbaas -H sh -c 'cd /opt/dbaas-mini && npm ci'
sudo -u dbaas -H sh -c 'cd /opt/dbaas-mini && npx prisma generate'
sudo -u dbaas -H sh -c 'cd /opt/dbaas-mini && npx prisma db push'
sudo -u dbaas -H sh -c 'cd /opt/dbaas-mini && npm run build'
```

`prisma db push` khởi tạo SQLite metadata mới trên EC2. Nếu áp dụng thay đổi
schema cho hệ thống đã có dữ liệu, hãy xem xét và sao lưu database trước.

## 6. Chạy Next.js bằng systemd

Tạo file `/etc/systemd/system/dbaas-mini.service`:

```ini
[Unit]
Description=DBaaS Mini Next.js application
After=network.target docker.service
Requires=docker.service

[Service]
Type=simple
User=dbaas
Group=dbaas
SupplementaryGroups=docker
WorkingDirectory=/opt/dbaas-mini
Environment=NODE_ENV=production
Environment=PORT=3000
ExecStart=/usr/bin/npm run start -- --hostname 127.0.0.1
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Sau đó bật dịch vụ và kiểm tra:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now dbaas-mini
sudo systemctl status dbaas-mini --no-pager
curl -I http://127.0.0.1:3000
```

Nếu dịch vụ không chạy, kiểm tra log:

```bash
sudo journalctl -u dbaas-mini -n 100 --no-pager
```

## 7. Cài Caddy để bật HTTPS

Cài Caddy theo hướng dẫn Ubuntu chính thức tại
[caddyserver.com/docs/install](https://caddyserver.com/docs/install). Thay
`db-test.example.com` bên dưới bằng tên miền DNS đang trỏ đến EC2 này.

Đặt nội dung `/etc/caddy/Caddyfile` như sau:

```caddyfile
db-test.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Kiểm tra cấu hình rồi tải lại Caddy:

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Khi DNS đã trỏ đúng và các cổng 80/443 có thể truy cập, Caddy sẽ tự động lấy và
gia hạn chứng chỉ HTTPS. Gửi địa chỉ `https://db-test.example.com` cho người
kiểm thử.

## 8. Tạo tài khoản Admin đầu tiên (không bắt buộc)

Tài khoản đăng ký công khai được tạo với quyền User. Nếu muốn nâng quyền tài
khoản của mình, không đưa Prisma Studio ra Internet. Mở SSH tunnel từ máy của
bạn:

```bash
ssh -i /path/to/key.pem -L 5555:127.0.0.1:5555 ubuntu@EC2_PUBLIC_IP
```

Trong một phiên SSH thứ hai vào EC2, chạy:

```bash
sudo -u dbaas -H sh -c 'cd /opt/dbaas-mini && npx prisma studio --hostname 127.0.0.1 --port 5555'
```

Trên máy của bạn, mở `http://127.0.0.1:5555`, chỉ sửa trường `role` của tài
khoản chính mình từ `USER` thành `ADMIN`, rồi lưu. Dừng Prisma Studio bằng
`Ctrl+C` và đăng nhập lại. Không mở cổng 5555 trong Security Group.

## 9. Sao lưu và cập nhật

Trước khi cập nhật, dừng ứng dụng và sao chép SQLite metadata database. Nếu cần
giữ dữ liệu kiểm thử, phải sao lưu riêng Docker named volume MySQL:

```bash
sudo systemctl stop dbaas-mini
sudo cp /var/lib/dbaas-mini/dev.db "/var/lib/dbaas-mini/dev.db.backup.$(date +%F-%H%M%S)"
```

Cập nhật mã nguồn ứng dụng:

```bash
sudo -u dbaas -H sh -c 'cd /opt/dbaas-mini && git pull'
sudo -u dbaas -H sh -c 'cd /opt/dbaas-mini && npm ci'
sudo -u dbaas -H sh -c 'cd /opt/dbaas-mini && npx prisma generate'
sudo -u dbaas -H sh -c 'cd /opt/dbaas-mini && npm run build'
sudo systemctl start dbaas-mini
sudo systemctl status dbaas-mini --no-pager
```

Chỉ chạy `npx prisma db push` khi đã xem xét thay đổi schema và tạo bản sao lưu.
Không xóa Docker volume `dbaas_mysql_shared_data` khi cập nhật hoặc khắc phục sự
cố vì volume này chứa dữ liệu MySQL.

## Khắc phục sự cố

- **Không đăng nhập được:** xác nhận bạn đang dùng domain HTTPS và kiểm tra
  `sudo journalctl -u dbaas-mini -n 100 --no-pager`.
- **Bị từ chối quyền Docker:** xác nhận tài khoản `dbaas` thuộc nhóm `docker`,
  sau đó khởi động lại dịch vụ bằng `sudo systemctl restart dbaas-mini`.
- **MySQL không hoạt động:** kiểm tra `sudo systemctl status docker` và
  `docker ps -a`; không publish cổng MySQL ra Internet.
- **Không truy cập được website:** kiểm tra dịch vụ ứng dụng và Caddy, DNS cùng
  luật Security Group cho cổng 80/443.
