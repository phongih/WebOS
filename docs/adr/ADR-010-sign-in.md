# ADR-010 — Đăng nhập qua IIOS

Trạng thái: **owner đã quyết định dùng IIOS như OGC (26/12/2026).** Thiết kế chi tiết dưới đây chờ duyệt cùng PR.

## Quyết định
1. **IIOS quyết định người đó là ai, thuộc tổ chức nào và phiên còn hiệu lực không.** WebOS hỏi IIOS ở mỗi request. IIOS không trả lời, hoặc trả lời sai hợp đồng, thì từ chối (503).
2. **WebOS là một ứng dụng riêng trong IIOS**, có client secret riêng và chỉ gọi được 5 điểm cuối: đăng nhập Google, gửi mã, kiểm mã, kiểm phiên, thu hồi phiên. Không dùng chung secret với OGC, vì secret đó mở được cả danh bạ và dữ liệu đồng ý của học sinh. Phiên của ứng dụng này không dùng được ở ứng dụng kia. Phía IIOS cần thay đổi tương ứng (OGC-ADR-093).
3. **Cách đăng nhập:** Google và mã qua e-mail. Microsoft và Zalo chưa có, vì địa chỉ quay về của chúng đang gắn với OGC.
4. **Mời trước.** Mời và cho nghỉ làm ở IIOS. Chỉ nhân sự (`staff`) vào được; giáo viên, học viên và phụ huynh bị từ chối.
5. **Vai trò trong WebOS do WebOS giữ** (quản trị, vận hành, duyệt, chỉ xem), vì IIOS không có các vai trò này.
   - Quản trị tổ chức trong IIOS luôn là quản trị WebOS. Quyền này đọc theo từng request, không sao chép, nên mất ở IIOS là mất ở đây.
   - Người khác đăng nhập lần đầu thì chưa có vai trò và chưa thấy gì, cho tới khi quản trị cấp ở mục Thành viên.
   - Không ai tự đổi vai trò của mình; cơ sở dữ liệu cũng chặn.
6. **Production chỉ chạy với IIOS.** Đăng nhập thử bị từ chối ở production và không bật được cùng lúc với IIOS.
7. Phiên nằm trong `sessionStorage` của tab, hết hạn theo IIOS (8 giờ). Đăng xuất thu hồi phiên ở IIOS.

## Biến môi trường của API
| Biến | Ý nghĩa |
|---|---|
| `WEBOS_IIOS_URL` | https, hoặc http trên cùng máy |
| `WEBOS_IIOS_CLIENT_SECRET` | secret riêng của WebOS, ít nhất 32 ký tự |
| `WEBOS_GOOGLE_CLIENT_ID` | cùng OAuth client với OGC |
| `WEBOS_SIGNIN_EMAIL=1` | bật mã qua e-mail (IIOS gửi thư) |

## Thứ tự bật
1. Deploy IIOS có OGC-ADR-093, thêm `IIOS_EXTRA_CLIENTS` vào env của IIOS.
2. Tạo tổ chức cho đội WebOS trong kernel (`add-org-login.sh`), tạo người và mời e-mail như với một trường.
3. Thêm địa chỉ web của WebOS vào Authorized JavaScript origins của OAuth client.
4. Chạy migration, mở tổ chức bằng `org.mjs`, đặt các biến trên rồi khởi động API.
5. CSP của trang web phải cho phép `https://accounts.google.com/gsi/`.

## Đã thử
- Test với một IIOS giả nói HTTP, qua client thật (`services/api/test/signin.test.ts`).
- Trình duyệt, API ở `NODE_ENV=production`, và mã IIOS thật của OGC đã có ADR-093, đăng nhập bằng mã e-mail.
- **Chưa thử:** nút Google với tài khoản thật, và IIOS đang chạy trên VM2.
