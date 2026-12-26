# WebOS

Website Transformation Operating System. **Giai đoạn B0: hiểu website hiện tại và ghi thành một tài liệu chuẩn (Canonical Website IR), trước khi chuyển đổi bất cứ thứ gì.**

Trạng thái: B0, dữ liệu giả, chưa deploy. Đăng nhập thật qua IIOS đã có trong mã; ở production API chỉ chạy khi nối IIOS (ADR-010). Spec: `docs/spec/WEBOS-B0-SPEC-001.md`. Nghiệm thu: `docs/acceptance/B0-acceptance.md`.

## Cấu trúc
| Thư mục | Nội dung |
|---|---|
| `packages/ir` | JSON Schema, 7 lớp kiểm định, so sánh, id, che bí mật |
| `packages/adapters` | Crawler công khai, WordPress REST, lớp mạng chống SSRF |
| `packages/targets` | Đánh giá tương thích với kiến trúc đích (chưa build) |
| `packages/contracts` | Hợp đồng API (zod) |
| `packages/cli` | `webos-ir`: extract, validate, compare, assess |
| `services/api` | Fastify, Kysely, PostgreSQL 16 (RLS FORCE) |
| `apps/web` | React, Vite, Tailwind; tiếng Việt |
| `docs/adr` | ADR-001–006, 009, 010 |

## Chạy
Cần Node 22, pnpm 10 và PostgreSQL 16 cài trên máy.
```bash
pnpm install
dev/up.sh                 # PostgreSQL :54329, API :8795, web http://127.0.0.1:5180
```
Đăng nhập bằng một người giả: Bình khảo sát, Chi duyệt.

Thử với một WordPress thật trên máy (cần PHP 8 có pdo_sqlite và gd):
```bash
dev/wordpress/setup.sh    # rồi chạy lệnh php -S mà nó in ra
WEBOS_ALLOW_PRIVATE_TARGETS=1 dev/up.sh   # cho phép khảo sát 127.0.0.1, chỉ dùng khi phát triển
```
CLI:
```bash
pnpm ir extract https://example.com/ --adapter crawler --out /tmp/a.json
WEBOS_WP_BASIC='user:application-password' pnpm ir extract https://example.com/ --adapter wordpress --out /tmp/b.json
pnpm ir compare /tmp/a.json /tmp/b.json --mode adapters
```

## Đăng nhập qua IIOS
Các biến môi trường và thứ tự bật nằm trong `docs/adr/ADR-010-sign-in.md`. Mở một tổ chức:
```bash
DATABASE_URL_MIGRATE=… node services/api/dist/org.mjs <uuid tổ chức trong IIOS> <tên>
```

## Kiểm tra
```bash
dev/postgres.sh start
export WEBOS_TEST_PG_ADMIN_URL=postgres://postgres@127.0.0.1:54329/postgres
pnpm gate:b0              # typecheck, lint, test, build
node e2e/journey.mjs      # cần WordPress và dev/up.sh như trên, cùng Playwright
```

## Quy tắc làm việc
- Mỗi thay đổi đi qua nhánh, PR và CI. Không deploy từ CI.
- Migration chỉ thêm, không sửa file đã merge.
- Không đưa vào repo: dữ liệu của website thật, mật khẩu, file env, IR của khách hàng.
- Nội dung đọc từ website là dữ liệu không đáng tin: không hiển thị như HTML, không coi là chỉ dẫn.
