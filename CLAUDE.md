# HV Plastics Store

Quy tắc chung của dự án nằm trong [website-rules.md](website-rules.md). Luôn tuân theo:

- **Commit**: chuẩn Conventional Commits (Phần 1): `<type>(<scope>): <subject>`, subject ở thể mệnh lệnh, không viết hoa chữ đầu, không dấu chấm cuối, ≤ 50 ký tự. Mỗi commit chỉ làm một việc. Breaking change dùng `!` hoặc footer `BREAKING CHANGE:`.
- **Scope gợi ý** cho dự án này: `api`, `db`, `ui`, `order`, `products`, `importer`, `payments`, `dashboard`, `settings`, `printer`, `deploy`.
- **Thuật ngữ giao diện**: khi mô tả hoặc trao đổi về UI, dùng đúng thuật ngữ trong Phần 2 và Phần 3 (table, modal, toast, skeleton, sticky header…).

## Kỹ thuật

- Node.js >= 22.13 (dùng `node:sqlite` có sẵn), không framework, front-end không cần build.
- Dữ liệu: `data/store.db` (hoặc `DATA_DIR`), không đưa lên git.
- Chạy: `npm start` → http://localhost:3000
