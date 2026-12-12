# RS Stage Scanner (GitHub Pages Web App)

เว็บแอปพลิเคชันคัดกรองหุ้นสหรัฐฯ ระยะสะสมพลัง (Stage 1 -> Stage 2) โดยดึงข้อมูลอัตโนมัติรายวันจาก `lssee003/relative-strength`

## วิธีติดตั้งบน GitHub Pages (ทำครั้งเดียว ข้อมูลอัปเดตอัตโนมัติทุกวัน)
1. สร้าง Repository ใหม่บน GitHub (ตั้งเป็น Public หรือ Private ก็ได้)
2. อัปโหลดไฟล์ทั้ง 3 ไฟล์ (`index.html`, `style.css`, `script.js`) ไว้ที่ Root ของ Repository
3. ไปที่เมนู **Settings** > **Pages**
4. ในหัวข้อ **Build and deployment** เลือก Source เป็น **Deploy from a branch** เลือก Branch `main` และโฟลเดอร์ `/ (root)` แล้วกด **Save**
5. รอประมาณ 1-2 นาที จะได้ลิงก์เว็บไซต์พร้อมใช้งานทันทีบนทั้งมือถือ แท็บเล็ต และคอมพิวเตอร์
