---
description: Design system cho AMZ Pickleball: "Match Day" — màu sắc, typography, motion, dark sport theme
alwaysApply: true
---

# Design System — AMZ Pickleball ("Match Day")

**Hướng thiết kế:** đồ họa thể thao kiểu bảng tỉ số / truyền hình trận đấu — sang, tối, chữ hẹp mạnh, số liệu như scoreboard, nét kẻ sân pickleball làm hoạ tiết.
Chủ dự án duyệt hướng này ngày 2026-12-03. Lớp CSS chính nằm trong `index.html`, khối `MATCH DAY THEME`.

**Reference:** ảnh chụp trang chủ hiện tại sau khi chủ dự án duyệt (thay cho `godly.website_website_ohzi-interactive-555.png`).

## Core Principles

- **Sport-first:** Cảm giác ngày thi đấu — số lớn, chữ hẹp, nhịp nhanh, nhưng không lòe loẹt
- **Dark, court-tinted:** Nền đen ánh xanh sân `#06080a`, text sáng tương phản cao
- **Typography-led:** Tiêu đề Archivo hẹp, uppercase; nội dung Be Vietnam Pro dễ đọc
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

- **Font:** Archivo (variable, trục `wdth` 62–100, weight 600–900) + Be Vietnam Pro 300–700. Cả hai hỗ trợ đầy đủ tiếng Việt — luôn thử "Đ Ỉ Ữ Ặ" khi đổi font.
- **Hero H1:** Archivo 900, `font-stretch: 62%`, uppercase, `clamp(60px, 10vw, 144px)`, line-height `0.86`
- **Section headings:** Archivo 900, `font-stretch: 72%`, uppercase, `clamp(40px, 5.6vw, 76px)`, line-height `1.02`; dòng thứ hai (`.dim`) là chữ viền
- **Số liệu (giá, đồng hồ, hạng, điểm, giờ):** Archivo 900 hẹp, `tabular-nums`
- **Body:** Be Vietnam Pro 400, `15–17px`, line-height `1.75`
- **Labels/eyebrows:** Be Vietnam Pro 600, `11–12px`, `letter-spacing: 0.16em`, uppercase, có gạch ngắn phía trước
- **Buttons:** Archivo 800, `font-stretch: 85%`, uppercase, `letter-spacing: 0.04em`
- **Ô nhập form:** tối thiểu `16px` (tránh iOS tự zoom)

## Shape

- Bo góc nhỏ, sắc: `--r: 6px`, `--r-lg: 10px`; button/thẻ scoreboard `4px`; tag/tab `2–3px`
- Không dùng bo tròn kiểu viên thuốc (100px) cho tag, tab, badge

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
