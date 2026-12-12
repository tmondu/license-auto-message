SERVER KIỂM TRA MÃ KÍCH HOẠT
==============================

1) Triển khai lên Railway
   - Tạo service mới từ thư mục license-server này (chỉ cần file server.js + package.json, không có thư viện ngoài).
   - Variables:
       ADMIN_KEY = một chuỗi dài ngẫu nhiên (>= 12 ký tự), CHỈ anh biết
       DATA_DIR  = /data
   - Gắn một Volume vào service, mount path = /data  (nếu không, danh sách mã mất mỗi lần deploy lại!)
   - Generate Domain để có địa chỉ https://xxx.up.railway.app

2) Điền địa chỉ đó vào config.js của extension:  licenseUrl: "https://xxx.up.railway.app"

3) Quản lý mã (trên máy anh):
       set SERVER_URL=https://xxx.up.railway.app
       set ADMIN_KEY=<khóa quản trị>
       node admin.js create "Tên khách" 30      -> tạo mã dùng 30 ngày (0 = không hết hạn)
       node admin.js list
       node admin.js revoke EXA-XXXX-XXXX-XXXX  -> thu hồi
       node admin.js restore EXA-...
       node admin.js unbind EXA-...             -> cho khách đổi sang Page khác
       node admin.js extend EXA-... 30          -> gia hạn thêm 30 ngày

Cách hoạt động: lần đầu khách nhập mã, server gắn mã đó vào ID Page (asset_id) khách đang mở.
Dùng mã đó trên Page khác sẽ bị từ chối. Extension kiểm tra lại mỗi 30 phút; mất mạng thì chạy thêm tối đa
licenseGraceHours giờ (mặc định 6).

Lưu ý: chốt kiểm tra nằm trong extension nên người rành code vẫn có thể sửa để bỏ qua. Muốn chặt hơn thì
chuyển nội dung tin/ảnh lên server (chỉ trả về khi mã hợp lệ).
