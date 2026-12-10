---
description: Design system cho AMZ Pickleball: "Match Day" — màu sắc, typography, motion, dark sport theme
alwaysApply: true
---

# Design System — AMZ Pickleball ("Match Day")

**Hướng thiết kế:** đồ họa thể thao kiểu bảng tỉ số / truyền hình trận đấu — sang, tối, chữ hẹp mạnh, số liệu như scoreboard, nét kẻ sân pickleball làm hoạ tiết.
Chủ dự án duyệt hướng này ngày 2026-12-03. Lớp CSS chính nằm trong `index.html`, khối `MATCH DAY THEME`.
Ngày 2026-12-10 chủ dự án chọn làm mềm nút và chữ cho thân thiện hơn: khối `FRIENDLY LAYER` (cuối CSS trong `index.html`) ghi đè lên `MATCH DAY THEME`.

**Reference:** ảnh chụp trang chủ hiện tại sau khi chủ dự án duyệt (thay cho `godly.website_website_ohzi-interactive-555.png`).

## Core Principles

- **Sport-first:** Cảm giác ngày thi đấu — số lớn, chữ hẹp, nhịp nhanh, nhưng không lòe loẹt
- **Dark, court-tinted:** Nền đen ánh xanh sân `#06080a`, text sáng tương phản cao
- **Typography-led, thân thiện:** chỉ hero, marquee và số liệu dùng Archivo hẹp uppercase; tiêu đề section, tiêu đề thẻ và nút dùng Be Vietnam Pro chữ thường, dễ đọc
- **Real assets only:** Ảnh thật của AMZ, số liệu thật (8 sân, giờ mở cửa); không bịa claim
- **Motion intentional:** Nhanh, sắc, ease-out — không bounce/spring

## Color Palette

```
--bg:         #06080a   near-black, ánh xanh sân
--surface:    #0c1014   bề mặt section/card
--surface2:   #121820   hover states
--border:     rgba(255,255,255,0.08)
--border-hi:  rgba(255,255,255,0.16)
--text:       #f0f0f0   primary text
--muted:      #8a8a8a   secondary text (≥4.5:1 trên nền)
--muted2:     #383838   CHỈ cho trang trí, không dùng cho chữ
--court:      #1f5fbf   xanh sân — chỉ dùng trong hoạ tiết/ảnh, không cho chữ
--court-line: rgba(255,255,255,0.12)  nét kẻ sân
--accent:     #c8f03a   lime (màu bóng)
```

**Lime = hành động / LIVE / dẫn đầu.** Chỉ dùng cho:
1. Nút chính (CTA) và chữ `PICKLEBALL` trong hero
2. Trạng thái đang mở / LIVE / sắp diễn ra (viền trên thẻ scoreboard, badge trạng thái)
3. Hạng 1 trên bảng xếp hạng
4. Chấm ngăn cách marquee, dấu ":" đồng hồ đếm ngược, các chấm logo/badge
5. Trạng thái tương tác của hệ thống (focus phụ, progress, toast)

Không dùng lime cho tiêu đề section, icon trang trí hay chữ nội dung dài.

## Typography

- **Font:** Archivo (variable, trục `wdth` 62–100, weight 600–900) + Be Vietnam Pro 300–800. Cả hai hỗ trợ đầy đủ tiếng Việt — luôn thử "Đ Ỉ Ữ Ặ" khi đổi font.
- **Hero H1:** Archivo 900, `font-stretch: 62%`, uppercase, `clamp(60px, 10vw, 144px)`, line-height `0.86`
- **Section headings:** Be Vietnam Pro 800, chữ thường, `clamp(34px, 4.6vw, 60px)`, line-height `1.12`, letter-spacing `-0.025em`; dòng thứ hai (`.dim`) tô đặc `rgba(240,240,240,0.55)` — không dùng chữ viền (dấu tiếng Việt bị nhòe)
- **Tiêu đề thẻ (sân, giá, sự kiện, video, FAQ):** Be Vietnam Pro 700, chữ thường, line-height `1.3`
- **CTA band cuối trang:** Be Vietnam Pro 800, chữ thường, `clamp(40px, 7vw, 88px)`
- **Số liệu (giá, đồng hồ, hạng, điểm, giờ):** Archivo 900 hẹp, `tabular-nums`
- **Body:** Be Vietnam Pro 400, `15–17px`, line-height `1.75`
- **Labels/eyebrows:** Be Vietnam Pro 600, `11–12px`, `letter-spacing: 0.16em`, uppercase, có gạch ngắn phía trước
- **Viết kiểu câu thường** cho nút, tab, tiêu đề ("Đặt sân ngay", không "Đặt Sân Ngay"); chỉ viết hoa tên riêng (AMZ, CLB, Social Club, Zalo, Thứ 2…)
- **Buttons:** Be Vietnam Pro 700, chữ thường, `15px` (`.btn-lg` `16px`), cao tối thiểu `48px` (`.btn-lg` `54px`)
- **Ô nhập form:** tối thiểu `16px` (tránh iOS tự zoom)

## Shape

- Thẻ/khung: `--r: 6px`, `--r-lg: 10px`; thẻ scoreboard `4px`
- **Nút và tab lọc: bo tròn viên thuốc** (`--r-btn: 999px`); nút chọn giờ `12px` (`--r-chip`); thẻ chọn dịch vụ/số người `14px`
- Nút chính lime có bóng đổ lime nhẹ; nút viền nền `rgba(255,255,255,0.06)`, viền `rgba(255,255,255,0.24)`; khi bấm thu nhỏ `scale(0.97)`
- Tab lọc cao tối thiểu `44px`, chữ `14px`, không uppercase

## Spacing & Layout

- **Section padding:** `128px 0` desktop, `88px 0` mobile
- **Max width:** `1200px`; container padding `24px`
- Dùng CSS Grid và Flexbox — không dùng framework utility classes

## Graphic Motifs

- Nét kẻ sân (SVG 1px, `--court-line`) phía sau hero
- Số viền lớn làm nền tiêu đề khi có số liệu thật (vd. "08" ở mục Sân)
- Thẻ scoreboard: viền trên 3px lime cho thứ đang diễn ra / mở đăng ký
- CTA band cuối trang: cắt chéo bằng `clip-path`
- Ảnh giữ màu thật, tăng nhẹ contrast; cắt bỏ băng rôn tài trợ bằng `object-position`

## Motion

- Scroll reveal: `opacity 0→1`, `translateY 28px→0`, `0.6s`, `cubic-bezier(.2,.8,.2,1)`
- Tiêu đề section: quét `clip-path` từ trái sang (`.reveal-wipe`)
- Số liệu: đếm tăng một lần khi vào màn hình (`[data-count]`)
- Marquee: 2 hàng chạy ngược chiều, dừng khi hover
- Stagger `0.1s`; hover `0.2–0.3s`
- Mọi animation phải có nhánh `prefers-reduced-motion`
- Không dùng bouncy/spring animations

## Accessibility (bắt buộc)

- `:focus-visible` rõ ràng trên mọi phần tử tương tác
- Modal/menu: `role="dialog"`, `aria-modal`, giữ focus, Escape để đóng, trả focus về nút mở
- Không dùng `display:none` cho input cần thao tác bằng bàn phím — dùng `.visually-hidden`
- Chữ thường đạt tương phản ≥ 4.5:1
