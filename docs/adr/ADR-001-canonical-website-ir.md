# ADR-001 — Canonical Website IR

Trạng thái: đề xuất, chờ owner duyệt (26/12/2026). Căn cứ: WEBOS-B0-SPEC-001 §2–§17, §23.

## Quyết định
- Hợp đồng là JSON Schema Draft 2020-12, chia 14 file trong `packages/ir/schemas/canonical-website-ir/1.0.0`. Kiểu TypeScript chỉ là tiện ích.
- Lõi đóng: mọi object của lõi từ chối trường lạ. Dữ liệu riêng của nguồn nằm trong `extensions["source.*"]`.
- Mọi miền luôn có mặt trong tài liệu, kể cả khi chỉ là `unknown`.
- **Định danh (quyết định mở số 1): không dùng UUIDv7.** Id = loại + phần đọc được + 12 ký tự hex của SHA-256 trên khoá tự nhiên (đường dẫn trang, URL tệp…).
  - Lý do: spec đòi kết quả xác định (§2). UUIDv7 chứa thời gian và số ngẫu nhiên, nên hai lần chạy giống nhau vẫn ra hai tài liệu khác nhau. Khoá tự nhiên còn giúp hai adapter gọi cùng một trang bằng cùng một id, và nhờ vậy IR-015 kiểm được.
  - Id duy nhất trong một bản chụp; khoá toàn cục là (snapshotId, id). `snapshotId` và `projectId` vẫn là UUID.
  - Đổi URL thì đổi id. Phép so sánh hai bản chụp ghép lại bằng `sourceRefs`.
- **Tệp lớn (số 2): để ngoài tài liệu**, tham chiếu bằng `acquisition.objectRef` (`sha256:…`). B0 mới ghi địa chỉ, chưa tải tệp.
- **Kiểm định (số 5): JSON Schema cộng bộ kiểm định ngữ nghĩa**, đủ 7 lớp của §21.1.

## Chỗ spec tự mâu thuẫn và cách xử lý
| Spec | Vấn đề | Đã chọn |
|---|---|---|
| §10.3, §12.2 ghi `availability: "partial"` | §3.2 chỉ có 5 trạng thái, không có `partial` | `availability` giữ 5 trạng thái; mức độ thấy được ghi ở `observation` (§10.5) |
| §6.2 `sourceRefs` là chuỗi | §16.2 là object | Dùng object `{adapter, entityType, sourceId}` |
| §4.2 không có phiên bản adapter | §18.2 yêu cầu phân biệt | Thêm `manifest.sourceAdapter` |
| §4 ví dụ `wordpress-full` | Không có trong danh sách §19.4 | Chỉ nhận 6 profile của §19.4 |
| §3.1 không có chỗ cho loss | §17 bắt buộc | `provenance.losses` (khớp sơ đồ của owner) |
| §5.2 `settings` phẳng | §5.3 đòi tách quan sát và suy diễn | `settings.observed` và `settings.inferred` |
