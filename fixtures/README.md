# Fixtures

- `wordpress-7.2/`: trao đổi HTTP ghi từ một WordPress 7.2 thật chạy trên loopback, nội dung do `dev/wordpress/seed.php` tạo, không có dữ liệu thật và không có mật khẩu. HTML và CSS trong đó có mã của WordPress và giao diện Twenty Twenty-One (GPLv2 trở lên).
- Fixture A–F (§24.2) nằm trong `packages/adapters/test/sites.ts`.

Ghi lại: `dev/wordpress/setup.sh`, chạy lệnh `php -S` mà nó in ra, rồi `dev/wordpress/record.sh`.
