# ADR-004 — Mở rộng theo miền

Trạng thái: đề xuất, chờ owner duyệt (26/12/2026). Căn cứ: spec §14.

- `webos.*` cho miền nghiệp vụ: bắt buộc có phiên bản, `schemaRef`, năng lực cần có, phụ thuộc và quy tắc tương thích.
- `source.*` cho dữ liệu gốc của nền tảng nguồn.
- Mở rộng trỏ tới thực thể lõi, không định nghĩa lại. Ví dụ sản phẩm là content entry, còn `webos.commerce.data.productRefs` trỏ tới nó.
- Phụ thuộc thiếu là lỗi. B0 chưa có schema riêng cho `data` của từng mở rộng.
