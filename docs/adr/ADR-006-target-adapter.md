# ADR-006 — Hợp đồng adapter đích

Trạng thái: đề xuất, chờ owner duyệt (26/12/2026). Căn cứ: spec §20, §26.

- B0 chỉ có `assessCompatibility`: đọc IR, không sửa IR, và nói kiến trúc nào đáp ứng được gì.
- `generatePlan` và `build` chưa viết. Chúng cần Migration Contract đã duyệt (ADR-007, chưa có).
- Mất mát mức cao còn mở thì chưa kiến trúc nào sẵn sàng lập hợp đồng.
