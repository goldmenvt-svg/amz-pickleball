# Tự động lấy tin từ Facebook AMZ lên website

Hướng dẫn cho chủ trang (admin Facebook). Làm **một lần**, sau đó website tự cập nhật lúc **8h và 17h** mỗi ngày.

## Hệ thống làm gì

1. GitHub tự chạy `scripts/facebook-sync.js` hai lần mỗi ngày.
2. Script đọc 25 bài mới nhất của trang **AMZ Pickle Ball Club**. Ảnh được tải về `images/fb/` vì link ảnh của Facebook hết hạn sau vài ngày.
3. Bài mới được **Claude Haiku** đọc một lần duy nhất để xem có phải tin giải đấu không. Nếu đúng, nó ghi lại tên giải, ngày, địa điểm, giải thưởng và lệ phí, nhưng chỉ những gì bài viết ghi rõ.
4. Kết quả được ghi vào `data/facebook-posts.json` → Vercel tự cập nhật website.
   - **Trang chủ:** mục **"Tin mới từ Facebook"** (6 bài mới nhất).
   - **Admin:** mục **"Gợi ý giải từ Facebook"**. Bấm **Tạo giải nháp**, kiểm tra lại rồi Lưu. Giải chỉ hiện trên web khi bạn đổi trạng thái và bấm "Đăng lên website" như bình thường.

Bạn cần 3 "chìa khoá" để cất vào GitHub: **FB_PAGE_ID**, **FB_PAGE_TOKEN** và **ANTHROPIC_API_KEY**. Đừng gửi các chìa khoá này cho ai, kể cả AI trợ lý. Chỉ dán chúng vào GitHub Secrets.

---

## Bước 1. Tạo app Meta (10 phút)

1. Mở https://developers.facebook.com, đăng nhập bằng tài khoản Facebook **đang là admin trang AMZ**.
2. Nếu đây là lần đầu: bấm **Get Started** và làm theo để đăng ký tài khoản nhà phát triển.
3. Vào **My Apps → Create App**.
   - Use case: chọn **Other**.
   - App type: chọn **Business**.
   - Tên app: đặt `AMZ Website Sync`.
   - Bấm **Create app**.
4. Trong app vừa tạo, vào **App settings → Basic**. Ghi lại **App ID** và **App Secret** (bấm Show) để dùng ở Bước 2.

## Bước 2. Lấy mã trang dài hạn (FB_PAGE_TOKEN)

1. Mở https://developers.facebook.com/tools/explorer.
2. Bên phải, ở ô **Meta App**, chọn `AMZ Website Sync`.
3. Bấm **Add a Permission** và chọn đủ 3 quyền:
   - `pages_show_list`
   - `pages_read_engagement`
   - `pages_read_user_content`
4. Bấm **Generate Access Token** → cho phép → chọn trang **AMZ Pickle Ball Club**.
5. Đổi sang mã dài hạn:
   1. Bấm chữ **i** cạnh mã → **Open in Access Token Tool**.
   2. Bấm **Extend Access Token** ở cuối trang và copy mã mới (mã này dùng được khoảng 60 ngày).
6. Lấy **mã trang**, loại mã không hết hạn:
   1. Quay lại Graph API Explorer và dán mã dài hạn vào ô Access Token.
   2. Gõ `me/accounts` vào ô truy vấn → **Submit**.
   3. Trong kết quả, tìm dòng có `"name": "AMZ Pickle Ball Club"` và copy giá trị `access_token` ngay cạnh. Đây là **FB_PAGE_TOKEN**.
   4. Copy luôn giá trị `id` ở dòng đó. Đây là **FB_PAGE_ID** (thường là `61574575574795`).
7. Kiểm tra mã: dán mã trang vào https://developers.facebook.com/tools/debug/accesstoken. Dòng **Expires** phải là **Never**.

## Bước 3. Lấy khoá AI (ANTHROPIC_API_KEY)

1. Mở https://console.anthropic.com, đăng nhập hoặc tạo tài khoản.
2. Vào **Billing** và nạp một khoản nhỏ, ví dụ 5 USD. Mỗi bài viết chỉ tốn một phần rất nhỏ của 1 cent.
3. Vào **API Keys → Create Key**, đặt tên `amz-facebook-sync` rồi copy khoá. Khoá chỉ hiện **một lần**.

Không có khoá AI vẫn chạy được: tin Facebook vẫn lên trang chủ, chỉ là không có gợi ý giải.

## Bước 4. Cất 3 chìa khoá vào GitHub

1. Mở repo trên GitHub → **Settings → Secrets and variables → Actions**.
2. Bấm **New repository secret** 3 lần:

| Name | Secret |
|---|---|
| `FB_PAGE_ID` | id trang ở bước 2.6 |
| `FB_PAGE_TOKEN` | mã trang ở bước 2.6 |
| `ANTHROPIC_API_KEY` | khoá ở bước 3 |

## Bước 5. Chạy thử

1. Trên GitHub, vào tab **Actions** → chọn **Facebook sync** ở cột trái.
2. Bấm **Run workflow**.
   - Ô `dry_run` gõ `true` nếu chỉ muốn đọc thử. Nhật ký sẽ hiện danh sách bài và không ghi gì cả.
   - Để `false` khi muốn chạy thật.
3. Sau 1–2 phút, khi chạy thật thành công, sẽ có commit **"chore: sync facebook …"**. Vercel cập nhật website sau vài phút.
4. Mở trang chủ và kéo xuống mục **Tin mới từ Facebook**. Trong admin, xem **Hôm nay → Cần xử lý**.

## Khi có lỗi

| Nhật ký báo | Cách xử lý |
|---|---|
| `Chưa cấu hình FB_PAGE_ID / FB_PAGE_TOKEN` | Chưa thêm secret, hoặc gõ sai tên secret (Bước 4). |
| `Mã Facebook (FB_PAGE_TOKEN) hết hạn hoặc sai` | Làm lại Bước 2, rồi sửa secret `FB_PAGE_TOKEN` (bấm vào secret → Update). Mã cũng mất hiệu lực khi bạn đổi mật khẩu Facebook hoặc bị gỡ quyền admin trang. |
| `ANTHROPIC_API_KEY sai hoặc đã bị thu hồi` | Tạo khoá mới (Bước 3) và cập nhật secret. Tin vẫn được đồng bộ bình thường. |
| `AI đang bị giới hạn tốc độ` | Không cần làm gì, lần chạy sau sẽ tự đọc tiếp. Nếu lỗi kéo dài, kiểm tra số dư trong Billing. |

## Ghi chú

- Chỉ **30 bài mới nhất** được giữ lại. Ảnh của bài cũ hơn sẽ tự bị xoá khỏi website.
- Nếu bạn **sửa nội dung** một bài trên Facebook, AI sẽ đọc lại bài đó ở lần chạy sau.
- Muốn tạm dừng: vào Actions → Facebook sync → nút **⋯** → **Disable workflow**.
- Gợi ý giải do AI đọc **có thể sai**. Luôn kiểm tra ngày, tên giải và lệ phí trước khi lưu giải.
