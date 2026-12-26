# ADR-003 — Nguồn gốc, bằng chứng và mất mát

Trạng thái: đề xuất, chờ owner duyệt (26/12/2026). Căn cứ: spec §3.2, §15, §17, §22.

- **Bằng chứng (quyết định mở số 3): lai.** Mô tả, thời điểm và SHA-256 nằm trong tài liệu; nội dung thô nằm ngoài. B0 chưa lưu nội dung thô, nên hiện chỉ đối chiếu được, chưa mở lại được.
- Adapter luôn ghi diễn giải là `pending`. Trạng thái khác phải kèm bằng chứng `human_input`.
- Quyết định của người nằm ở bảng `review`, không sửa vào bản chụp.
- **Vắng mặt phải chứng minh được.** `profiles.ts` khai báo mỗi cách trích xuất được phép kết luận `absent` ở đâu. Thu thập công khai không được kết luận `absent` ở bất kỳ đâu.
- **Không mất trong im lặng.** Tập rỗng phải có lý do. Mọi URL crawler đã thấy phải kết thúc thành route, chuyển hướng, tài liệu hoặc loss.
- **Bí mật:** adapter che trước khi ghi và lưu một loss `excluded_by_policy`; bộ kiểm định từ chối tài liệu còn sót. Thông báo lỗi không lặp lại giá trị. Giá trị ẩn trong biểu mẫu (CSRF) bị bỏ.
- Người dùng, tác giả và bình luận của WordPress không được thu thập.
