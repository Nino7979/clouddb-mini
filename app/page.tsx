import Link from "next/link";
import { AdminNavLink } from "./AdminNavLink";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#f5f5f5] text-neutral-900 font-sans antialiased selection:bg-[#141414] selection:text-white">
      {/* Header Navigation */}
      <header className="border-b border-neutral-200 bg-white/90 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-8">
            <Link
              href="/"
              className="flex items-center space-x-2 font-bold text-lg tracking-tight text-black"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-[#141414] inline-block"></span>
              <span>
                CloudDB{" "}
                <span className="font-normal text-neutral-500">Demo</span>
              </span>
            </Link>
            <nav className="hidden md:flex space-x-6 text-sm font-medium text-neutral-500">
              <a href="#features" className="hover:text-black transition">
                Tính năng
              </a>
              <a href="#engines" className="hover:text-black transition">
                Hệ quản trị
              </a>
              <a href="#limits" className="hover:text-black transition">
                Giới hạn mô hình
              </a>
              <AdminNavLink />
            </nav>
          </div>

          <div className="flex items-center space-x-3 text-sm font-medium">
            <Link
              href="/login"
              className="text-neutral-600 hover:text-black px-3 py-2 transition"
            >
              Đăng nhập
            </Link>
            <Link
              href="/register"
              className="bg-[#141414] hover:bg-black text-white font-semibold px-4 py-2 rounded-lg transition"
            >
              Tạo tài khoản
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-6 pt-16 pb-20 grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
        <div className="space-y-5">
          <div className="inline-flex items-center space-x-2 bg-white border border-neutral-200 text-neutral-600 px-3 py-1 rounded-full text-xs font-medium shadow-xs">
            <span>Mô hình thử nghiệm • Đồ án Điện toán đám mây</span>
          </div>
          <h1 className="text-4xl md:text-5xl font-bold tracking-tight leading-tight text-black">
            Mô hình DBaaS đơn giản với Docker.
          </h1>
          <p className="text-neutral-600 text-base leading-relaxed max-w-xl">
            Hệ thống minh họa cách tạo, bật/tắt và quản lý cơ sở dữ liệu MySQL
            qua giao diện web, chạy trên nền Docker và máy chủ AWS EC2 phục vụ
            mục đích học tập.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/login"
              className="bg-[#141414] hover:bg-black text-white text-sm font-semibold px-5 py-3 rounded-lg transition"
            >
              Mở Console →
            </Link>
            <Link
              href="/register"
              className="bg-white hover:bg-neutral-50 border border-neutral-300 text-black text-sm font-medium px-5 py-3 rounded-lg transition"
            >
              Đăng ký dùng thử
            </Link>
          </div>
        </div>

        {/* Terminal / Code Preview Card */}
        <div className="bg-[#141414] border border-neutral-800 rounded-xl p-5 shadow-md space-y-3">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
            <div className="flex space-x-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-neutral-600"></span>
              <span className="w-2.5 h-2.5 rounded-full bg-neutral-600"></span>
              <span className="w-2.5 h-2.5 rounded-full bg-white"></span>
            </div>
            <span className="text-xs font-mono text-neutral-400">
              example-connection.sh
            </span>
          </div>
          <pre className="text-xs md:text-sm font-mono text-neutral-200 overflow-x-auto leading-relaxed">
            <code>
              {`# Minh họa thông tin kết nối sau khi tạo DB
Host:     <EC2-Public-IP>
Port:     3306 (hoặc cổng được cấp phát)
Database: sample_db
Status:   RUNNING`}
            </code>
          </pre>
        </div>
      </section>

      {/* Supported Engines */}
      <section
        id="engines"
        className="border-t border-neutral-200 bg-white py-16"
      >
        <div className="max-w-5xl mx-auto px-6 space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 className="text-2xl md:text-3xl font-bold text-black tracking-tight">
              Hệ quản trị hỗ trợ
            </h2>
            <p className="text-neutral-500 text-sm">
              Phiên bản hiện tại tập trung vào MySQL để đảm bảo dễ triển khai và
              quản lý trong phạm vi đồ án.
            </p>
          </div>

          <div className="max-w-2xl mx-auto">
            <div className="bg-[#f9f9f9] border border-neutral-200 p-6 rounded-xl space-y-2">
              <div className="text-[11px] font-mono font-semibold text-neutral-500 uppercase tracking-wide">
                RELATIONAL • MYSQL 8.0
              </div>
              <h3 className="text-xl font-bold text-black">MySQL 8.0 Server</h3>
              <p className="text-neutral-600 text-sm leading-relaxed">
                Cho phép tạo database, quản lý bảng, thêm/sửa/xóa dữ liệu trực
                tiếp trên web hoặc kết nối bằng các công cụ quen thuộc như MySQL
                Workbench và DBeaver.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section
        id="features"
        className="max-w-7xl mx-auto px-6 py-16 space-y-10"
      >
        <h2 className="text-2xl md:text-3xl font-bold text-center text-black tracking-tight">
          Chức năng chính của mô hình
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              title: "Tạo & quản lý database",
              desc: "Cấp phát database MySQL và tài khoản kết nối riêng từ giao diện web mà không cần thao tác lệnh thủ công.",
            },
            {
              title: "Điều khiển vòng đời cơ bản",
              desc: "Hỗ trợ khởi động (Start), dừng (Stop) và xóa database khi không còn sử dụng để tiết kiệm tài nguyên máy chủ.",
            },
            {
              title: "Trình quản lý web tích hợp",
              desc: "Xem cấu trúc bảng, duyệt dữ liệu, chạy truy vấn SQL và nhập/xuất file SQL hoặc CSV ngay trên trình duyệt.",
            },
          ].map((item, idx) => (
            <div
              key={idx}
              className="bg-white border border-neutral-200 p-6 rounded-xl space-y-2 shadow-xs hover:border-neutral-400 transition"
            >
              <h3 className="font-bold text-base text-black">{item.title}</h3>
              <p className="text-neutral-600 text-sm leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Scope / Limits Section (thay cho Pricing thương mại) */}
      <section
        id="limits"
        className="border-t border-neutral-200 py-16 bg-white"
      >
        <div className="max-w-5xl mx-auto px-6 space-y-10">
          <div className="text-center space-y-2">
            <h2 className="text-2xl md:text-3xl font-bold text-black tracking-tight">
              Phạm vi và giới hạn thử nghiệm
            </h2>
            <p className="text-neutral-500 text-sm">
              Hệ thống được thiết kế để học tập và demo, không dành cho môi
              trường sản xuất (production).
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-[#f9f9f9] border border-neutral-200 p-6 rounded-xl space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                HẠ TẦNG CHẠY THỬ
              </div>
              <h3 className="text-lg font-bold text-black">
                Single Node (AWS EC2)
              </h3>
              <ul className="text-sm text-neutral-600 space-y-2">
                <li>• Chạy trên 1 máy chủ EC2 kết hợp Docker Engine</li>
                <li>• Giới hạn bộ nhớ 512MB RAM mỗi container</li>
                <li>• Không có tính năng tự động sao lưu hay dự phòng</li>
              </ul>
            </div>

            <div className="bg-white border border-neutral-300 p-6 rounded-xl space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                SỬ DỤNG
              </div>
              <h3 className="text-lg font-bold text-black">
                Miễn phí cho mục đích học tập
              </h3>
              <ul className="text-sm text-neutral-600 space-y-2">
                <li>• Đăng ký tài khoản để tạo database thử nghiệm</li>
                <li>
                  • Vui lòng không lưu trữ dữ liệu quan trọng hoặc nhạy cảm
                </li>
                <li>• Quản trị viên có thể dọn dẹp dữ liệu định kỳ</li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
