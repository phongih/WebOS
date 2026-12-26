# ADR-005 — Hợp đồng adapter nguồn

Trạng thái: đề xuất, chờ owner duyệt (26/12/2026). Căn cứ: spec §19, §22.

- Bốn bước `identify`, `inspect`, `extract`, `validate`. `validate` luôn gọi bộ kiểm định chung: adapter không tự chấm bài mình.
- Mỗi profile khai báo đọc được gì, không đọc được gì và lý do mặc định cho từng tập rỗng.
- Adapter chỉ ra mạng qua `Fetcher`. Bản thật chỉ GET, tự phân giải tên miền, từ chối địa chỉ không công khai, nối đúng địa chỉ đã kiểm, không tự theo chuyển hướng, có giới hạn thời gian và dung lượng.
- Crawler theo robots.txt, nghỉ giữa các lần đọc (mặc định 200 ms) và không chạy JavaScript.
- WordPress đọc REST API. Application password chỉ nhận qua biến môi trường của CLI; API và giao diện chưa nhận thông tin đăng nhập.
