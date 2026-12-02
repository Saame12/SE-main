> Chế độ tích hợp v0.8: chạy `npm start` ở thư mục SE hoặc `node shared-server.mjs` ở đây; dùng MySQL chung của BEW. `server.mjs`/dữ liệu JSON chỉ còn cho chế độ và kiểm thử cũ. Hướng dẫn/tài khoản mẫu trong README ở SE.

# Pegasus Store Management Web — đặc tả v0.6

Trang dành cho quản lý một cửa hàng, đối chiếu với tài liệu đặc tả v0.6 ngày
01/12/2026. Backend Node.js lưu dữ liệu cục bộ để chạy và kiểm thử đồ án.

## Khởi động

Yêu cầu Node.js 22 trở lên:

```powershell
npm install
npm start
```

Mở http://127.0.0.1:4317, chọn **Đăng nhập bằng tài khoản mẫu**, hoặc dùng
`manager` / `Pegasus123`. Dừng bằng Ctrl+C. Sau cập nhật, khởi động lại server
và nhấn Ctrl+F5 trên trình duyệt.

Biến môi trường: `SMW_PORT`, `SMW_PASSWORD`, `SMW_DATA_DIR`, `SMW_FONT_PATH`.
PDF dùng Arial trên Windows hoặc DejaVu Sans trên Linux; có thể chỉ định TTF
khác bằng `SMW_FONT_PATH`.

## Chức năng và đối chiếu đặc tả

| Nhóm | Hành vi | Truy xuất |
| --- | --- | --- |
| Đơn hàng | Created → Confirmed → Received → Finished cho Online và Offline; thanh toán hiển thị riêng. | UC-08, BR-F26, F29, F34–F39 |
| Phân công | Đúng một người phụ trách thuộc cửa hàng; có thể chọn quản lý để ghi nhận bill cá nhân. | BR-F32, F58–F59 |
| Tồn kho | Confirmed trừ OnHand, giải phóng Reserved và snapshot giá vốn một lần. Finished ghi doanh thu/KPI. | BR-F18–F20, F33 |
| Hủy đơn | Trả trước hủy trước Finished, kể cả sau Received; hoàn tồn/Refunded. COD chặn hủy từ Received. | BR-F41–F43 |
| Yêu cầu bổ sung | Pending được sửa/hủy; UnderReview bị khóa; xem kết quả cấp/từ chối và SKU thiếu. Chờ 30 phút sau lần bị từ chối gần nhất. | UC-09, UC-11, mục 1.5.2 |
| Khuyến mãi | Tìm kiếm/lọc; chọn SKU/danh mục, tuổi/giới tính/nghề nghiệp, cờ cộng dồn. HQ chỉ xem; quản lý sửa chương trình Store của mình. Không quản lý văn bản phê duyệt. | UC-14, BR-F47–F54 |
| KPI | Nhân viên 150 triệu/tháng, quản lý 100 triệu/tháng, tính theo bill Finished gán riêng sau giảm giá/trước VAT. Ba mức hoa hồng tách riêng doanh thu cửa hàng. | Mục 1.5.7, BR-F55–F62 |
| Báo cáo | Ngày/tháng/quý/năm; bốn biểu đồ con quý/năm; doanh thu thuần không VAT/phí giao hàng; giá vốn snapshot; lợi nhuận gộp. | UC-15, BR-F62–F64, F71 |
| Xuất tệp | PDF/Excel cho doanh thu, tồn kho và KPI/hoa hồng. Excel doanh thu có tổng hợp, đơn nguồn, phân bổ thời gian và kỳ/cửa hàng. | UC-16 |
| Phạm vi | Lọc StoreID cho đơn/yêu cầu/nhân sự/chương trình, kiểm tra quyền ở thao tác ghi. | UC-08–UC-16 |

Online/Offline là kênh đơn hàng, có bộ lọc riêng kết hợp trạng thái.
QR/Credit/Cash/COD là phương thức thanh toán hiển thị riêng.
Nhận hàng/ký biên bản/thu tiền COD xác minh thủ công, chỉ lưu tham chiếu.
Không thu thập thông tin thẻ thật hay tích hợp vận chuyển.

SMW cấu hình điều kiện khuyến mãi để các kênh bán kiểm tra. Doanh nghiệp trước
cửa hàng, giảm tiếp trên giá trị còn lại. SMW không tạo bill bán hàng và không
tự chọn ưu tiên khuyến mãi cùng cấp (Q22). Dữ liệu cũ thiếu cấu hình được ghi rõ.

Tạm hết hàng vật lý dựa vào OnHand=0. OnHand>0 nhưng Available=0 do Reserved/
Blocked thì hiển thị nguyên nhân và khóa khả năng bán. Điều chỉnh thủ công giữ
nhật ký/lý do như chức năng đã có; không thêm workflow duyệt kiểm kê Proposed.

## Dữ liệu cũ

Giữ `data/store.json` để bảo toàn dữ liệu. Chuyển trong bộ nhớ: Pending đơn →
Created; Submitted yêu cầu → Pending; Applied → Approved. Đơn Confirmed/Received
cũ còn giữ Reserved được chuyển trừ OnHand, giải phóng Reserved đúng một lần,
và ghi nhật ký chuyển đổi. Không giảm tồn lần thứ hai khi Finished. Nếu số dư
không thể đối soát, từ chối chuyển dữ liệu thay vì tạo tồn âm.

Trước lần ghi đầu tiên của dữ liệu cũ, tạo `data/store.json.pre-v06.bak`.
Dữ liệu schemaVersion=6 không chạy chuyển đổi lại. Không tự đổi tên/xóa danh mục,
đơn hay snapshot lịch sử đã lưu. Bộ dữ liệu khởi tạo mới dùng linh kiện CPU,
GPU, mainboard, RAM, SSD, nguồn và tản nhiệt. Yêu cầu cũ thiếu rejectedAt dùng
processedAt/date làm mốc ghi nhận từ chối theo dữ liệu nguồn.

## Phần tích hợp còn lại

Đây là SMW chạy cục bộ, **chưa phải Shared Database đã nối toàn chuỗi**. JSON
được ghi bằng thay tệp nguyên tử; các thao tác trong một process xử lý tuần tự.
Khi tích hợp đa process/đa phân hệ cần transaction/khóa trên cơ sở dữ liệu chung.

- BEW/SMA tạo đơn, giữ tồn nguyên tử, mô phỏng thanh toán và kiểm tra khuyến mãi.
- WMW chuyển Pending → UnderReview → Approved/Rejected, cấp đủ toàn bộ SKU trong
  transaction cập nhật kho tổng/cửa hàng. SMW không có nút tự duyệt dưới quyền quản lý.
- WMW tính bình quân gia quyền di động sau nhập kho; SMW chốt giá vốn SKU lúc
  Confirmed. Không có dữ liệu phiếu nhập để tự tính bình quân tại SMW.
- BMW/ADMIN quản lý danh mục/giá, điều chuyển có ngày hiệu lực và tài khoản.
  StoreID/EmployeeID của đơn lịch sử không bị đổi khi nhân sự chuyển.
- Q20 đổi/trả, Q25 phân hạng thành viên và tie-breaker Q22 tiếp tục hoãn.

## Kiểm tra

```powershell
npm test
```

Kiểm thử dùng dữ liệu tạm riêng: ranh giới kỳ/múi giờ, chuyển dữ liệu, trừ/hoàn
tồn, COD, KPI/hoa hồng, cooldown/khóa yêu cầu, quyền khuyến mãi, doanh thu thuần/
giá vốn và xuất PDF/Excel. Không ghi vào dữ liệu cửa hàng thật.
