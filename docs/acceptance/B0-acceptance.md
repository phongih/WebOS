# Biên bản nghiệm thu B0

Ngày kiểm: 26/12/2026. Kết luận kỹ thuật: 17/17 tiêu chí có bằng chứng chạy được. **B0.6 (owner duyệt) chưa diễn ra.**

| Mã | Bằng chứng |
|---|---|
| IR-001, 002 | `packages/ir/schemas` (14 file), `packages/ir/src/types.ts` |
| IR-003 | `schema.test.ts`: schema lõi không nhắc tên CMS, framework hay nhà cung cấp nào |
| IR-004 | `crawler.test.ts` A, B, C; `ir.test.ts` (tham chiếu, vòng lặp, xung đột route) |
| IR-005 | `wordpress.test.ts`: loại nội dung, cây phân loại, quan hệ |
| IR-006 | `crawler.test.ts` A (biến CSS, điểm ngắt, tệp); chỉ từ HTML và CSS tĩnh |
| IR-007 | `crawler.test.ts` D |
| IR-008 | `ir.test.ts`, nhóm provenance; mục "Vì sao" trên giao diện |
| IR-009 | `crawler.test.ts` A và F; lỗi `unprovable_absence` |
| IR-010 | `crawler.test.ts`: giới hạn số trang không làm mất URL nào |
| IR-011 | ADR-002, ADR-004; `ir.test.ts`, nhóm compatibility |
| IR-012 | Fixture A–F và ba bản trích xuất WordPress đều hợp lệ |
| IR-013 | `fixtures/wordpress-7.2`: ghi từ WordPress 7.2 thật, có và không có đăng nhập |
| IR-014 | Cùng website, đọc bằng crawler |
| IR-015 | `wordpress.test.ts`: 12/12 trang và 20/20 URL mà REST API biết đều trùng id với crawler; danh sách bất đồng được chốt trong test |
| IR-016 | `ir.test.ts` nhóm security; `crawler.test.ts` D; `wordpress.test.ts` (không có người dùng, không có nội dung được bảo vệ) |
| IR-017 | `targets.test.ts`: một tài liệu, hai kiến trúc đích, mã băm không đổi |

## Chưa chứng minh
- Chưa chạy trên website thật ngoài internet: môi trường xây dựng không cho ra ngoài.
- Fixture A–F là website giả. Thương mại mới thử bằng JSON-LD, chưa thử với WooCommerce.
- Trang dựng bằng JavaScript chỉ được phát hiện và ghi mất mát, chưa đọc được.
- Chưa có adapter CMS thứ hai (Drupal hoặc Joomla) để thử thách tính độc lập nền tảng (§24.4).
- Chưa đo tải; tài liệu rất lớn (hàng nghìn trang) chưa thử. Giới hạn hiện tại là 500 trang mỗi lượt.
- Job E2E trên GitHub Actions chưa từng chạy; kịch bản này đã đạt trên máy xây dựng.
