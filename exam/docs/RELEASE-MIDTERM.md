# Release gate – nâng cấp tháng 12/2026
- Mã nguồn trên fork, chưa deploy Edge Functions, chưa thay đổi DB thật. Không merge production trước khi hoàn thành các bước này.
- Đối chiếu schema và migration; kiểm tra RPC exam_issue_single_session. Áp dụng SQL đã có ở docs/sql/single-session.sql thông qua migration được tạo và kiểm thử (CLI chưa có ở môi trường rà soát). Không deploy student-exam mới trước RPC.
- Deploy staff-admin + staff-activate (verify_jwt=false, chỉ endpoint onboarding, mã ngẫu nhiên 192 bit); kiểm tra Auth/RLS, CORS và activation, 2 giảng viên cách ly. Ptithcm là cụm từ khởi tạo, không phải mật khẩu Auth dùng chung. Kiểm tra reset và chống truy cập hồ sơ sau khi khóa tài khoản. 
- Deploy student-exam, exam-results kèm _shared/grading.ts. Kiểm tra điểm /10 từ dữ liệu thực tế, tỷ trọng CLO, số câu đúng, câu thiếu CLO, bản ghi từng câu và Excel. Hệ thống giữ điểm thô cho kỳ thi không phải midterm. 
- BM16 chọn đúng cột GK và cột ghi chú (tùy chọn); không ghi đè công thức; điểm GK bằng 0 được ghi số 0 và ghi chú nếu chọn. Không suy ra điều kiện dự thi từ bài kiểm tra chưa làm.
- Mất mạng: không chấp nhận câu trả lời sau deadline, giữ dữ liệu chưa gửi trên máy và thông báo khi server chấm phần đã nhận.
- Kiểm thử DOCX thật, Word Equation, bảng, ảnh, MathType OLE/EMF/WMF (chưa hỗ trợ đầy đủ), TeX macro tùy biến/TikZ/ảnh phụ, Gemini thật, file mẫu Excel, browser và test tải; chưa hoàn thành bộ 30–50 file.
- Không xóa migration, bảng hay dữ liệu cũ trong đợt nâng cấp. Chưa thay đổi các chức năng staff-admin/exam-retention live; xác minh khác biệt trước triển khai.

- Ma trận chương × CLO: nhận nhãn Chương/Chapter dạng văn bản và cho chỉnh thủ công; không suy đoán chương theo nội dung. Chạy `node exam/tools/test-midterm.mjs` từ repo.

## Kiểm tra thực tế 06/12/2026
- Backend student-exam v6 và exam-results v5 chưa dùng công thức CLO mới. Một bài demo đã nộp: 2/10, tổng trọng số 10, điểm 2.0, CLO 0–2–0. Không suy rộng sang đề có tổng trọng số khác 10.
- Cần triển khai exam-results bản mới trước xuất chính thức; frontend chặn tổng hợp/BM16 nếu thiếu CLO hoặc tổng sai. Chi tiết chỉ lấy bài đã nộp, tính điểm từ phiên bản câu được giao; không ghi đè điểm DB. Không triển khai student-exam khi kỳ thi còn mở.
- Excel: giữ sheet gốc, bổ sung sheet So cau dung, ghi 1 chữ số; không coi chưa nộp là 0. BM16 kiểm tra ô gộp/công thức, ghi chú 0 khi chọn cột. Chưa chạy xuất workbook thật qua trình duyệt.
