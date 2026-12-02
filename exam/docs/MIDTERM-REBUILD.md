# AI-CLO EXAM — đơn giản hóa kiểm tra giữa kỳ

## Giai đoạn 1 — đã chỉnh mã nguồn frontend

- Trang chính của staff mở danh sách kiểm tra giữa kỳ; giữ đường truy cập kỳ thi cũ.
- Form mới chỉ hỏi môn, lớp, giờ mở/đóng, thời lượng và cách công bố điểm.
- Tạo một ca, một phòng trực tuyến và một đề nháp bằng API hiện hữu. Nếu một bước thất bại sau khi tạo exam, chuyển vào chi tiết để hoàn thiện thủ công thay vì tạo exam trùng.
- Các tab chuẩn bị ưu tiên danh sách sinh viên, nhập Word/TeX, duyệt đề; giữ thiết lập cũ để phục hồi và tương thích.
- Nút chốt, mở và kết thúc dùng lifecycle/preflight hiện hữu. Không bỏ kiểm tra máy chủ.
- Đổi file đề sẽ xóa bản nhận diện cũ và đáp án Excel cũ, tránh ghép nhầm. Câu chỉ có ảnh/MathML không bị đánh dấu thiếu nội dung chỉ vì không có chữ.
- Không đổi DB, không đổi Edge Functions, không deploy production.

## Giai đoạn 2 — chưa triển khai, bắt buộc trước khi phát hành

1. Cấp quyền tạo bài giữa kỳ cho giảng viên active; kiểm tra quyền và owner phía server, RLS cho từng exam. Tạo exam, session, room và paper/version trong một giao dịch hoặc quy trình có khả năng phục hồi.
2. PIN 6 chữ số, sinh ngẫu nhiên và duy nhất trong phạm vi bài đang hoạt động; không dùng PIN làm mật khẩu. Login PIN + MSSV + mật khẩu riêng trong đúng exam, không cho phép bỏ PIN với tài khoản mới.
3. Mật khẩu mặc định theo tên cuối không dấu, ký tự đầu viết hoa + @1234; tùy chọn mật khẩu ngẫu nhiên, reset riêng. Vì mật khẩu mặc định dễ đoán, cần giới hạn đăng nhập sai theo bài/MSSV/IP, hash có salt và KDF hoặc pepper riêng, không lưu mật khẩu thô. Kiểm tra trạng thái kỳ thi và vô hiệu hóa session khi đóng; giữ bài làm, điểm và audit. Cần giữ tương thích login cũ trong giai đoạn chuyển tiếp.
4. AI nhận diện: parser Word/TeX trước; Gemini chỉ xử lý câu hoặc đoạn chưa nhận diện theo lựa chọn của giảng viên. API chạy qua Edge Function kiểm tra quyền manage_paper và trạng thái draft; secret phía máy chủ; giới hạn kích thước, số lần, timeout, JSON schema; không gửi danh sách sinh viên. Kết quả chỉ là bản nháp, phải duyệt trước khi nhập.
5. Kiểm tra E2E trên môi trường thử: quyền hai giảng viên khác nhau, PIN trùng, mật khẩu sai, tài khoản hết hạn, đổi máy, mất mạng, hết giờ, chấm điểm, Word equation/TeX/ảnh, xuất điểm. Chạy node exam/tools/check-source.mjs và test tải trước khi merge/deploy.

## Lưu ý

Bản frontend giai đoạn 1 vẫn dùng cơ chế mã riêng MSSV + mã thi cũ và quyền tạo bài của Admin. Không công bố đây là bản PIN/AI hoàn chỉnh. Không merge vào hệ thống chính trước khi hoàn thành kiểm thử và các bước phụ thuộc backend.

## Giai đoạn 2 — code thử nghiệm, chưa triển khai

- create-midterm trên exam-operations xác thực staff active, tạo owner, PIN qua mã MID-xxxxxx, session/room/paper. Cần xác minh UNIQUE exams.code, RLS owner và phục hồi trường hợp tạo thiếu thành phần trước phát hành.
- Mật khẩu theo tên cuối không dấu + @1234, phân biệt hoa thường; hash HMAC theo student ID với EXAM_PASSWORD_PEPPER (secret ngẫu nhiên tối thiểu 32 ký tự). Reset ngẫu nhiên và giữ đăng nhập mã cũ cho kỳ thi không có prefix MID-. Kiểm tra rate limiting, đồng thời, hết hạn và revocation trong môi trường thử. Mật khẩu mặc định dễ đoán, ưu tiên mật khẩu ngẫu nhiên với bài đánh giá quan trọng.
- Gemini fallback: dán đoạn đề, lấy nguồn TeX ngắn hoặc ảnh chụp; không tự gửi cả DOCX lên Gemini, không tự giải hoặc suy đoán đáp án. Bản AI bắt buộc kiểm duyệt. Cần GEMINI_API_KEY và EXAM_GEMINI_MODEL ở server, xác minh model và quota.
- Chưa kết nối được tổ chức Supabase EXAM; project ref theo source unpqmttdkmmbnmmcfqbj, org do người dùng cung cấp oaqksmvofgiqgnstgojc. Không dùng project AI-CLO chính thay thế.
- Chưa kiểm thử Edge Functions, RLS, database schema, Gemini thật, workflow end-to-end. Không merge main cho đến khi đạt các release gate.
