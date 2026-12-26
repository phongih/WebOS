# ADR-002 — Phiên bản và tương thích

Trạng thái: đề xuất, chờ owner duyệt (26/12/2026). Căn cứ: spec §18.

1. SemVer. `irVersion`, `schemaVersion`, `sourceAdapter.version` và `extensions.*.version` là bốn trường riêng.
2. Bộ kiểm định từ chối major khác; minor mới hơn thì cảnh báo.
3. Mỗi phiên bản schema là một thư mục. Sau khi 1.0.0 được duyệt thì không sửa file trong đó nữa.
4. **So sánh bản chụp (quyết định mở số 4) là bước riêng** (`compareIR`), không nằm trong trích xuất. Có hai chế độ: hai adapter trên cùng website, và cùng website ở hai thời điểm.
5. Hai mã băm: `contentHash` bỏ phần đổi theo mỗi lần chạy (giờ, snapshotId, băm phản hồi thô có nonce) để trả lời "website có đổi không"; `documentHash` băm toàn bộ và là thứ được nghiệm thu.
