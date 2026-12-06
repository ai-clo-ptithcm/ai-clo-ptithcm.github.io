# Cập nhật tài khoản EXAM
- Admin tạo từng tài khoản, nhập Excel/CSV, xem trước, bỏ email trùng; bulk chỉ tạo giảng viên.
- Mật khẩu khởi tạo Ptithcm là cụm từ onboarding, KHÔNG phải mật khẩu Auth chung. Mỗi tài khoản mới có mã kích hoạt riêng 192 bit, hết hạn sau 7 ngày, profile inactive. Người dùng chọn mật khẩu riêng >=12 ký tự trước khi mở quyền. Admin có thể nâng quyền sau đó; khóa và cấp lại mã được hỗ trợ. Mật khẩu reset tài khoản đã hoạt động là ngẫu nhiên, không dùng chung.
- Deploy staff-admin và staff-activate (verify_jwt=false cho staff-activate) trước khi phát hành frontend. Kiểm tra trigger profile, RLS inactive, CORS, rate limit, concurrent activation, password reset và cách ly giảng viên. Không triển khai tự động từ commit này.
- Nếu Auth đã tạo nhưng profile lỗi, cố gắng rollback user. Nếu kích hoạt đổi mật khẩu thành công nhưng cập nhật profile lỗi, Admin phải hỗ trợ khôi phục. Chưa có giao dịch nguyên tử giữa Auth và Postgres.
