# Quy tắc xây dựng website

Tài liệu chung cho dự án, gồm:

- [Phần 1: Quy cách đặt tên commit](#phần-1-quy-cách-đặt-tên-commit-conventional-commits)
- [Phần 2: Thuật ngữ Front-end cơ bản](#phần-2-thuật-ngữ-front-end-cơ-bản)
- [Phần 3: Toàn bộ thuật ngữ Front-end thực tế](#phần-3-toàn-bộ-thuật-ngữ-front-end-thực-tế)

Phần 2 và 3 là cẩm nang tra cứu nhanh để mô tả giao diện chính xác khi làm việc với AI (vibe code).

---

## Phần 1: Quy cách đặt tên commit (Conventional Commits)

Dự án dùng chuẩn **Conventional Commits**. Đây là chuẩn phổ biến nhất hiện nay (Angular, semantic-release, commitlint đều dùng), giúp lịch sử commit dễ đọc và cho phép công cụ tự sinh CHANGELOG, tự tăng phiên bản.

### 1. Cấu trúc

```
<type>(<scope>): <subject>

<body>

<footer>
```

- Chỉ dòng đầu là **bắt buộc**. `scope`, `body`, `footer` có thể bỏ qua.
- `scope` là phần của hệ thống bị ảnh hưởng, ví dụ: `auth`, `api`, `ui`, `cart`, `header`.

### 2. Các `type`

| Type | Khi nào dùng |
|---|---|
| `feat` | Thêm tính năng mới |
| `fix` | Sửa lỗi |
| `docs` | Chỉ thay đổi tài liệu |
| `style` | Định dạng code (khoảng trắng, dấu chấm phẩy…), không đổi logic |
| `refactor` | Tái cấu trúc code, không thêm tính năng và không sửa lỗi |
| `perf` | Cải thiện hiệu năng |
| `test` | Thêm hoặc sửa test |
| `build` | Hệ thống build, dependency (npm, vite, webpack…) |
| `ci` | Cấu hình CI/CD (GitHub Actions, GitLab CI…) |
| `chore` | Việc vặt khác, không ảnh hưởng code chạy |
| `revert` | Hoàn tác một commit trước đó |

### 3. Quy tắc viết dòng tiêu đề (subject)

- Viết ở thể mệnh lệnh, thì hiện tại: `add`, `fix`, `remove` (không viết `added`, `fixes`).
- Không viết hoa chữ cái đầu, không có dấu chấm ở cuối.
- Nên dài tối đa khoảng **50 ký tự**, không quá 72.
- Mỗi commit chỉ làm **một việc**. Nếu tiêu đề phải dùng chữ "và" thì nên tách thành nhiều commit.

### 4. Body và footer

- Cách dòng tiêu đề **một dòng trống**.
- Body giải thích **vì sao** thay đổi và thay đổi **những gì**, không cần nói "làm thế nào". Mỗi dòng tối đa 72 ký tự.
- Footer dùng để liên kết issue (`Closes #123`, `Refs #45`) hoặc ghi chú breaking change.

### 5. Breaking change

Có hai cách đánh dấu:

- Thêm `!` sau type hoặc scope: `feat(api)!: remove v1 endpoints`
- Hoặc ghi trong footer: `BREAKING CHANGE: mô tả thay đổi`

### 6. Ví dụ

```
feat(auth): add Google OAuth login
```

```
fix(cart): prevent negative item quantity

Users could enter -1 in the quantity field, which produced
a negative order total.

Closes #214
```

```
refactor(api)!: rename /users endpoint to /accounts

BREAKING CHANGE: clients must update to the /accounts path.
```

```
style(header): fix navbar alignment on mobile
```

### 7. Liên hệ với phiên bản (Semantic Versioning)

| Commit | Tăng phiên bản |
|---|---|
| `fix` | PATCH (1.0.0 → 1.0.1) |
| `feat` | MINOR (1.0.0 → 1.1.0) |
| Có breaking change (`!` hoặc `BREAKING CHANGE`) | MAJOR (1.0.0 → 2.0.0) |

### 8. Quy ước chung của team

- Thống nhất viết commit bằng **tiếng Anh** hay **tiếng Việt** (tiếng Anh phổ biến hơn trong mã nguồn mở).
- Có thể dùng **commitlint** + **husky** để tự động kiểm tra định dạng mỗi lần commit.

### 9. Lệnh Git hữu ích: xem commit chưa push

| Mục đích | Lệnh |
|---|---|
| Commit chưa push của nhánh hiện tại | `git log @{u}..HEAD --oneline` |
| So với nhánh cụ thể | `git log origin/main..HEAD --oneline` |
| Kèm danh sách file thay đổi | `git log @{u}..HEAD --stat` |
| Kèm nội dung thay đổi | `git log @{u}..HEAD -p` |
| Commit chưa push trên tất cả các nhánh | `git log --branches --not --remotes --oneline` |
| Trạng thái ahead/behind của mọi nhánh | `git branch -vv` |
| Xem trước những gì sẽ được push | `git push --dry-run` |

> Chạy `git fetch` trước để thông tin về remote được cập nhật. Nếu nhánh chưa từng được push (chưa có upstream), `@{u}` sẽ báo lỗi; khi đó dùng `git log --branches --not --remotes`.

---

## Phần 2: Thuật ngữ Front-end cơ bản

Các thuật ngữ hay dùng nhất khi mô tả cho AI, chia theo nhóm. Khi vibe code, chỉ cần ghép các từ này vào câu lệnh là AI hiểu đúng ý.

### 1. Trạng thái tương tác (States)

- **Hover**: rê chuột lên phần tử (ví dụ: hàng trong table đổi màu nền)

- **Active / Pressed**: lúc đang nhấn giữ

- **Focus**: phần tử đang được chọn (ô input đang gõ, phím Tab)

- **Focus ring**: viền sáng quanh phần tử đang focus

- **Disabled**: bị vô hiệu, mờ đi, không bấm được

- **Selected / Checked**: đã chọn

- **Loading**: đang tải

- **Empty state**: màn hình khi không có dữ liệu ("Chưa có đơn hàng nào")

- **Error state / Success state**: trạng thái lỗi / thành công

### 2. Table (bảng dữ liệu)

- **Row hover**: đổi màu hàng khi rê chuột

- **Zebra / Striped rows**: hàng chẵn lẻ khác màu

- **Sticky header**: header dính trên cùng khi cuộn

- **Sticky / Frozen column**: cố định cột đầu khi cuộn ngang

- **Sortable column**: bấm tiêu đề cột để sắp xếp tăng/giảm

- **Filter**: lọc dữ liệu

- **Pagination**: phân trang (1, 2, 3, Next)

- **Infinite scroll**: cuộn tới đâu tải tới đó

- **Row selection**: checkbox chọn nhiều hàng

- **Bulk actions**: thao tác hàng loạt trên các hàng đã chọn

- **Expandable row**: bấm để mở rộng xem chi tiết

- **Inline edit**: sửa trực tiếp trong ô

- **Resizable column**: kéo để đổi độ rộng cột

- **Column toggle**: ẩn/hiện cột

- **Row actions**: nút sửa/xóa ở cuối hàng (thường là icon "...")

- **Dense / Compact mode**: hàng thấp, hiển thị nhiều dữ liệu hơn

### 3. Component (thành phần giao diện)

- **Button**: primary, secondary, ghost, outline, icon button

- **Input, Textarea, Select / Dropdown, Combobox**: các ô nhập liệu; combobox là dropdown có ô tìm kiếm

- **Checkbox, Radio, Toggle / Switch**: các ô chọn và công tắc bật/tắt

- **Modal / Dialog**: hộp thoại nổi giữa màn hình

- **Drawer / Sheet**: panel trượt ra từ cạnh màn hình

- **Popover**: khung nhỏ bật ra khi bấm

- **Tooltip**: chú thích nhỏ hiện khi hover

- **Toast / Snackbar**: thông báo nhỏ hiện góc màn hình rồi tự tắt

- **Alert / Banner**: thông báo cố định trên trang

- **Badge / Tag / Chip**: nhãn nhỏ (ví dụ "Mới", "Đã thanh toán")

- **Avatar**: ảnh đại diện tròn

- **Card**: khối nội dung có viền/bóng

- **Tabs**: các tab chuyển nội dung

- **Accordion / Collapse**: mục bấm để xổ ra, thu lại

- **Breadcrumb**: đường dẫn "Trang chủ \> Sản phẩm \> Áo"

- **Stepper**: các bước 1-2-3 (ví dụ form nhiều bước)

- **Progress bar, Spinner**: thanh tiến trình, vòng xoay tải

- **Skeleton**: khung xám nhấp nháy giả nội dung khi đang tải

- **Date picker, Slider, File upload / Dropzone**: chọn ngày, thanh kéo giá trị, vùng kéo thả file

- **Carousel**: ảnh/nội dung trượt ngang

- **Navbar, Sidebar, Footer, Header**: các vùng điều hướng và đầu/cuối trang

- **Hamburger menu**: icon 3 gạch mở menu trên mobile

- **Command palette**: hộp tìm lệnh kiểu Ctrl+K

### 4. Layout (bố cục)

- **Flexbox / Grid**: hai cách dàn bố cục chính

- **Container**: khung giới hạn chiều rộng nội dung

- **Padding / Margin / Gap**: khoảng cách bên trong / bên ngoài / giữa các phần tử

- **Align / Justify**: căn chỉnh (giữa, trái, phải, đều nhau)

- **Responsive**: tự co giãn theo màn hình

- **Breakpoint**: mốc đổi layout (mobile, tablet, desktop)

- **Mobile-first**: thiết kế cho mobile trước

- **Sticky / Fixed**: dính khi cuộn / cố định một chỗ

- **Overflow / Scroll**: nội dung tràn, cuộn ngang/dọc

- **Truncate / Ellipsis**: cắt chữ dài thành "..."

- **Z-index**: lớp nào nằm trên lớp nào

- **Full-width, Split layout, Two-column, Masonry**: các kiểu chia bố cục

- **Hero section**: khối lớn đầu trang landing page

- **Above the fold**: phần thấy ngay khi chưa cuộn

### 5. Hiệu ứng & chuyển động (Animation)

- **Transition**: chuyển đổi mượt (ví dụ đổi màu từ từ khi hover)

- **Fade in / Fade out**: hiện/ẩn mờ dần

- **Slide in**: trượt vào

- **Scale / Zoom**: phóng to/thu nhỏ (ví dụ card phóng nhẹ khi hover)

- **Bounce, Shake**: nảy, rung (rung khi nhập sai)

- **Ripple effect**: gợn sóng khi bấm nút

- **Parallax**: lớp nền cuộn chậm hơn lớp trên

- **Scroll animation / Reveal on scroll**: cuộn tới đâu hiện tới đó

- **Micro-interaction**: hiệu ứng nhỏ tinh tế (icon tim bật khi like)

- **Easing (ease-in, ease-out)**: kiểu tăng/giảm tốc của chuyển động

- **Duration**: thời gian hiệu ứng (ví dụ 200ms)

- **Shimmer**: ánh sáng chạy qua skeleton

### 6. Style (phong cách hiển thị)

- **Border radius**: bo góc

- **Shadow / Elevation**: đổ bóng, độ nổi

- **Border / Outline / Divider**: viền, đường viền ngoài, đường kẻ phân cách

- **Opacity**: độ trong suốt

- **Gradient**: chuyển màu

- **Blur / Backdrop blur / Glassmorphism**: hiệu ứng kính mờ

- **Dark mode / Light mode / Theme**: giao diện tối / sáng / bộ chủ đề

- **Primary / Secondary / Accent color**: màu chính, phụ, nhấn

- **Typography**: font, cỡ chữ, độ đậm (font-weight), giãn dòng (line-height)

- **Spacing scale**: hệ thống khoảng cách đồng nhất (4px, 8px, 16px…)

- **Design system / Design tokens**: bộ quy chuẩn màu, chữ, khoảng cách

- **Minimal, Flat, Neumorphism, Brutalism**: các phong cách thiết kế

### 7. UX & hành vi

- **Validation**: kiểm tra dữ liệu nhập (inline validation: báo lỗi ngay dưới ô)

- **Placeholder**: chữ mờ gợi ý trong ô

- **Debounce**: chờ người dùng ngừng gõ mới tìm kiếm

- **Optimistic update**: cập nhật giao diện trước, gọi API sau

- **Lazy loading**: chỉ tải khi cần (ảnh, component)

- **Drag and drop**: kéo thả

- **Keyboard shortcut / Keyboard navigation**: phím tắt / điều hướng bằng bàn phím

- **Confirm dialog**: hỏi lại trước khi xóa

- **Undo**: hoàn tác

- **Copy to clipboard**: sao chép vào bộ nhớ tạm

- **Search with autocomplete / suggestion**: tìm kiếm có gợi ý

- **Accessibility (a11y)**: hỗ trợ người khuyết tật (ARIA, độ tương phản màu)

- **CTA (Call to Action)**: nút kêu gọi hành động chính ("Mua ngay")

### 8. Kỹ thuật (để ra lệnh cho AI chính xác hơn)

- **Component, Props, State**: thành phần, dữ liệu truyền vào, trạng thái nội bộ

- **Re-render**: vẽ lại giao diện

- **Routing / Route**: điều hướng trang

- **SPA, SSR, CSR**: kiểu render trang

- **API call / Fetch**: gọi dữ liệu từ server

- **Form handling**: xử lý form

- **Global state**: dữ liệu dùng chung toàn app (Redux, Zustand…)

- **Hydration, Cache**: gắn tương tác vào HTML có sẵn / lưu tạm dữ liệu

- **Framework phổ biến**: React, Next.js, Vue, Tailwind CSS, shadcn/ui

### Mẹo viết prompt

Kết hợp **component + trạng thái + hiệu ứng + chi tiết cụ thể**. Ví dụ:

> *"Tạo table danh sách đơn hàng có sticky header, zebra rows, row hover đổi nền xám nhạt với transition 150ms, cột ngày sortable, có pagination 20 dòng/trang, row selection để bulk delete kèm confirm dialog, khi đang tải hiển thị skeleton, khi không có dữ liệu hiển thị empty state. Responsive: trên mobile chuyển thành dạng card."*

## Phần 3: Toàn bộ thuật ngữ Front-end thực tế

Danh sách đầy đủ các thuật ngữ thực sự được dùng hằng ngày trong dự án front-end, kèm giải thích ngắn và ví dụ khi cần. Bấm vào tên mục trong mục lục để nhảy tới phần chi tiết.

### Mục lục

- [1. Trạng thái của phần tử (States)](#1-trạng-thái-của-phần-tử-states) (18 thuật ngữ)
- [2. Layout & bố cục](#2-layout--bố-cục) (30 thuật ngữ)
- [3. Kích thước, khoảng cách & đơn vị](#3-kích-thước-khoảng-cách--đơn-vị) (16 thuật ngữ)
- [4. Typography (chữ)](#4-typography-chữ) (18 thuật ngữ)
- [5. Màu sắc & style](#5-màu-sắc--style) (28 thuật ngữ)
- [6. Hiệu ứng & animation](#6-hiệu-ứng--animation) (32 thuật ngữ)
- [7. Điều hướng (Navigation)](#7-điều-hướng-navigation) (22 thuật ngữ)
- [8. Form & nhập liệu](#8-form--nhập-liệu) (44 thuật ngữ)
- [9. Thông báo & phản hồi (Feedback)](#9-thông-báo--phản-hồi-feedback) (20 thuật ngữ)
- [10. Lớp nổi (Overlays)](#10-lớp-nổi-overlays) (18 thuật ngữ)
- [11. Hiển thị dữ liệu & nội dung](#11-hiển-thị-dữ-liệu--nội-dung) (29 thuật ngữ)
- [12. Table chuyên sâu](#12-table-chuyên-sâu) (36 thuật ngữ)
- [13. Hình ảnh, icon & media](#13-hình-ảnh-icon--media) (20 thuật ngữ)
- [14. Responsive & thiết bị](#14-responsive--thiết-bị) (18 thuật ngữ)
- [15. Mẫu UX thường gặp (UX patterns)](#15-mẫu-ux-thường-gặp-ux-patterns) (34 thuật ngữ)
- [16. Khả năng truy cập (Accessibility – a11y)](#16-khả-năng-truy-cập-accessibility--a11y) (14 thuật ngữ)
- [17. Trang & khối nội dung thường gặp](#17-trang--khối-nội-dung-thường-gặp) (29 thuật ngữ)
- [18. Khái niệm code React & component](#18-khái-niệm-code-react--component) (26 thuật ngữ)
- [19. Dữ liệu & API](#19-dữ-liệu--api) (31 thuật ngữ)
- [20. Routing & cách render trang](#20-routing--cách-render-trang) (17 thuật ngữ)
- [21. Công cụ styling & thư viện UI](#21-công-cụ-styling--thư-viện-ui) (20 thuật ngữ)
- [22. Công cụ, build & deploy](#22-công-cụ-build--deploy) (23 thuật ngữ)
- [23. Hiệu năng (Performance)](#23-hiệu-năng-performance) (16 thuật ngữ)
- [24. Debug & lỗi giao diện thường gặp](#24-debug--lỗi-giao-diện-thường-gặp) (26 thuật ngữ)

*Tổng cộng: 585 thuật ngữ.*

### Chi tiết

#### 1. Trạng thái của phần tử (States)

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Default / Idle** | Trạng thái bình thường, chưa có tương tác gì. |
| **Hover** | Khi rê chuột lên. Dùng để báo "cái này bấm được": đổi màu nền, gạch chân link, nổi bóng card. Trên mobile không có hover. |
| **Active / Pressed** | Khoảnh khắc đang nhấn giữ chuột/ngón tay. Thường làm nút tối màu hơn hoặc lún nhẹ (scale 0.97). |
| **Focus** | Phần tử đang nhận bàn phím: ô input đang gõ, nút được chọn bằng phím Tab. |
| **Focus-visible** | Chỉ hiện viền focus khi dùng bàn phím, không hiện khi bấm chuột. Giúp giao diện gọn mà vẫn dễ dùng bằng bàn phím. |
| **Focus ring / Outline** | Viền sáng bao quanh phần tử đang focus. |
| **Disabled** | Bị vô hiệu: mờ đi, con trỏ "not-allowed", không bấm được. Ví dụ nút Submit khi form chưa hợp lệ. |
| **Read-only** | Xem được, chọn copy được nhưng không sửa được (khác disabled). |
| **Selected / Checked** | Đang được chọn: tab đang mở, checkbox đã tích, hàng đã chọn. |
| **Indeterminate** | Checkbox "chọn một phần" (dấu gạch ngang), ví dụ checkbox tổng khi chỉ chọn vài hàng. |
| **Open / Closed (Expanded / Collapsed)** | Trạng thái mở/đóng của dropdown, accordion, sidebar. |
| **Loading / Pending** | Đang chờ xử lý: hiện spinner, khóa nút để tránh bấm 2 lần. |
| **Empty state** | Khi không có dữ liệu: hiện hình minh họa + câu hướng dẫn + nút hành động ("Tạo dự án đầu tiên"). |
| **Error state** | Khi lỗi: viền đỏ ô input, thông báo lỗi, nút "Thử lại". |
| **Success state** | Khi thành công: dấu tích xanh, toast "Đã lưu". |
| **Warning state** | Cảnh báo, màu vàng/cam: "Sắp hết dung lượng". |
| **Visited** | Link đã từng bấm (thường đổi màu tím nhạt). |
| **Dragging / Drop target** | Đang kéo một phần tử / vùng có thể thả vào (thường viền nét đứt, đổi nền). |

#### 2. Layout & bố cục

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Layout** | Cách sắp xếp các khối trên trang. |
| **Flexbox (flex)** | Dàn phần tử theo 1 chiều (hàng ngang hoặc cột dọc). Dùng cho navbar, hàng nút, căn giữa. |
| **Grid** | Dàn phần tử theo lưới 2 chiều. Dùng cho danh sách card, dashboard, gallery. |
| **Row / Column** | Hàng / cột. |
| **Direction (flex-direction)** | Hướng xếp: row (ngang) hoặc column (dọc). |
| **Wrap** | Cho phép xuống dòng khi hết chỗ. |
| **Justify content** | Căn theo trục chính: start, center, end, space-between (dàn đều 2 đầu), space-around. |
| **Align items** | Căn theo trục phụ: top, center, bottom, stretch. |
| **Center (căn giữa)** | Căn giữa ngang/dọc, ví dụ "căn giữa form trên màn hình". |
| **Container** | Khung bọc nội dung, giới hạn chiều rộng tối đa (ví dụ max-width 1200px) và căn giữa trang. |
| **Wrapper** | Thẻ bọc ngoài dùng để nhóm hoặc định vị. |
| **Section** | Một khối nội dung lớn trên trang (hero, features, pricing...). |
| **Column layout (1/2/3 cột)** | Chia trang thành nhiều cột. |
| **Sidebar layout** | Một cột menu bên trái/phải + vùng nội dung chính. |
| **Split screen** | Chia đôi màn hình, ví dụ trang đăng nhập: trái là ảnh, phải là form. |
| **Holy grail layout** | Header + footer + 3 cột (sidebar trái, nội dung, sidebar phải). |
| **Masonry** | Lưới so le kiểu Pinterest, ô cao thấp khác nhau. |
| **Bento grid** | Lưới ô to nhỏ xen kẽ kiểu hộp cơm Nhật, rất phổ biến ở landing page hiện đại. |
| **Stack (VStack / HStack)** | Xếp chồng các phần tử dọc/ngang với khoảng cách đều. |
| **Position: static / relative / absolute / fixed / sticky** | Cách định vị. Absolute: đặt theo tọa độ trong khung cha. Fixed: dính màn hình. Sticky: dính khi cuộn tới. |
| **Z-index** | Thứ tự lớp chồng lên nhau; số lớn nằm trên. |
| **Overlay** | Lớp phủ lên trên nội dung (nền mờ sau modal). |
| **Overflow (hidden / auto / scroll)** | Xử lý nội dung tràn khung: ẩn, hoặc hiện thanh cuộn. |
| **Scroll container** | Vùng có thanh cuộn riêng (ví dụ chỉ danh sách cuộn, header đứng yên). |
| **Full-width / Full-bleed** | Tràn hết chiều ngang màn hình. |
| **Full-height / 100vh** | Cao bằng màn hình. |
| **Above the fold** | Phần nhìn thấy ngay khi mở trang, chưa cần cuộn. |
| **Whitespace / Negative space** | Khoảng trắng; nhiều khoảng trắng giúp giao diện thoáng, sang. |
| **Alignment** | Căn lề thẳng hàng giữa các phần tử. |
| **Visual hierarchy** | Thứ bậc thị giác: cái quan trọng nhất phải to/đậm/nổi nhất. |

#### 3. Kích thước, khoảng cách & đơn vị

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Padding** | Khoảng cách bên trong, giữa viền và nội dung. |
| **Margin** | Khoảng cách bên ngoài, giữa phần tử với phần tử khác. |
| **Gap** | Khoảng cách giữa các phần tử con trong flex/grid. Dễ dùng hơn margin. |
| **Width / Height** | Chiều rộng / chiều cao. |
| **Min-width / Max-width** | Rộng tối thiểu / tối đa. Ví dụ max-width 640px cho form để không bị quá dài trên màn hình rộng. |
| **px** | Pixel, đơn vị cố định. |
| **rem / em** | Đơn vị tương đối theo cỡ chữ (1rem thường = 16px). Giúp co giãn theo cài đặt cỡ chữ của người dùng. |
| **% (phần trăm)** | Theo kích thước khung cha. |
| **vw / vh** | Theo % chiều rộng/cao màn hình (100vh = cao bằng màn hình). |
| **dvh** | Chiều cao màn hình "động", sửa lỗi 100vh bị thanh địa chỉ trình duyệt mobile che. |
| **fr** | Đơn vị phần chia trong Grid: "1fr 2fr" = cột sau rộng gấp đôi cột trước. |
| **Aspect ratio** | Tỉ lệ khung (16:9, 1:1, 4:3). Giữ ảnh/video đúng tỉ lệ. |
| **Box-sizing: border-box** | Tính cả padding và viền vào kích thước, giúp tính toán dễ hơn. |
| **Spacing scale** | Bộ khoảng cách chuẩn (4, 8, 12, 16, 24, 32px...) để giao diện đều đặn. |
| **Fit content / Auto** | Kích thước tự co theo nội dung. |
| **Fill / Stretch** | Kéo giãn lấp đầy khoảng trống còn lại (flex: 1). |

#### 4. Typography (chữ)

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Font family** | Phông chữ (Inter, Roboto, Be Vietnam Pro...). Nhớ chọn font hỗ trợ tiếng Việt. |
| **Google Fonts** | Thư viện font miễn phí phổ biến nhất. |
| **Font size** | Cỡ chữ. |
| **Font weight** | Độ đậm: 400 regular, 500 medium, 600 semibold, 700 bold. |
| **Line height** | Khoảng cách giữa các dòng; đoạn văn nên khoảng 1.5–1.7. |
| **Letter spacing (tracking)** | Khoảng cách giữa các chữ cái. |
| **Heading (H1–H6)** | Các cấp tiêu đề. Mỗi trang chỉ nên có 1 H1. |
| **Body text** | Chữ nội dung thường. |
| **Caption / Helper text** | Chữ nhỏ chú thích, ví dụ dòng gợi ý dưới ô input. |
| **Label** | Nhãn của ô nhập ("Email", "Mật khẩu"). |
| **Text align** | Căn chữ trái/giữa/phải/đều. |
| **Text transform (uppercase)** | Viết hoa toàn bộ, thường dùng cho nhãn nhỏ, nút. |
| **Truncate / Ellipsis** | Cắt chữ dài thành "...". |
| **Line clamp** | Giới hạn số dòng (ví dụ mô tả sản phẩm tối đa 2 dòng rồi "..."). |
| **Word break / Wrap** | Cách xuống dòng khi chữ quá dài (URL, mã dài). |
| **Type scale** | Bộ cỡ chữ chuẩn theo tỉ lệ (12, 14, 16, 20, 24, 32, 48...). |
| **Monospace** | Font đều độ rộng, dùng cho code, số liệu. |
| **Tabular numbers** | Số có độ rộng đều nhau, giúp cột số trong bảng thẳng hàng. |

#### 5. Màu sắc & style

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Primary color** | Màu thương hiệu chính, dùng cho nút chính, link. |
| **Secondary / Accent color** | Màu phụ / màu nhấn. |
| **Neutral / Gray scale** | Dải màu xám cho chữ, viền, nền. |
| **Semantic colors** | Màu theo ý nghĩa: success (xanh lá), error/danger (đỏ), warning (vàng), info (xanh dương). |
| **Foreground / Background** | Màu chữ / màu nền. |
| **Muted** | Màu nhạt, ít nổi bật (chữ phụ, nền phụ). |
| **HEX / RGB / HSL / OKLCH** | Các cách viết mã màu (#3B82F6, rgb(59,130,246)...). |
| **Opacity / Alpha** | Độ trong suốt. |
| **Contrast** | Độ tương phản chữ/nền; thấp quá sẽ khó đọc. |
| **Gradient (linear / radial)** | Chuyển màu thẳng / tỏa tròn. |
| **Mesh gradient** | Chuyển màu nhiều điểm loang mềm, hay dùng làm nền hero. |
| **Border** | Viền: độ dày, kiểu (solid, dashed nét đứt, dotted chấm), màu. |
| **Border radius** | Bo góc. Rounded-full = bo tròn hẳn (nút viên thuốc, avatar). |
| **Shadow / Drop shadow** | Đổ bóng; shadow-sm, md, lg để tạo độ nổi. |
| **Inner shadow (inset)** | Bóng đổ vào trong, tạo cảm giác lõm. |
| **Elevation** | Độ "nổi" của lớp; lớp càng cao bóng càng đậm. |
| **Divider / Separator** | Đường kẻ ngăn cách. |
| **Ring** | Viền ngoài không chiếm chỗ (Tailwind), hay dùng cho focus. |
| **Blur / Backdrop blur** | Làm mờ; backdrop blur làm mờ những gì nằm phía sau. |
| **Glassmorphism** | Phong cách kính mờ: nền trong suốt + blur + viền sáng nhẹ. |
| **Neumorphism** | Phong cách nổi mềm, bóng sáng và tối cùng màu nền. |
| **Flat design / Material design** | Phẳng tối giản / phong cách của Google với lớp và bóng. |
| **Minimalism** | Tối giản, nhiều khoảng trắng. |
| **Brutalism / Neo-brutalism** | Thô, viền đen dày, bóng cứng, màu rực. |
| **Dark mode / Light mode** | Giao diện tối / sáng; System = theo cài đặt máy. |
| **Theme / Theming** | Bộ màu, font, bo góc dùng chung, đổi được. |
| **Overlay / Scrim / Backdrop** | Lớp nền đen mờ phía sau modal. |
| **Filter (grayscale, brightness)** | Bộ lọc hình ảnh: trắng đen, tăng giảm sáng. |

#### 6. Hiệu ứng & animation

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Transition** | Chuyển đổi mượt giữa 2 trạng thái (màu, kích thước) khi hover/click. |
| **Animation / Keyframes** | Chuyển động nhiều bước, có thể lặp lại. |
| **Duration** | Thời lượng; UI thường 150–300ms. |
| **Delay** | Độ trễ trước khi chạy. |
| **Easing (ease, ease-in, ease-out, ease-in-out, linear)** | Kiểu tăng giảm tốc; ease-out cho cảm giác tự nhiên khi xuất hiện. |
| **Spring animation** | Chuyển động kiểu lò xo, có nảy nhẹ, cảm giác "vật lý". |
| **Fade in / Fade out** | Hiện/ẩn bằng độ mờ. |
| **Slide in / Slide up** | Trượt vào từ một hướng. |
| **Scale / Zoom** | Phóng to/thu nhỏ. |
| **Rotate / Flip** | Xoay / lật (card lật 2 mặt). |
| **Bounce** | Nảy. |
| **Shake / Wiggle** | Rung lắc, thường báo nhập sai. |
| **Pulse** | Nhấp nháy to nhỏ nhẹ, gây chú ý (chấm thông báo). |
| **Ripple** | Gợn sóng lan ra từ điểm bấm. |
| **Stagger** | Các phần tử xuất hiện lần lượt, cách nhau một chút. |
| **Shimmer** | Vệt sáng chạy ngang qua skeleton khi tải. |
| **Parallax** | Các lớp cuộn với tốc độ khác nhau tạo chiều sâu. |
| **Scroll-triggered animation / Reveal on scroll** | Cuộn tới đâu hiệu ứng chạy tới đó. |
| **Scroll-linked / Scrollytelling** | Hiệu ứng chạy theo % đã cuộn, kể chuyện bằng cuộn trang. |
| **Smooth scroll** | Cuộn mượt khi bấm link tới mục trong trang. |
| **Page transition** | Hiệu ứng khi chuyển trang. |
| **Layout animation** | Phần tử tự trượt mượt khi vị trí/kích thước thay đổi (xóa 1 item, các item khác dồn lên mượt). |
| **Shared element transition** | Một phần tử "bay" từ trang này sang trang kia (ảnh thumbnail phóng thành ảnh chi tiết). |
| **Micro-interaction** | Hiệu ứng nhỏ phản hồi hành động (tim đập khi like, nút chuyển thành dấu tích). |
| **Hover lift** | Card nâng lên nhẹ và bóng đậm hơn khi hover. |
| **Marquee** | Chữ/logo chạy ngang liên tục (dải logo đối tác). |
| **Typewriter effect** | Chữ hiện ra từng ký tự như đang gõ. |
| **Counter / Count-up** | Số chạy từ 0 lên giá trị thật. |
| **Confetti** | Pháo giấy khi hoàn thành việc gì đó. |
| **Lottie** | File animation JSON nhẹ, chạy mượt (icon động, minh họa động). |
| **Framer Motion / Motion, GSAP** | Thư viện animation phổ biến cho React / cho web nói chung. |
| **Reduced motion** | Tắt bớt chuyển động cho người dùng bật chế độ giảm chuyển động. |

#### 7. Điều hướng (Navigation)

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Navbar / Top bar / App bar** | Thanh điều hướng trên cùng. |
| **Sidebar / Side nav** | Menu dọc bên cạnh, phổ biến ở dashboard, admin. |
| **Collapsible sidebar** | Sidebar thu gọn chỉ còn icon. |
| **Bottom navigation / Tab bar** | Thanh điều hướng dưới đáy trên mobile. |
| **Hamburger menu** | Icon 3 gạch mở menu trên mobile. |
| **Mega menu** | Menu thả xuống lớn nhiều cột (trang thương mại điện tử). |
| **Dropdown menu** | Menu xổ xuống khi bấm/hover. |
| **Context menu** | Menu khi bấm chuột phải. |
| **Kebab menu (⋮) / Meatballs menu (⋯)** | Icon ba chấm dọc/ngang mở thêm hành động. |
| **Breadcrumb** | Đường dẫn vị trí: Trang chủ \> Danh mục \> Sản phẩm. |
| **Tabs** | Chuyển giữa các nội dung cùng cấp. |
| **Segmented control** | Nhóm nút dính liền chọn 1 (Ngày \ | Tuần \ | Tháng). |
| **Pagination** | Phân trang. |
| **Load more** | Nút "Xem thêm" tải thêm dữ liệu. |
| **Stepper / Wizard** | Đi qua nhiều bước tuần tự. |
| **Anchor link / Table of contents** | Link nhảy tới mục trong trang / mục lục. |
| **Scroll spy** | Mục lục tự đánh dấu mục đang đọc khi cuộn. |
| **Back to top** | Nút quay lên đầu trang. |
| **Active link / Active nav item** | Mục menu đang ở trang hiện tại, được tô nổi. |
| **Deep link** | Link dẫn thẳng tới một trạng thái cụ thể (tab, bộ lọc) trong app. |
| **Search bar** | Ô tìm kiếm. |
| **Command palette (Ctrl/⌘ + K)** | Hộp tìm và chạy lệnh nhanh. |

#### 8. Form & nhập liệu

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Form** | Biểu mẫu nhập dữ liệu. |
| **Input / Text field** | Ô nhập một dòng. |
| **Textarea** | Ô nhập nhiều dòng. |
| **Input types** | text, email, password, number, tel, url, date, search... giúp mobile hiện đúng bàn phím. |
| **Label** | Nhãn ô nhập. |
| **Floating label** | Nhãn nằm trong ô, bay lên trên khi bắt đầu gõ. |
| **Placeholder** | Chữ gợi ý mờ trong ô, biến mất khi gõ. |
| **Helper text / Hint** | Dòng hướng dẫn nhỏ dưới ô. |
| **Error message** | Thông báo lỗi dưới ô. |
| **Required field** | Trường bắt buộc (thường có dấu \*). |
| **Prefix / Suffix / Adornment** | Icon hoặc chữ gắn đầu/cuối ô (icon kính lúp, đơn vị "VNĐ"). |
| **Password toggle** | Icon con mắt hiện/ẩn mật khẩu. |
| **Password strength meter** | Thanh báo độ mạnh mật khẩu. |
| **Select / Dropdown** | Chọn 1 trong danh sách. |
| **Multi-select** | Chọn nhiều, thường hiện dạng chip. |
| **Combobox / Autocomplete** | Vừa gõ vừa gợi ý để chọn. |
| **Checkbox** | Ô tích chọn nhiều. |
| **Radio button / Radio group** | Chọn 1 trong nhóm. |
| **Toggle / Switch** | Công tắc bật/tắt. |
| **Slider / Range** | Thanh kéo chọn giá trị / khoảng giá. |
| **Date picker / Date range picker** | Chọn ngày / khoảng ngày. |
| **Time picker** | Chọn giờ. |
| **Color picker** | Chọn màu. |
| **File upload / Dropzone** | Tải file lên / vùng kéo thả file. |
| **OTP input / PIN input** | Các ô nhập mã xác thực từng ký tự. |
| **Input mask** | Tự định dạng khi gõ (số điện thoại, số thẻ, ngày tháng). |
| **Number input / Stepper (+ -)** | Ô số có nút tăng giảm. |
| **Rich text editor / WYSIWYG** | Ô soạn thảo có định dạng (đậm, nghiêng, chèn ảnh). |
| **Tag input** | Gõ rồi Enter để tạo tag. |
| **Rating** | Chọn số sao. |
| **Fieldset / Form group** | Nhóm các trường liên quan. |
| **Inline form** | Form nằm trên một hàng (ô email + nút Đăng ký). |
| **Multi-step form** | Form chia nhiều bước. |
| **Validation** | Kiểm tra dữ liệu hợp lệ. |
| **Client-side / Server-side validation** | Kiểm tra ở trình duyệt / ở server. Nên có cả hai. |
| **Real-time / Inline validation** | Báo lỗi ngay khi gõ hoặc khi rời ô (on blur). |
| **Schema validation (Zod, Yup)** | Định nghĩa luật dữ liệu một chỗ rồi dùng để kiểm tra. |
| **Controlled / Uncontrolled input** | Ô nhập do state quản lý / do DOM tự quản lý. |
| **React Hook Form** | Thư viện quản lý form phổ biến trong React. |
| **Submit / Reset** | Gửi form / xóa trắng form. |
| **Dirty / Touched / Pristine** | Đã sửa / đã chạm vào / chưa đụng tới. Dùng để quyết định khi nào hiện lỗi hoặc cảnh báo chưa lưu. |
| **Autofocus** | Tự đặt con trỏ vào ô khi mở trang. |
| **Autofill / Autocomplete (trình duyệt)** | Trình duyệt tự điền tên, email, mật khẩu đã lưu. |
| **Unsaved changes warning** | Cảnh báo khi rời trang mà chưa lưu. |

#### 9. Thông báo & phản hồi (Feedback)

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Toast / Snackbar** | Thông báo nhỏ góc màn hình, tự tắt sau vài giây ("Đã lưu thay đổi"). |
| **Alert / Callout** | Khung thông báo nằm trong trang (info, success, warning, error). |
| **Banner** | Thanh thông báo ngang đầu trang (khuyến mãi, bảo trì). |
| **Notification center** | Danh sách thông báo (icon chuông + số đếm). |
| **Badge (số đếm)** | Chấm đỏ hoặc số trên icon. |
| **Confirm dialog** | Hộp hỏi xác nhận trước thao tác quan trọng. |
| **Destructive action** | Hành động nguy hiểm (xóa), thường nút đỏ, cần xác nhận. |
| **Spinner / Loader** | Vòng xoay đang tải. |
| **Progress bar / Progress circle** | Thanh/vòng tiến độ có %. |
| **Indeterminate progress** | Thanh tải chạy liên tục khi không biết bao lâu. |
| **Top loading bar** | Thanh tải mỏng trên đỉnh trang khi chuyển trang (kiểu YouTube). |
| **Skeleton loader** | Khung xám giả hình nội dung trong lúc tải. |
| **Placeholder** | Nội dung tạm thời. |
| **Empty state** | Giao diện khi không có dữ liệu. |
| **Zero state / First-run** | Lần đầu dùng, chưa có gì, kèm hướng dẫn bắt đầu. |
| **No results** | Tìm kiếm/lọc không ra kết quả. |
| **Error page (404, 500)** | Trang không tồn tại / lỗi server. |
| **Offline state** | Báo mất kết nối mạng. |
| **Retry** | Nút thử lại khi lỗi. |
| **Inline feedback** | Phản hồi ngay tại chỗ (nút đổi thành "Đã sao chép ✓"). |

#### 10. Lớp nổi (Overlays)

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Modal / Dialog** | Hộp thoại giữa màn hình, chặn tương tác phía sau. |
| **Non-modal dialog** | Hộp thoại không chặn phía sau. |
| **Alert dialog** | Modal bắt buộc trả lời (Có/Không). |
| **Drawer / Sheet / Side panel** | Panel trượt từ cạnh (phải, trái, dưới). |
| **Bottom sheet** | Panel trượt từ dưới lên, rất phổ biến trên mobile. |
| **Popover** | Khung nổi gắn với một nút, mở khi bấm. |
| **Tooltip** | Chú thích nhỏ khi hover/focus, chỉ chứa chữ ngắn. |
| **Hover card** | Card xem trước khi hover (hover vào tên người hiện thông tin). |
| **Dropdown** | Danh sách xổ xuống. |
| **Lightbox** | Xem ảnh phóng to trên nền tối, có nút qua lại. |
| **Fullscreen overlay** | Lớp phủ toàn màn hình (menu mobile, tìm kiếm). |
| **Backdrop** | Nền mờ phía sau modal; bấm vào thường để đóng. |
| **Close on outside click / Escape** | Đóng khi bấm ra ngoài / nhấn phím Esc. |
| **Focus trap** | Giữ phím Tab chỉ chạy trong modal. |
| **Scroll lock** | Khóa cuộn trang nền khi modal mở. |
| **Portal** | Kỹ thuật render modal ra ngoài cùng trang để không bị khung cha cắt hoặc z-index sai. |
| **Placement** | Vị trí hiện popover/tooltip (top, bottom, left, right, auto). |
| **Cookie consent banner** | Thanh hỏi đồng ý cookie. |

#### 11. Hiển thị dữ liệu & nội dung

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Card** | Khối nội dung đóng gói (ảnh + tiêu đề + mô tả + nút). |
| **List / List item** | Danh sách dọc. |
| **Grid view / List view** | Xem dạng lưới / dạng danh sách, thường có nút chuyển. |
| **Avatar / Avatar group** | Ảnh đại diện / nhiều avatar chồng lên nhau (+3). |
| **Badge / Tag / Chip / Pill** | Nhãn nhỏ thể hiện trạng thái, danh mục. |
| **Status indicator / Dot** | Chấm màu trạng thái (online xanh, offline xám). |
| **Stat card / KPI card** | Ô hiển thị con số chính (Doanh thu, +12% so với tháng trước). |
| **Chart / Graph** | Biểu đồ: line (đường), bar (cột), pie/donut (tròn), area (vùng), scatter (phân tán). |
| **Sparkline** | Biểu đồ đường mini, không trục. |
| **Heatmap** | Bản đồ nhiệt (kiểu lịch đóng góp GitHub). |
| **Legend / Axis / Tooltip (biểu đồ)** | Chú giải / trục / ô số liệu khi hover lên biểu đồ. |
| **Recharts, Chart.js, ECharts** | Thư viện biểu đồ phổ biến. |
| **Timeline** | Dòng thời gian các sự kiện. |
| **Activity feed** | Danh sách hoạt động gần đây. |
| **Tree view** | Cây thư mục lồng nhau. |
| **Kanban board** | Bảng cột kéo thả công việc (To do, Doing, Done). |
| **Calendar view** | Xem dạng lịch tháng/tuần/ngày. |
| **Gallery** | Lưới ảnh. |
| **Carousel / Slider** | Trượt ngang qua các ảnh/card, có nút mũi tên và chấm (dots). |
| **Accordion** | Danh sách mục bấm để mở/đóng (FAQ). |
| **Description list / Key-value list** | Danh sách nhãn: giá trị (Tên: ..., Email: ...). |
| **Code block** | Khung hiển thị code có tô màu cú pháp và nút copy. |
| **Markdown rendering** | Hiển thị nội dung viết bằng Markdown. |
| **Diff view** | So sánh 2 phiên bản (thêm xanh, xóa đỏ). |
| **Rating stars** | Hiển thị số sao đánh giá. |
| **Price tag / Pricing card** | Hiển thị giá / thẻ gói giá. |
| **Comparison table** | Bảng so sánh tính năng các gói. |
| **Map / Map pin** | Bản đồ / ghim vị trí. |
| **QR code** | Mã QR. |

#### 12. Table chuyên sâu

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Table header (thead) / Body / Footer** | Phần tiêu đề / thân / chân bảng (chân hay dùng cho dòng tổng). |
| **Cell / Row / Column** | Ô / hàng / cột. |
| **Row hover** | Đổi nền hàng khi rê chuột. |
| **Striped / Zebra rows** | Hàng xen kẽ màu. |
| **Bordered / Borderless** | Có kẻ ô / không kẻ ô. |
| **Sticky header** | Header dính khi cuộn dọc. |
| **Sticky / Pinned / Frozen column** | Cột ghim cố định khi cuộn ngang (thường cột tên và cột hành động). |
| **Horizontal scroll** | Cuộn ngang khi bảng rộng. |
| **Sorting (asc / desc)** | Sắp xếp tăng/giảm, icon mũi tên ở tiêu đề cột. |
| **Multi-sort** | Sắp xếp theo nhiều cột. |
| **Column filter / Faceted filter** | Lọc theo từng cột / lọc theo nhiều tiêu chí dạng chip. |
| **Global search** | Ô tìm kiếm trên toàn bảng. |
| **Pagination (page size, page number)** | Phân trang, chọn số dòng/trang. |
| **Client-side / Server-side pagination** | Phân trang ở trình duyệt / gọi server lấy từng trang (cần khi dữ liệu lớn). |
| **Cursor-based pagination** | Phân trang theo con trỏ "tải tiếp", dùng cho infinite scroll. |
| **Infinite scroll** | Cuộn tự tải thêm. |
| **Virtualized table / Virtual scroll** | Chỉ render các hàng đang thấy, giúp bảng hàng nghìn dòng vẫn mượt. |
| **Row selection / Select all** | Chọn hàng / chọn tất cả. |
| **Bulk actions bar** | Thanh hành động hiện ra khi đã chọn hàng (Xóa 5 mục, Xuất file). |
| **Row actions** | Nút hành động trên mỗi hàng (sửa, xóa, menu ⋯). |
| **Expandable / Collapsible row** | Hàng mở rộng xem chi tiết bên dưới. |
| **Nested / Tree table** | Bảng có hàng con lồng nhau. |
| **Grouped rows** | Nhóm hàng theo một giá trị (theo tháng, theo trạng thái). |
| **Inline editing / Editable cell** | Sửa trực tiếp trong ô. |
| **Column resizing** | Kéo đổi độ rộng cột. |
| **Column reordering** | Kéo đổi thứ tự cột. |
| **Column visibility toggle** | Ẩn/hiện cột. |
| **Row reordering (drag handle)** | Kéo đổi thứ tự hàng. |
| **Density (compact / comfortable)** | Độ dày hàng. |
| **Cell alignment** | Chữ căn trái, số căn phải. |
| **Truncated cell + tooltip** | Ô cắt chữ, hover để xem đủ. |
| **Empty / Loading / Error row** | Hàng hiển thị khi trống / đang tải / lỗi. |
| **Export (CSV, Excel)** | Xuất dữ liệu ra file. |
| **Responsive table → card list** | Trên mobile, mỗi hàng biến thành một card. |
| **Data grid** | Bảng nâng cao kiểu Excel (AG Grid, MUI DataGrid). |
| **TanStack Table** | Thư viện logic bảng phổ biến (sort, filter, pagination), tự thiết kế giao diện. |

#### 13. Hình ảnh, icon & media

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Image / Thumbnail** | Ảnh / ảnh thu nhỏ. |
| **Object-fit: cover / contain** | Cover: ảnh lấp đầy khung, cắt phần thừa. Contain: hiện đủ ảnh, có thể dư khoảng trống. |
| **Object-position** | Chọn phần nào của ảnh được giữ lại khi cắt. |
| **Lazy loading** | Chỉ tải ảnh khi sắp cuộn tới. |
| **Placeholder / Blur placeholder (blurhash)** | Ảnh mờ tạm trong lúc tải ảnh thật. |
| **Fallback image** | Ảnh thay thế khi ảnh lỗi. |
| **Responsive images (srcset)** | Trình duyệt tự chọn kích cỡ ảnh phù hợp màn hình. |
| **WebP / AVIF** | Định dạng ảnh nhẹ hiện đại. |
| **SVG** | Ảnh vector, phóng to không vỡ; dùng cho icon, logo. |
| **Icon / Icon set** | Biểu tượng; bộ phổ biến: Lucide, Heroicons, Material Icons, Font Awesome. |
| **Icon button** | Nút chỉ có icon (cần có nhãn ẩn cho trình đọc màn hình). |
| **Favicon** | Icon nhỏ trên tab trình duyệt. |
| **Logo** | Biểu trưng thương hiệu. |
| **Illustration** | Hình minh họa (thường dùng cho empty state, hero). |
| **Background image / Pattern** | Ảnh nền / họa tiết nền. |
| **Video player / Embed** | Trình phát video / nhúng (YouTube). |
| **Autoplay, muted, loop** | Tự phát, tắt tiếng, lặp lại (video nền). |
| **Image cropper** | Công cụ cắt ảnh (khi upload avatar). |
| **Zoom on hover** | Phóng ảnh khi rê chuột (ảnh sản phẩm). |
| **OG image** | Ảnh xem trước khi chia sẻ link lên Facebook, Zalo. |

#### 14. Responsive & thiết bị

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Responsive design** | Giao diện tự thích ứng mọi kích thước màn hình. |
| **Adaptive design** | Thiết kế riêng cho từng loại thiết bị. |
| **Breakpoint** | Mốc chiều rộng đổi layout. Tailwind: sm 640, md 768, lg 1024, xl 1280, 2xl 1536px. |
| **Mobile-first** | Viết cho mobile trước rồi mở rộng lên màn lớn. |
| **Media query** | Điều kiện CSS theo kích thước màn hình. |
| **Container query** | Đổi giao diện theo kích thước khung cha thay vì màn hình. |
| **Viewport** | Vùng hiển thị của trình duyệt. |
| **Fluid layout / Fluid typography** | Kích thước co giãn liên tục theo màn hình (clamp). |
| **Stack on mobile** | Trên mobile các cột xếp chồng dọc. |
| **Hide on mobile / Show on desktop** | Ẩn hiện phần tử theo thiết bị. |
| **Touch target** | Vùng chạm đủ lớn (tối thiểu khoảng 44×44px). |
| **Swipe / Pinch to zoom / Long press** | Vuốt / chụm để phóng to / nhấn giữ. |
| **Pull to refresh** | Kéo xuống để tải lại. |
| **Safe area** | Vùng an toàn tránh tai thỏ, thanh home của iPhone. |
| **Orientation (portrait / landscape)** | Màn hình dọc / ngang. |
| **Retina / High DPI** | Màn hình mật độ điểm ảnh cao, cần ảnh 2x. |
| **PWA (Progressive Web App)** | Web cài được lên màn hình chính như app, chạy được offline. |
| **Cross-browser** | Chạy đúng trên Chrome, Safari, Firefox, Edge. |

#### 15. Mẫu UX thường gặp (UX patterns)

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Onboarding** | Hướng dẫn người dùng mới (tour, checklist, tooltip chỉ dẫn). |
| **Product tour / Coachmark** | Các bước tooltip chỉ vào từng tính năng. |
| **Wizard** | Quy trình nhiều bước có nút Tiếp/Quay lại. |
| **Progressive disclosure** | Chỉ hiện phần nâng cao khi cần ("Tùy chọn nâng cao ▾"). |
| **Search-as-you-type** | Kết quả hiện ngay khi gõ. |
| **Autocomplete / Typeahead / Suggestions** | Gợi ý khi gõ. |
| **Recent searches** | Lịch sử tìm kiếm gần đây. |
| **Filter + Sort bar** | Thanh lọc và sắp xếp. |
| **Faceted search** | Lọc theo nhiều tiêu chí cùng lúc (giá, màu, size). |
| **Debounce** | Chờ người dùng ngừng thao tác một khoảng (300ms) rồi mới chạy (dùng cho ô tìm kiếm). |
| **Throttle** | Giới hạn tần suất chạy (tối đa 1 lần mỗi 100ms), dùng cho sự kiện cuộn, resize. |
| **Optimistic UI / Optimistic update** | Cập nhật giao diện ngay, gọi server sau, lỗi thì hoàn tác. |
| **Undo / Redo** | Hoàn tác / làm lại. |
| **Soft delete + Undo toast** | Xóa xong hiện toast "Đã xóa · Hoàn tác". |
| **Autosave** | Tự động lưu, hiện "Đã lưu lúc 10:32". |
| **Drag and drop** | Kéo thả (sắp xếp, upload, kanban). |
| **Sortable list** | Danh sách kéo đổi thứ tự. |
| **Copy to clipboard** | Nút sao chép. |
| **Share** | Chia sẻ (Web Share API trên mobile). |
| **Keyboard shortcuts** | Phím tắt. |
| **Hotkey hint** | Gợi ý phím tắt cạnh nút (⌘K). |
| **Favorite / Bookmark / Pin** | Yêu thích / lưu / ghim. |
| **Like / Reaction** | Thích / biểu cảm. |
| **Infinite scroll vs Pagination vs Load more** | Ba cách tải danh sách dài. |
| **Pull to refresh** | Kéo để làm mới. |
| **Real-time updates** | Dữ liệu tự cập nhật không cần tải lại (chat, thông báo). |
| **Presence indicator** | Ai đang online / đang xem. |
| **Typing indicator** | "Đang soạn tin...". |
| **Read receipt** | Đã xem / đã nhận. |
| **Inline editing** | Bấm vào chữ để sửa tại chỗ. |
| **Preview** | Xem trước trước khi lưu/đăng. |
| **Empty, loading, error, success (4 trạng thái)** | Mọi màn hình lấy dữ liệu nên thiết kế đủ 4 trạng thái này. |
| **Feature flag** | Bật/tắt tính năng mà không cần sửa code. |
| **A/B testing** | Thử 2 phiên bản để xem bản nào hiệu quả hơn. |

#### 16. Khả năng truy cập (Accessibility – a11y)

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **a11y** | Viết tắt của accessibility: thiết kế để ai cũng dùng được, kể cả người khiếm thị, dùng bàn phím. |
| **Semantic HTML** | Dùng đúng thẻ (button, nav, main, header, h1...) thay vì div cho mọi thứ. |
| **ARIA attributes** | Thuộc tính bổ sung nghĩa cho trình đọc màn hình (aria-label, aria-expanded, role). |
| **aria-label** | Nhãn ẩn, ví dụ cho nút chỉ có icon. |
| **Alt text** | Mô tả ảnh cho người không nhìn thấy. |
| **Screen reader** | Trình đọc màn hình (VoiceOver, NVDA). |
| **Keyboard navigation** | Dùng được toàn bộ bằng Tab, Enter, Esc, phím mũi tên. |
| **Tab order** | Thứ tự di chuyển khi nhấn Tab. |
| **Skip link** | Link "Bỏ qua tới nội dung chính" ở đầu trang. |
| **Color contrast (WCAG AA/AAA)** | Tiêu chuẩn độ tương phản (chữ thường tối thiểu 4.5:1). |
| **Don't rely on color alone** | Không chỉ dùng màu để truyền thông tin, thêm icon hoặc chữ. |
| **Visually hidden / sr-only** | Ẩn với mắt nhưng trình đọc màn hình vẫn đọc. |
| **Live region** | Vùng thông báo thay đổi cho trình đọc màn hình (toast, lỗi). |
| **WCAG** | Bộ tiêu chuẩn quốc tế về khả năng truy cập web. |

#### 17. Trang & khối nội dung thường gặp

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Landing page** | Trang giới thiệu sản phẩm, mục tiêu chuyển đổi (đăng ký, mua). |
| **Hero section** | Khối đầu trang: tiêu đề lớn, mô tả, nút CTA, ảnh. |
| **CTA (Call to Action)** | Nút/khối kêu gọi hành động chính. |
| **Feature section / Feature grid** | Khối giới thiệu tính năng (icon + tiêu đề + mô tả). |
| **Social proof / Logo cloud** | Dải logo khách hàng, đối tác. |
| **Testimonials** | Lời nhận xét của khách hàng. |
| **Pricing section / Pricing table** | Bảng giá các gói (thường có gói "Phổ biến nhất" nổi bật). |
| **Monthly / Yearly toggle** | Công tắc giá theo tháng/năm. |
| **FAQ** | Câu hỏi thường gặp, thường dạng accordion. |
| **Newsletter signup** | Ô đăng ký nhận email. |
| **Footer** | Chân trang: link, mạng xã hội, bản quyền. |
| **Dashboard** | Trang tổng quan: số liệu, biểu đồ, bảng. |
| **Admin panel / Back office** | Trang quản trị. |
| **CRUD** | Create, Read, Update, Delete: 4 thao tác cơ bản với dữ liệu. |
| **List page / Detail page** | Trang danh sách / trang chi tiết. |
| **Master–detail** | Danh sách bên trái, chi tiết bên phải. |
| **Auth pages** | Đăng nhập, đăng ký, quên mật khẩu, đặt lại mật khẩu, xác thực email. |
| **Social login / OAuth** | Đăng nhập bằng Google, Facebook, GitHub. |
| **Settings page** | Trang cài đặt, thường chia tab (Tài khoản, Bảo mật, Thông báo). |
| **Profile page** | Trang hồ sơ. |
| **Checkout** | Thanh toán: giỏ hàng → thông tin → thanh toán → xác nhận. |
| **Cart / Mini cart** | Giỏ hàng / giỏ hàng thu nhỏ trượt ra. |
| **Product listing (PLP) / Product detail (PDP)** | Trang danh sách / chi tiết sản phẩm. |
| **Blog / Article page** | Trang bài viết. |
| **Docs page** | Trang tài liệu: sidebar mục lục + nội dung + mục lục bên phải. |
| **Chat interface** | Giao diện chat: danh sách tin nhắn + ô nhập. |
| **404 / Not found page** | Trang không tìm thấy. |
| **Maintenance page / Coming soon** | Trang bảo trì / sắp ra mắt. |
| **Waitlist page** | Trang đăng ký chờ. |

#### 18. Khái niệm code React & component

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Component** | Một mảnh giao diện tái sử dụng được (Button, Card, Navbar). |
| **Props** | Dữ liệu truyền từ component cha xuống con. |
| **State** | Dữ liệu nội bộ thay đổi được của component; đổi state → giao diện cập nhật. |
| **Hook (useState, useEffect, useMemo, useRef...)** | Các hàm đặc biệt của React để dùng state, hiệu ứng phụ, ghi nhớ giá trị... |
| **Custom hook** | Hook tự viết để tái sử dụng logic (useDebounce, useFetch). |
| **Re-render** | Component vẽ lại khi state/props thay đổi. |
| **JSX / TSX** | Cú pháp viết HTML trong JavaScript / TypeScript. |
| **Children** | Nội dung lồng bên trong component. |
| **Conditional rendering** | Hiện/ẩn theo điều kiện. |
| **List rendering + key** | Render danh sách; mỗi item cần key duy nhất. |
| **Event handler (onClick, onChange, onSubmit)** | Hàm xử lý sự kiện. |
| **Lifting state up** | Đưa state lên component cha để nhiều con dùng chung. |
| **Prop drilling** | Truyền props qua nhiều tầng, nên thay bằng context/store. |
| **Context** | Chia sẻ dữ liệu toàn cây component (theme, user đang đăng nhập). |
| **Global state / Store** | Kho dữ liệu chung toàn app: Zustand, Redux Toolkit, Jotai. |
| **Side effect** | Việc ngoài render: gọi API, đặt timer, đăng ký sự kiện. |
| **Memoization (memo, useMemo, useCallback)** | Ghi nhớ kết quả để tránh tính toán/render lại không cần thiết. |
| **Ref** | Tham chiếu tới phần tử DOM (để focus, đo kích thước, cuộn tới). |
| **Composition** | Ghép component nhỏ thành component lớn. |
| **Compound component** | Bộ component đi cùng nhau (Tabs, Tabs.List, Tabs.Panel). |
| **Variant** | Biến thể của component (Button variant: primary, outline, ghost; size: sm, md, lg). |
| **Reusable / Shared component** | Component dùng lại ở nhiều nơi. |
| **Headless component** | Component chỉ có logic, không có style (Radix, Headless UI). |
| **Server Component / Client Component** | Trong Next.js: chạy ở server / chạy ở trình duyệt ("use client"). |
| **Vue, Svelte, Angular** | Các framework khác ngoài React. |
| **TypeScript / Type / Interface** | JavaScript có kiểu dữ liệu, giúp bắt lỗi sớm. |

#### 19. Dữ liệu & API

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **API** | Cổng để front-end lấy/gửi dữ liệu với server. |
| **REST API / Endpoint** | Kiểu API phổ biến / một địa chỉ API cụ thể (/api/users). |
| **HTTP methods: GET, POST, PUT, PATCH, DELETE** | Lấy, tạo, thay thế, sửa một phần, xóa. |
| **Status code** | 200 OK, 201 Created, 400 Bad Request, 401 chưa đăng nhập, 403 không có quyền, 404 không tìm thấy, 500 lỗi server. |
| **Request / Response** | Yêu cầu gửi đi / phản hồi nhận về. |
| **JSON** | Định dạng dữ liệu phổ biến. |
| **Payload / Body** | Dữ liệu gửi kèm request. |
| **Query params** | Tham số trên URL (?page=2&sort=price). |
| **Headers** | Thông tin kèm request (Authorization, Content-Type). |
| **fetch / Axios** | Cách gọi API trong JavaScript. |
| **async / await / Promise** | Cú pháp xử lý tác vụ bất đồng bộ (chờ API trả về). |
| **Loading / Error / Data states** | Ba trạng thái khi gọi API, cần xử lý đủ cả ba. |
| **TanStack Query (React Query) / SWR** | Thư viện gọi API có cache, tự refetch, retry. |
| **Cache / Invalidate** | Lưu tạm dữ liệu / đánh dấu cũ để tải lại. |
| **Refetch / Revalidate** | Tải lại dữ liệu. |
| **Polling** | Gọi API định kỳ (mỗi 5 giây). |
| **WebSocket / Server-Sent Events** | Kết nối thời gian thực từ server đẩy về. |
| **Streaming** | Dữ liệu trả về từng phần (như chat AI hiện chữ dần). |
| **GraphQL** | Kiểu API cho phép lấy đúng trường cần. |
| **tRPC / Server Actions** | Gọi hàm server trực tiếp từ front-end (Next.js). |
| **Mock data / Fake API** | Dữ liệu giả để dựng giao diện trước khi có backend. |
| **Seed data** | Dữ liệu mẫu nạp sẵn vào database. |
| **CORS** | Lỗi/chính sách chặn gọi API từ domain khác. |
| **Authentication / Authorization** | Xác thực (bạn là ai) / phân quyền (được làm gì). |
| **Token / JWT / Session / Cookie** | Các cách lưu trạng thái đăng nhập. |
| **Protected route** | Trang chỉ vào được khi đã đăng nhập. |
| **Role-based access (RBAC)** | Phân quyền theo vai trò (admin, editor, viewer). |
| **localStorage / sessionStorage** | Lưu dữ liệu nhỏ trên trình duyệt. |
| **Environment variables (.env)** | Biến cấu hình bí mật (API key), không đưa lên Git. |
| **BaaS: Supabase, Firebase** | Backend dựng sẵn (database, auth, storage), rất hợp vibe code. |
| **ORM: Prisma, Drizzle** | Thư viện làm việc với database bằng code. |

#### 20. Routing & cách render trang

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Route / Routing** | Đường dẫn trang và cách chuyển giữa các trang. |
| **Dynamic route** | Route có tham số (/products/\[id\]). |
| **Nested route / Layout route** | Route lồng nhau dùng chung layout (sidebar giữ nguyên, nội dung đổi). |
| **Redirect** | Tự chuyển hướng sang trang khác. |
| **Middleware** | Code chạy trước khi vào trang (kiểm tra đăng nhập). |
| **Link / Navigate** | Chuyển trang không tải lại toàn bộ. |
| **URL state / Search params** | Lưu bộ lọc, trang, tab lên URL để chia sẻ/tải lại vẫn giữ. |
| **SPA (Single Page App)** | Ứng dụng 1 trang, chuyển trang không tải lại. |
| **CSR (Client-Side Rendering)** | Trình duyệt tự dựng giao diện. |
| **SSR (Server-Side Rendering)** | Server dựng HTML sẵn mỗi lần truy cập, tốt cho SEO. |
| **SSG (Static Site Generation)** | Dựng sẵn HTML lúc build, cực nhanh. |
| **ISR** | SSG có tự cập nhật định kỳ. |
| **Hydration** | Gắn tương tác JavaScript vào HTML server gửi về. |
| **Next.js App Router** | Hệ routing theo thư mục app/ của Next.js. |
| **React Router** | Thư viện routing cho React thuần. |
| **SEO** | Tối ưu tìm kiếm: title, meta description, heading, sitemap. |
| **Meta tags / Open Graph** | Thông tin trang cho Google và mạng xã hội. |

#### 21. Công cụ styling & thư viện UI

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **CSS** | Ngôn ngữ định dạng giao diện. |
| **Tailwind CSS** | Viết style bằng class tiện ích (p-4, text-lg, bg-blue-500). Rất phổ biến khi vibe code. |
| **Utility class** | Class nhỏ làm đúng 1 việc. |
| **CSS Modules** | File CSS riêng cho từng component, không đụng nhau. |
| **CSS-in-JS (styled-components, Emotion)** | Viết CSS trong file JavaScript. |
| **Sass / SCSS** | CSS mở rộng có biến, lồng nhau. |
| **CSS variables (custom properties)** | Biến CSS (--primary-color). |
| **Design tokens** | Các giá trị thiết kế chuẩn (màu, cỡ chữ, khoảng cách) đặt tên để dùng lại. |
| **Design system** | Bộ quy chuẩn thiết kế + thư viện component dùng chung. |
| **UI kit / Component library** | Bộ component dựng sẵn. |
| **shadcn/ui** | Bộ component copy vào dự án, dựa trên Radix + Tailwind; rất phổ biến. |
| **Radix UI / Headless UI** | Component không style, chuẩn accessibility. |
| **MUI, Ant Design, Chakra UI, Mantine** | Thư viện component đầy đủ style. |
| **DaisyUI, Flowbite** | Bộ component cho Tailwind. |
| **Global styles / Reset / Normalize** | Style chung toàn trang / xóa style mặc định trình duyệt. |
| **Class merging (cn, clsx, tailwind-merge)** | Gộp class có điều kiện, tránh xung đột. |
| **Pseudo-class (:hover, :focus, :first-child)** | Chọn phần tử theo trạng thái/vị trí. |
| **Pseudo-element (::before, ::after)** | Tạo phần tử trang trí bằng CSS. |
| **Specificity / !important** | Độ ưu tiên của CSS / ép ưu tiên (hạn chế dùng). |
| **Figma** | Công cụ thiết kế giao diện; dev đọc file Figma để code. |

#### 22. Công cụ, build & deploy

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Node.js** | Môi trường chạy JavaScript ngoài trình duyệt. |
| **npm / pnpm / yarn / bun** | Trình quản lý package. |
| **Package / Dependency** | Thư viện cài thêm. |
| **package.json** | File khai báo dự án và các thư viện. |
| **Vite** | Công cụ tạo và chạy dự án front-end rất nhanh. |
| **Dev server / localhost** | Chạy thử dự án trên máy (localhost:3000). |
| **Hot reload / HMR** | Sửa code là giao diện tự cập nhật. |
| **Build / Bundle** | Đóng gói code để đưa lên mạng. |
| **Production / Development / Staging** | Môi trường chạy thật / phát triển / thử nghiệm. |
| **Linter (ESLint)** | Công cụ bắt lỗi và quy tắc code. |
| **Formatter (Prettier)** | Tự định dạng code cho đẹp, thống nhất. |
| **Git / Commit / Branch / Pull request** | Quản lý phiên bản code. |
| **GitHub** | Nơi lưu trữ code. |
| **Deploy** | Đưa web lên mạng. |
| **Vercel / Netlify / Cloudflare Pages** | Dịch vụ deploy front-end phổ biến. |
| **Domain / DNS / SSL (HTTPS)** | Tên miền / cấu hình trỏ tên miền / chứng chỉ bảo mật. |
| **CI/CD** | Tự động kiểm tra và deploy khi đẩy code. |
| **Monorepo** | Nhiều dự án chung một repo. |
| **Boilerplate / Starter / Template** | Bộ khung dự án dựng sẵn. |
| **Scaffold** | Tạo nhanh khung file/thư mục. |
| **Refactor** | Sắp xếp lại code cho gọn mà không đổi chức năng. |
| **Testing: Unit, E2E (Vitest, Jest, Playwright)** | Kiểm thử từng hàm / kiểm thử toàn luồng như người dùng thật. |
| **Storybook** | Công cụ xem và thử từng component riêng lẻ. |

#### 23. Hiệu năng (Performance)

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **Performance** | Tốc độ tải và độ mượt của web. |
| **Lazy loading** | Chỉ tải khi cần. |
| **Code splitting** | Chia nhỏ code, trang nào tải phần của trang đó. |
| **Bundle size** | Dung lượng code tải về; càng nhỏ càng nhanh. |
| **Tree shaking** | Loại bỏ code không dùng khi build. |
| **Virtualization / Windowing** | Chỉ render phần đang thấy của danh sách dài. |
| **Prefetch / Preload** | Tải trước tài nguyên sắp cần. |
| **CDN** | Mạng máy chủ phân phối file gần người dùng. |
| **Image optimization** | Nén, đổi định dạng, đúng kích thước ảnh (next/image). |
| **Lighthouse / PageSpeed Insights** | Công cụ chấm điểm hiệu năng của Google. |
| **Core Web Vitals: LCP, INP, CLS** | Chỉ số chính: tốc độ hiện nội dung lớn nhất, độ phản hồi khi bấm, độ xô lệch bố cục. |
| **FCP / TTFB** | Thời gian hiện nội dung đầu tiên / thời gian server phản hồi byte đầu. |
| **Layout shift** | Bố cục bị xô lệch khi tải (ảnh chưa có kích thước, font đổi). |
| **Jank** | Giật, khựng khi cuộn hoặc animation. |
| **60fps** | Độ mượt chuẩn của chuyển động. |
| **Memory leak** | Rò rỉ bộ nhớ, web càng dùng càng chậm. |

#### 24. Debug & lỗi giao diện thường gặp

| **Thuật ngữ** | **Ý nghĩa / khi nào dùng** |
| --- | --- |
| **DevTools (F12)** | Công cụ dev của trình duyệt. |
| **Inspect element** | Soi phần tử, xem HTML/CSS của nó. |
| **Console / console.log** | Nơi xem log và lỗi JavaScript. |
| **Network tab** | Xem các request API: status, thời gian, dữ liệu trả về. |
| **Responsive mode / Device toolbar** | Giả lập màn hình điện thoại trong DevTools. |
| **React DevTools** | Xem cây component, props, state. |
| **Stack trace** | Chuỗi dòng code dẫn tới lỗi, nên copy toàn bộ khi gửi AI. |
| **Error boundary** | Bắt lỗi component, hiện giao diện dự phòng thay vì trắng trang. |
| **White screen / Blank page** | Trang trắng, thường do lỗi JavaScript. |
| **Hydration mismatch / Hydration error** | HTML từ server khác với trình duyệt dựng ra (hay gặp với Next.js). |
| **undefined / null error** | Truy cập dữ liệu chưa có ("Cannot read properties of undefined"). |
| **Infinite loop / Infinite re-render** | Lặp vô hạn, thường do useEffect sai dependency. |
| **Race condition** | Nhiều request trả về sai thứ tự, hiển thị dữ liệu cũ. |
| **Stale state / Stale data** | Dữ liệu cũ chưa được cập nhật. |
| **Overflow bug / Horizontal scroll bug** | Phần tử tràn ra làm trang bị cuộn ngang trên mobile. |
| **Z-index bug / Stacking context** | Dropdown, modal bị phần tử khác đè lên. |
| **Clipped dropdown** | Dropdown bị khung cha (overflow hidden) cắt mất. |
| **Flicker / Flash** | Nháy giao diện khi tải hoặc đổi trạng thái. |
| **FOUC** | Trang hiện chưa có style trong tích tắc. |
| **Dark mode flash** | Nháy nền trắng trước khi chuyển sang dark mode. |
| **Misalignment** | Lệch hàng, không thẳng nhau. |
| **Text overflow** | Chữ dài phá vỡ layout. |
| **Double submit** | Bấm gửi 2 lần do không khóa nút khi đang gửi. |
| **Memory / Event listener leak** | Không gỡ sự kiện khi component bị hủy. |
| **Regression** | Sửa chỗ này làm hỏng chỗ khác. |
| **Reproduce (repro)** | Các bước tái hiện lỗi; mô tả rõ giúp AI sửa đúng. |
