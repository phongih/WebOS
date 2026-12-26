# ADR-010 — Đăng nhập

Trạng thái: đề xuất, chờ owner duyệt (26/12/2026).

- B0 chỉ có đăng nhập thử với người giả. API **từ chối chạy khi `NODE_ENV=production`**, và mặc định chỉ nghe trên loopback.
- Vai trò đọc từ DB ở mỗi request, không nằm trong token.
- Trước khi có dữ liệu thật phải nối đăng nhập thật. Đề xuất dùng IIOS như OGC, để không dựng hệ định danh thứ ba.
