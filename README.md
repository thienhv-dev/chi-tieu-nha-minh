# Chi tiêu nhà mình

Web app tĩnh (1 file `index.html`) cho 2 vợ chồng cùng xem/sửa chi tiêu theo tháng.
Dữ liệu lưu trong **Google Sheet** qua Apps Script.

Mở `index.html` khi chưa cấu hình `API_URL` = **chế độ demo** (lưu trên trình duyệt) để xem thử.

```
index.html  ──fetch──▶  Apps Script Web App (/exec)  ──▶  Google Sheet
(GitHub Pages)          kiểm tra PIN                      tab Items · Income · Types · Months
                                                          Requests · Settings · Advice
```

## 1. Tạo DB + backend (Google Sheet + Apps Script)

1. Tạo **Google Sheet** mới, đặt tên tuỳ ý (VD: `Chi tiêu nhà mình`).
2. Menu **Extensions → Apps Script**, xoá code mẫu, dán toàn bộ [apps-script/Code.gs](apps-script/Code.gs) → 💾 Save.
3. **Đặt PIN** (không nằm trong code): ⚙️ **Project Settings → Script properties → Add script property**
   - Property: `PIN` · Value: mã riêng của 2 vợ chồng (nên ≥ 8 ký tự) → **Save script properties**.
4. **Deploy → New deployment →** ⚙️ chọn loại **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
5. **Authorize access** → chọn tài khoản → *Advanced → Go to … (unsafe)* → Allow
   (cảnh báo này bình thường vì script do chính bạn viết).
6. Copy **Web app URL** (đuôi `/exec`).

Script tự tạo các tab này khi cần tới (hoặc chọn hàm `setup` rồi bấm ▶ Run để tạo hết một lần):

| Tab | Cột | Ý nghĩa |
|---|---|---|
| `Items` | id, month, order, name, amount, status, note, updatedAt, updatedBy, due, details | Khoản chi theo tháng. `status`: `none` / `paid` / `skip`. `due`: hạn nộp (ngày trong tháng). `details`: JSON các dòng chi tiết `[{name, amount, paid, note, due}]`. Dòng có id `kid-YYYY-MM` là tiền để dành cho con của tháng đó |
| `Income` | month, name, amount, updatedAt, updatedBy, day | Các khoản thu theo tháng. `day`: ngày nhận (trống = tiền có sẵn) |
| `Types` | order, name, amount, due, updatedAt, updatedBy | Loại khoản chi: dropdown khi thêm khoản + dùng cho "Tạo từ mẫu" |
| `Months` | month, name, updatedAt, updatedBy | Tên riêng của tháng (VD "Tháng cưới") và tên danh sách riêng (khoá `c-xxxx`) |
| `Requests` | id, month, name, amount, due, note, target, targetName, status, by, reason, … | Đề xuất chi. `status`: `pending` / `approved` / `rejected` |
| `Settings` | key, value, updatedAt, updatedBy | Cài đặt tab Để dành: `goal` (% thu nhập), `fund` (tiền đang có trong quỹ dự phòng), `save:<tên khoản>` = 1 (để dành) / 0 (chi) |
| `Advice` | month, text, updatedAt, updatedBy | Góp ý của AI do người dùng dán vào, mỗi tháng một ô |

> Không lưu lịch sử thay đổi (cho nhẹ). Sheet cũ còn tab `History` thì có thể xoá tay.

> Kiểm tra nhanh: mở `<URL>/exec?action=list&key=<PIN>&month=2026-10` trên trình duyệt → thấy `{"ok":true,...}` là chạy.

**Sửa `Code.gs` sau này:** dán code mới → **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. URL giữ nguyên.
(Đừng bấm *New deployment* — sẽ ra URL mới.)

## 2. Gắn URL vào app

Trong `index.html`, tìm `CONFIG` và dán URL:

```js
const CONFIG = {
  API_URL: 'https://script.google.com/macros/s/XXXX/exec',
  USERS: [{ id: 'Chồng', color: '#2f7cf6' }, { id: 'Vợ', color: '#e5486a' }],
  ...
```

Có thể đổi tên `USERS` (VD: "Anh", "Em").

## 3. Đưa lên mạng (GitHub Pages, miễn phí)

```bash
git init && git add . && git commit -m "Chi tiêu nhà mình"
gh repo create chi-tieu-nha-minh --public --source=. --push
```

Trên GitHub: **Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save**.
Sau ~1 phút có link `https://<user>.github.io/chi-tieu-nha-minh/`.

Hoặc **Netlify Drop**: kéo thả thư mục vào https://app.netlify.com/drop.

Trên điện thoại: mở link → Chia sẻ → **Thêm vào MH chính** để dùng như app (có icon riêng, mở toàn màn hình).

## Dùng

- Lần đầu chọn **Chồng/Vợ** và nhập PIN (lưu trên máy).
- **Nhập tiền nhanh**: gõ `2tr5`, `500k`, `1.2tr` (tự đổi thành số khi rời ô). Dùng trên máy tính; bàn phím số của điện thoại không có chữ.
- **Nút +** ở cuối thanh dưới: thêm khoản chi; đang ở *Đề xuất* thì tạo đề xuất, ở *Cho con* thì nhập tiền tháng này, ở *Loại chi* thì thêm loại.
- Chạm nút trạng thái để đổi nhanh → có **Hoàn tác** trong 5 giây nếu lỡ tay.
- **Chọn tháng**: hàng năm (2026 · 2027) → hàng tháng của năm đó ("Tháng N"). Tháng không đặt tên riêng; chỉ *danh sách riêng* đổi tên được.
- **Danh sách riêng** (thanh dưới thanh tháng, nút *+ Danh sách*): danh sách không theo tháng, VD "Mặc định" làm ngân sách chuẩn
  → tháng mới trống có nút *Sao chép từ Mặc định*. Đổi tên / xoá: mở danh sách rồi chạm lại vào tên nó (có ✏️); trước khi xoá app hỏi lại.
- **Tháng đã qua bị khoá** (chỉ xem): bấm *Mở khoá để sửa* khi cần sửa.
- **Tổng quan**: trả hết các khoản thì còn dư/thiếu bao nhiêu, khoản nào cần trả trước (chạm vòng tròn để đánh dấu đã trả), tiền đi đâu nhiều nhất và tăng/giảm so với tháng trước; tới hạn mà tiền chưa về đủ thì báo rõ ngày nào thiếu bao nhiêu
  (tính theo *ngày nhận* của khoản thu và hạn nộp; tiền đang có sẵn thì thêm khoản thu "Số dư đầu tháng", để trống ngày).
- **Loại chi** (mở bằng nút *Loại chi* trong tab Khoản chi): định nghĩa danh sách loại = tên + số tiền + hạn mặc định.
  Khi thêm khoản, chọn loại trong **dropdown** → tự điền tiền/hạn; khoản phát sinh chọn **Khác (tự nhập)**.
- **Chi tiết trong khoản** (VD Vợ sinh hoạt 1tr → Điện thoại 200k, Quần áo 300k): số tiền của khoản là ngân sách,
  mỗi dòng chi tiết có hạn nộp, ghi chú và đánh dấu đã trả riêng (trong màn sửa khoản, bấm ○ rồi Lưu). Có dòng đã trả → khoản thành **Đang trả**, hiện số còn lại.
- **Khoản chi**: bảng tóm tắt dự kiến chi / đã trả / thu nhập / dư-âm; chạm nút trạng thái để đổi nhanh *Chưa trả → Đã trả → Hoãn*; chạm tên để sửa số tiền, **hạn nộp**, ghi chú, xoá.
- **Chọn ngày** (hạn nộp, ngày nhận): chạm ô ngày → bảng ngày của tháng mở ngay bên dưới → chạm ngày là xong; *Bỏ chọn ngày* để xoá.
- **Thu nhập**: nhập nhiều khoản thu (tên + tiền); tháng mới tự gợi ý từ tháng trước.
- **Đề xuất chi** (tab *Đề xuất*): một người tạo đề xuất (tên, số tiền, *chi vào khoản*, hạn nộp, ghi chú), **người kia duyệt**
  → app tự thêm 1 dòng chi tiết (chưa trả) vào khoản đó; chọn một *Loại chi* chưa có trong tháng thì duyệt sẽ tạo khoản mới.
  Từ chối được kèm lý do (không bắt buộc). Chờ duyệt: cả hai người sửa được, chỉ người tạo xoá được. Bị từ chối: khoá, muốn xin lại thì *tạo đề xuất mới*
  (có nút điền sẵn từ đơn cũ). Đã duyệt: khoá, muốn đổi thì sửa trong Khoản chi. Đơn chờ duyệt **chuyển được sang tháng tới**
  (hoặc về lại tháng này), cả hai người đều chuyển được. **Hết tháng: đề xuất của tháng đó khoá**, đơn còn chờ duyệt chỉ chuyển được sang tháng này. Đề xuất chờ duyệt chưa tính vào tổng chi; số đơn chờ bạn duyệt hiện ở thanh dưới.
- **Để dành**: chấm mỗi tháng **Đạt / Gần đạt / Không đạt**. Để dành = thu nhập − chi thật; mua vàng, gửi ngân hàng là để dành chứ không phải chi,
  khoản thu có chữ "số dư" (VD "Số dư đầu tháng") không tính là thu nhập.
  - Đạt: từ 20% thu nhập trở lên. Gần đạt: có dư nhưng chưa tới 20%. Không đạt: không dư đồng nào.
  - Nên để dành bao nhiêu: ít nhất bằng mục tiêu; tháng dư nhiều thì cất hết, chỉ giữ lại 5% thu nhập phòng phát sinh.
  - *Đổi mục tiêu, chọn khoản là để dành*: sửa con số 20% và đánh dấu khoản nào là để dành (chưa chọn thì app đoán theo tên: vàng, tiết kiệm, gửi ngân hàng…).
    Dùng chung cho mọi tháng và cả hai máy.
  - *Quỹ dự phòng*: nhập số tiền đang có, không tính vàng. Đủ 3 tháng chi rồi hãy mua vàng, mốc tiếp theo là 6 tháng.
  - *AI góp ý* (không cần API key): bấm *Chép* → dán vào Claude hoặc ChatGPT → chép câu trả lời, bấm *Dán* để cả hai cùng xem.
    App không tự gửi gì đi; prompt chỉ có tên khoản và số tiền, không có ghi chú hay PIN.
  - Sang tháng mới, tab có **chấm đỏ** nhắc xem kết quả tháng trước và hỏi AI cho tháng mới.
- **Cho con** (để dành cho con): mỗi tháng nhập một số tiền, app cộng dồn qua mọi năm nên mục này không theo tháng đang chọn.
  - Nhập xong, tháng đó tự có thêm khoản *Để dành cho con* trong **Khoản chi** (đã trả, có 🔒). Ở đó không sửa hay xoá được, chạm vào là sang mục Cho con.
    Khoản này tính vào tổng chi của tháng; tab Để dành coi là tiền để dành chứ không phải chi.
  - Chạm một năm để mở các tháng của năm đó, danh sách dài thì cuộn ngay bên trong. 12 ô nhỏ là 12 tháng, ô đậm là tháng có để dành.
  - **Chỉ sửa / xoá được tháng hiện tại.** Qua tháng là khoá hẳn (không có nút mở khoá), tháng chưa tới thì chưa nhập được.
- Chỉ mở được **tới tháng kế tiếp** (đang tháng 12 thì có Tháng 1 năm sau, chưa tạo trước tháng 2, 3…).
- Tháng mới trống: **Sao chép từ danh sách riêng** (VD Mặc định; giữ hạn nộp + thu nhập, trạng thái reset), **Tạo từ mẫu** hoặc thêm tay. Không sao chép từ tháng trước.
- **Nhanh dù Apps Script chậm**: dữ liệu lưu sẵn trên máy (mở app là thấy ngay), mọi thao tác hiện ngay và được lưu ở nền
  theo thứ tự (*Đang lưu… / ✓ Đã lưu* hiện cạnh tên tháng, *⚠ Chưa lưu được / Ngoại tuyến* nổi trên thanh dưới; thay đổi chờ lưu được giữ cả khi tắt app).
- App tự làm mới mỗi 20 giây và khi mở lại tab. Backend đệm kết quả 10 phút: **sửa tay trong Sheet** thì app thấy sau tối đa 10 phút
  (muốn ngay: chạy hàm `setup` trong Apps Script).

## Bảo mật

- Link trang và URL Apps Script là public, nhưng đọc/ghi dữ liệu cần **PIN**.
- PIN nằm trong **Script properties** của Apps Script, không có trong code → push repo public vẫn an toàn.
- Đây là mức bảo vệ "gia đình": đừng dùng PIN trùng mật khẩu quan trọng.
- Chống dò PIN: sai quá **10 lần** thì server từ chối mọi yêu cầu (kể cả PIN đúng) trong **15 phút**. Nên đặt PIN ≥ 8 số.
- **Không chia sẻ file Google Sheet bằng link.** Web app chạy "Execute as: Me" nên Sheet để **Restricted** app vẫn chạy;
  ai cần mở Sheet trực tiếp thì thêm đúng email người đó trong Share.
- Đổi PIN: sửa Script property `PIN` (không cần deploy lại) → 2 người nhập lại PIN mới.
