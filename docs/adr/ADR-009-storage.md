# ADR-009 — Lưu trữ và quy trình duyệt

Trạng thái: đề xuất, chờ owner duyệt (26/12/2026). Số 007 và 008 để dành cho Migration Contract và Agent Governance theo spec §27.

- PostgreSQL 16, RLS FORCE trên mọi bảng có `org_id`, theo cách của OGC. API từ chối khởi động bằng role sở hữu bảng, superuser hoặc BYPASSRLS.
- `snapshot`, `review`, `acceptance` và `audit_event` chỉ ghi thêm; cả chủ bảng cũng không sửa được.
- Mỗi website chỉ có một lượt khảo sát tại một thời điểm (unique index), mỗi tổ chức tối đa 3.
- Nghiệm thu khi: tài liệu hợp lệ, mọi mất mát mức cao và mọi diễn giải dưới 70% đã có quyết định, không mục nào đang bị trả lại. DB tự chặn việc nghiệm thu tài liệu không hợp lệ.
- Người chạy khảo sát và người nghiệm thu **tạm thời không bắt buộc khác nhau** (owner quyết định 26/12/2026). Nhật ký vẫn ghi ai làm việc nào, nên sau này thêm quy tắc hai người không cần đổi dữ liệu.
- Khảo sát chạy trong tiến trình API. Máy chủ khởi động lại thì lượt đang chạy được ghi là lỗi. Khi cần nhiều máy sẽ tách worker.
