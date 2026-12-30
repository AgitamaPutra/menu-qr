# Menu Aneka · Panduan pemasangan

Tamu memindai satu kode QR yang menunjuk ke `/menu.pdf`. Admin mengganti PDF melalui `/admin`. Selama domain dan jalur dipertahankan, penggantian menu tidak memerlukan deploy atau cetak ulang QR.

| Halaman | Fungsi |
| --- | --- |
| `/` dan `/menu.pdf` | Membuka PDF aktif tanpa login |
| `/admin` | Masuk, unggah, tinjau, terbitkan, pulihkan, dan hapus versi PDF |
| `/qr` | Unduh PNG atau SVG dan cetak kartu meja 10 × 15 cm |

## Tur untuk admin

Setelah masuk ke `/admin`, pilih **Panduan** di sebelah **Keluar**. Tur menyorot menu aktif, cara menerbitkan PDF baru, riwayat versi, dan cara mencetak QR. Tur tidak mengubah file atau menu tamu.

Gunakan **Lanjut** dan **Kembali** atau tombol panah kanan dan kiri. Pilih **Lewati tur**, **Selesai**, atau tekan **Esc** untuk keluar. Anda bisa membuka **Panduan** lagi kapan saja. Gunakan dashboard di domain produksi saat mengunduh QR untuk tamu.

## 1. Siapkan Supabase

1. Buka [Supabase](https://supabase.com/dashboard), pilih **New project**, gunakan paket Free, dan buat proyek misalnya `aneka-menu`. Simpan kata sandi database di tempat aman. Kata sandi ini berbeda dari kata sandi untuk masuk dashboard menu.
2. Di **Authentication → Users**, pilih **Add user → Create new user**. Masukkan email dan kata sandi admin yang kuat. Aktifkan **Auto Confirm User** untuk akun Anda sendiri. Pada proyek khusus menu, nonaktifkan pendaftaran publik di pengaturan Authentication.
3. Buka [supabase/setup.sql](https://github.com/AgitamaPutra/menu-qr/blob/main/supabase/setup.sql). Salin seluruh isi ke **SQL Editor → New query**. Ganti `GANTI_DENGAN_EMAIL_ADMIN` dengan email yang sama, tetap di antara tanda petik tunggal. Klik **Run**. Skrip dapat dijalankan lagi untuk menambah admin lain.
4. Dari **Connect** atau pengaturan proyek, catat **Project URL** dan **Publishable key**. Pastikan Data API aktif dan schema `public` tersedia. Aplikasi hanya menerima kunci publik berawalan `sb_publishable_`. Jangan masukkan kata sandi, kunci `service_role` atau `sb_secret_` ke proyek atau GitHub.

Hanya akun yang terdaftar di tabel `public.menu_admins` yang dapat mengelola menu. Untuk mencabut akses, hapus baris akun itu melalui Table Editor. Akun biasa tidak dapat menambahkan dirinya sebagai admin.

## 2. Siapkan penyimpanan Cloudflare R2

Di [Cloudflare](https://dash.cloudflare.com/), buka **R2 Object Storage** dan aktifkan langganan R2 jika diperlukan. Pilih **Create bucket**, misalnya `aneka-menu-pdf`, dengan kelas **Standard**. Biarkan akses publik bucket nonaktif. File awal sudah ada di repositori sehingga bucket boleh kosong.

Periksa ketentuan saat aktivasi. [Kuota gratis R2](https://developers.cloudflare.com/r2/pricing/) mencakup 10 GB-bulan penyimpanan Standard. Kelebihan kuota bisa dikenai biaya. Setiap versi yang diunggah memakai ruang. Hindari aturan penghapusan otomatis pada folder `menus/` karena PDF aktif juga disimpan di sana.

## 3. Hubungkan GitHub ke Cloudflare Pages

1. Buka **Workers & Pages → Create application**. Pilih **Pages** atau **Continue to Pages**, kemudian **Import an existing Git repository**. Hubungkan akun GitHub dan pilih `AgitamaPutra/menu-qr`.
2. Gunakan konfigurasi berikut.

| Kolom | Nilai |
| --- | --- |
| Project name | `aneka-menu` atau nama lain yang tersedia |
| Production branch | `main` |
| Framework preset | `None` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | Kosongkan agar memakai direktori utama |

3. Tambahkan dua variabel teks berikut pada lingkungan **Production** di **Settings → Variables and Secrets**. Keduanya juga bisa diisi saat pengaturan build pertama.

| Nama | Isi |
| --- | --- |
| `SUPABASE_URL` | Project URL, misalnya `https://referensi-proyek.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key dari langkah 1 |

4. Klik **Save and Deploy** jika belum melakukan deploy awal. Setelah proyek ada, buka **Settings → Bindings → Add → R2 bucket** pada lingkungan **Production**. Isi nama variabel persis `MENUS` dan pilih bucket yang dibuat sebelumnya. Simpan.
5. Buka **Deployments** dan jalankan **Retry deployment** atau **Redeploy** untuk branch `main` agar pengaturan tersebut diterapkan. Halaman admin baru bisa dipakai setelah binding dan kedua variabel tersedia. Gunakan bucket terpisah jika kelak mengaktifkan administrasi di lingkungan Preview.

[Petunjuk integrasi Git](https://developers.cloudflare.com/pages/get-started/git-integration/) · [Binding R2](https://developers.cloudflare.com/pages/functions/bindings/)

## 4. Uji sebelum mencetak

1. Buka domain produksi yang diberikan Pages, misalnya `https://nama-proyek.pages.dev/admin`. Masuk dengan email dan kata sandi admin Supabase.
2. Klik **Unggah PDF baru**. Pilih PDF tanpa kata sandi, maksimal 25 MiB. Periksa halaman dengan tombol panah. Klik **Batal** untuk membatalkan atau **Terbitkan menu** untuk mengganti menu aktif. Pilihan file tetap lokal sampai tombol terbitkan ditekan.
3. Buka `/qr` pada domain produksi. Periksa **Tujuan QR**, lalu pindai dengan kamera HP yang belum login. Pastikan menu yang benar muncul. Beberapa browser mengunduh PDF.
4. Bila perlu, pilih **Pulihkan** di riwayat, periksa PDF, lalu klik **Pulihkan versi ini**. Pindai lagi kode yang sama. Cetak kartu setelah yakin domain dan file aktif sudah benar.

**Menghapus versi lama.** Di Riwayat menu, pilih **Hapus**, periksa nama file, lalu klik **Hapus versi**. File unggahan dihapus permanen dari R2. Untuk versi awal, entri riwayat dihapus, sedangkan salinan di repositori tetap ada. Versi aktif dilindungi. Terbitkan atau pulihkan versi lain terlebih dahulu untuk menggantinya.

**Pertahankan domain.** Build mengambil nama proyek dari `CF_PAGES_URL` dan membuang awalan preview. Jika memakai domain sendiri, hubungkan domain di Pages, isi variabel build `MENU_DOMAIN` dengan nama host saja, lalu deploy ulang sebelum mencetak QR pertama. Jangan mencetak kode dari localhost atau lingkungan uji. Versi lama di Vercel bersifat statis dan tidak mengikuti perubahan PDF Cloudflare.

## Pemecahan masalah

- **Admin meminta konfigurasi** — cek huruf kapital pada nama binding `MENUS`, kedua variabel produksi, format kunci, lalu deploy ulang.
- **Akun belum terdaftar** — pastikan akun sudah dikonfirmasi, alamat email di SQL benar dan skrip sukses dijalankan pada proyek yang sama.
- **Menu telah berubah** — ada penerbitan lebih baru. Tutup pratinjau dan klik **Muat ulang** sebelum mengulang perubahan.
- **Supabase dijeda** — aktifkan kembali proyek untuk mengelola menu. Menu tamu tetap dilayani Cloudflare. Lihat [ketentuan Supabase Free](https://supabase.com/pricing).
- **QR mengarah ke alamat yang salah** — periksa domain produksi dan `MENU_DOMAIN`. Jangan mengganti domain yang sudah dicetak tanpa mempertahankan alamat lama.

## Catatan teknis

Cloudflare Pages menyajikan tampilan admin dan QR. Pages Functions memeriksa token Supabase dan daftar admin dengan Row Level Security. Setiap file baru disimpan di R2 dengan nama unik. Daftar versi dan penunjuk versi aktif berada di `menus/index.json` di bucket yang sama. Pembaruan bersyarat mencegah penggantian dari tab lama. Di situs produksi, PDF awal tersedia di `/original.pdf` hanya saat aktif. Admin tetap bisa meninjaunya di riwayat sampai dihapus. Salinan di Git, deployment lama, dan file yang sudah diunduh tidak ikut berubah.

Unggah hanya PDF dari sumber tepercaya yang memang boleh dibagikan kepada tamu. Server memeriksa nama, ukuran, tipe, versi format dan penanda akhir PDF. Pemeriksaan ini tidak memindai malware atau membersihkan konten aktif. Jangan menyimpan dokumen rahasia di repositori atau menerbitkannya sebagai menu. Gunakan kata sandi unik dan pilih **Keluar** setelah selesai di komputer bersama.

Untuk pengembangan lokal, gunakan Node.js 24 dan jalankan `npm ci`. Untuk menguji login, isi `.dev.vars` dengan dua variabel Supabase dari langkah 3, masing-masing dalam bentuk `NAMA=nilai` pada baris terpisah. Jalankan `npm run dev` lalu buka `http://localhost:3022/admin`. Wrangler menggunakan R2 lokal. Jalankan `npm test` untuk menguji penerbitan, penolakan akses, validasi dan pemulihan menggunakan emulator R2 dengan autentikasi simulasi.
