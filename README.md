# PDF Metin

PDF dosyasını Supabase Storage'a yükleyen ve PDF içindeki seçilebilir metni ekranda gösteren Next.js uygulaması.

## Başlangıç

1. Node.js kurulu olmalı. Proje klasöründe `npm install` çalıştırın.
2. Supabase'te bir proje açın. Project URL ve `service_role` anahtarını alın. `service_role` anahtarını gizli tutun; yalnızca sunucuda kullanılır.
3. Supabase Dashboard → Storage bölümünde `pdf-uploads` adlı bir bucket oluşturun. Bucket private kalabilir; uygulama yüklemeyi sunucu anahtarıyla yapar.
4. `.env.example` dosyasını `.env.local` adıyla kopyalayıp Supabase URL, service role key ve bucket adını girin.
5. `npm run dev` ile çalıştırın ve `http://localhost:3000` adresini açın.

## Akış

- Tarayıcı seçilen PDF'yi `POST /api/upload` rotasına gönderir.
- Sunucu dosya türünü ve 20 MB boyut sınırını kontrol eder, `pdf-parse` ile metni çıkarır.
- PDF Supabase Storage'a rastgele isimli bir nesne olarak yüklenir. İstemciye dosya adı, sayfa sayısı, Storage yolu ve metin dönülür.
- Metin ve dosya referansı veritabanı tablosuna kaydedilmez. Taranmış/görüntü tabanlı PDF'lerde OCR olmadığı için metin çıkmayabilir.
