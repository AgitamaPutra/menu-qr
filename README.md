# QR menu Aneka Lovina Villas & Spa

Pelanggan memindai QR untuk membuka `/menu.pdf`. Halaman `/qr` menyediakan kode PNG, SVG, dan kartu meja bilingual berukuran 10 × 15 cm. PDF yang diunggah akan dapat diakses publik.

## Publikasikan di Vercel

1. Ekstrak ZIP dan buka Terminal di folder `aneka-menu` yang berisi `vercel.json`. Pastikan Node.js dan npm tersedia.
2. Jalankan `npx vercel --prod`. Masuk ke akun Vercel jika diminta. Untuk proyek baru, pilih akun yang sesuai, buat proyek baru, gunakan direktori saat ini dan biarkan konfigurasi build mengikuti `vercel.json`.
3. Setelah berhasil, buka domain produksi proyek dan tambahkan `/qr` di akhir alamatnya. Halaman ini menampilkan alamat PDF yang tersimpan dalam QR. Jika perlu, cari domain di Settings → Domains.
4. Coba pindai QR dengan ponsel tanpa login Vercel. Pastikan PDF yang benar bisa dibuka. Sebagian browser mengunduh PDF untuk dibuka di aplikasi pembaca PDF.
5. Pilih **Unduh PNG**, **Unduh SVG**, atau **Cetak kartu meja**. Untuk menyimpan kartu sebagai PDF, pilih tujuan Simpan sebagai PDF pada dialog cetak. Gunakan skala 100%, ukuran 10 × 15 cm, tanpa header dan footer.

## Mengganti menu

Ganti file `menu.pdf` di folder proyek lalu jalankan lagi `npx vercel --prod` di folder yang sama. Pertahankan domain dan jalur `/menu.pdf` agar kartu lama tetap bisa dipakai.

## Pengaturan proyek

Saat build, Node.js membuat QR dari variabel sistem Vercel `VERCEL_PROJECT_PRODUCTION_URL`. Jika variabel ini tidak tersedia, aktifkan akses ke variabel sistem di pengaturan proyek Vercel lalu deploy ulang. Untuk pengujian lokal gunakan Node.js 22.2 atau lebih baru dan isi variabel tersebut dengan nama domain tanpa https://. Folder `dist` berisi hasil build. Halaman sumber `qr.html` baru berisi URL dan kode yang benar setelah build.

[Perintah deploy](https://vercel.com/docs/cli/deploy) · [Variabel sistem Vercel](https://vercel.com/docs/environment-variables/system-environment-variables) · [Domain produksi](https://vercel.com/docs/deployments/generated-urls)
