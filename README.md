# JadwalPintarHaikel — GitHub Pages + Supabase

Versi migrasi dari aplikasi PHP/MySQL asli. Frontend HTML, CSS dan JavaScript di GitHub Pages; penyimpanan PostgreSQL JSONB dan login admin di Supabase. Tidak membutuhkan PHP, MySQL, server hosting, Node.js, atau proses build untuk menerbitkan situs.

## Struktur folder

```
docs/                       # GitHub Pages (publik)
  index.html                # halaman utama
  app.js                    # generator, editor, ekspor, dan sinkronisasi
  login.html                # halaman login
  login.js                  # login Supabase Auth
  supabase-client.js        # koneksi + verifikasi admin
  config.js                 # isi Project URL dan publishable key
  login-profile.jpg         # foto profil asli
supabase/
  setup.sql                 # tabel, RLS, pembatasan hak akses
tests/
  smoke_test.cjs             # pemeriksaan logika dengan simulasi Supabase
  mock-supabase.js           # backend simulasi khusus pengujian
README.md
```

## 1. Buat proyek Supabase

1. Buka [supabase.com/dashboard](https://supabase.com/dashboard), login dan pilih **New project**.
2. Buat proyek khusus aplikasi ini, misalnya `jadwalpintarhaikel`. Gunakan password database yang kuat dan simpan secara pribadi. Password database tidak dimasukkan ke website.
3. Buka **SQL Editor** → **New query**.
4. Buka file lokal `supabase/setup.sql`, salin seluruh isi, tempel ke SQL Editor, lalu klik **Run**.
5. Pastikan tabel `app_state` dan `app_admins` muncul di **Table Editor**. Tabel jadwal awalnya kosong.

## 2. Buat admin

1. Buka **Authentication** → **Users** → **Add user / Create new user**.
2. Isi email Anda dan password baru yang kuat. Jika pilihan **Auto confirm user** tersedia, centang untuk akun yang Anda buat sendiri dari dashboard.
3. Salin UUID (User ID) akun tersebut.
4. Buka **Table Editor** → `app_admins` → **Insert row**.
5. Tempel UUID akun di kolom `user_id`, lalu simpan. Alternatifnya, jalankan SQL berikut setelah mengganti contoh UUID dengan UUID asli:

```sql
insert into public.app_admins (user_id)
values ('GANTI_DENGAN_UUID_USER_ADMIN'::uuid)
on conflict do nothing;
```

6. Nonaktifkan pendaftaran umum (Allow new users to sign up) di pengaturan Auth apabila aplikasi hanya membutuhkan admin yang dibuat dari dashboard. Akun yang belum dimasukkan ke `app_admins` tidak mendapat akses tulis.
7. Login aplikasi kini menggunakan **email + password Supabase**, bukan username/password PHP lama. Penggantian password dapat dikelola dari dashboard Auth.

## 3. Isi konfigurasi

Dari dashboard Supabase, buka **Connect** atau **Project Settings → API Keys**.
Salin Project URL dan **Publishable key** yang berawalan `sb_publishable_` (jika proyek lama, anon public JWT juga diterima).

Edit `docs/config.js` dengan editor teks:

```javascript
window.JADWAL_CONFIG = Object.freeze({
  supabaseUrl: 'https://PROJECT_REF_ANDA.supabase.co',
  supabaseKey: 'sb_publishable_KEY_ANDA'
});
```

Hanya publishable key yang boleh dimasukkan ke frontend. Jangan memasukkan secret key (`sb_secret_`), service_role key, password database, atau password admin. Semua file di GitHub Pages dapat dibaca oleh pengunjung.

## 4. Upload ke GitHub dan aktifkan Pages

1. Buka [github.com/new](https://github.com/new).
2. Buat repository misalnya `jadwalpintarhaikel`. Untuk GitHub Pages pada akun gratis, gunakan repository **Public**.
3. Ekstrak ZIP ini. Upload seluruh isi ZIP sehingga folder `docs` berada tepat di root repository, bukan di dalam folder tambahan. Anda dapat memakai **Add file → Upload files** dan drag folder `docs`, `supabase`, `tests` serta `README.md` dari file manager.
4. Klik **Commit changes**. Pastikan file `docs/index.html` sudah terlihat.
5. Buka **Settings → Pages**.
6. Di **Build and deployment** pilih Source **Deploy from a branch**.
7. Pilih branch `main` dan folder `/docs`, kemudian klik **Save**. Jika nama branch berbeda, pilih branch yang berisi folder tersebut.
8. Tunggu deployment selesai. URL biasanya berbentuk:
   `https://USERNAME-GITHUB.github.io/jadwalpintarhaikel/`
   Alamat persis ditampilkan di Settings → Pages.
9. Jika perlu, isi Site URL di Supabase **Authentication → URL Configuration** dengan URL Pages tersebut. Login email/password aplikasi tidak memerlukan redirect provider.

Sumber dokumentasi resmi:
- GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages-site/configuring-a-publishing-source-for-your-github-pages-site
- Supabase API keys: https://supabase.com/docs/guides/getting-started/api-keys
- Supabase login email/password: https://supabase.com/docs/reference/javascript/auth-signinwithpassword

## 5. Pindahkan data dari website lama

ZIP asli hanya berisi kode PHP + foto, tidak mengandung dump database MySQL. Data online lama tidak otomatis masuk ke Supabase.

Jika aplikasi lama masih berfungsi:
1. Login admin di aplikasi lama dan tekan **Backup JSON**.
2. Buka website baru, login menggunakan email/password admin baru.
3. Tekan **Muat JSON**, lalu pilih backup dari aplikasi lama.
4. Tunggu status **Tersimpan di Supabase**, atau tekan **Simpan ke Server**.
5. Muat ulang halaman dan cek jadwal, kelas, guru, pengaturan waktu, dan mapel. Buka juga dari HP tanpa login untuk menguji bahwa data sudah online.

Jika website lama tidak bisa diakses tetapi database lamanya masih ada, melalui phpMyAdmin jalankan `SELECT state_json FROM app_state WHERE id = 1;`. Simpan isi kolom state_json sebagai file JSON valid (tanpa header CSV/SQL) dan gunakan Muat JSON. Jika data hasil export tidak valid, koreksi format ekspor terlebih dahulu.

**Jangan upload backup jadwal JSON berisi data pribadi ke repo publik.** Import melalui sesi admin aplikasi.

## 6. Cara penggunaan

- Guru/siswa: buka URL website, pilih jadwal per kelas, per guru, atau master harian. Bisa ekspor CSV dan cetak/PDF tanpa akses edit. Muat ulang untuk membaca versi terbaru dari server.
- Admin: login, atur data sekolah/waktu, kelas, mapel, guru dan ampuan; gunakan generator dan editor seperti versi asli.
- Data otomatis disimpan setelah perubahan; tombol **Simpan ke Server** juga tersedia.
- Bila penyimpanan gagal, draft disimpan di browser jika localStorage tersedia. Unduh draft sebagai JSON sebelum menutup halaman.
- Bila jadwal sudah berubah dari perangkat admin lain, update bersamaan ditolak agar tidak menimpa perubahan. Unduh draft, muat ulang, bandingkan data, lalu impor ulang bila memang ingin menerbitkan draft tersebut.
- Tombol Unduh .HTML menghasilkan dokumen jadwal semua kelas yang dapat dibuka/cetak offline (bukan aplikasi editor offline).
- Paket mempertahankan sumber generator asli; tidak menjamin semua input menghasilkan jadwal bebas bentrok.

## 7. Periksa keamanan sebelum membagikan URL

- Konfigurasi database lama berisi kredensial yang tertanam dalam kode; kredensial tersebut tidak disertakan dalam paket baru. Ganti password lama di hosting MySQL dan login lama jika masih dipakai.
- RLS mengizinkan baca `app_state` oleh publik seperti API PHP asli, tetapi hak INSERT/UPDATE hanya untuk user di `app_admins`. Tidak ada izin DELETE dari frontend. Tabel admin sendiri hanya mengizinkan user melihat baris miliknya.
- **Perhatian privasi:** seluruh state JSON yang disimpan (termasuk identitas sekolah, nama guru, NIP yang diisi, aturan, penugasan, dan jadwal) dapat dibaca publik. Hapus NIP, kontak, atau informasi internal yang tidak pantas dipublikasikan. Apabila sekolah harus menyembunyikan data internal atau membatasi jadwal bagi warga sekolah, ubah model akses publik sebelum deployment.
- Uji menggunakan browser pribadi/incognito: (1) pengunjung tidak melihat tab edit, (2) admin valid bisa membuat dan menyimpan data, (3) user biasa yang bukan admin gagal masuk editor, (4) data tetap ada setelah reload, (5) akses tulis hanya melalui akun admin.
- Jangan menyalin file `config.php`, `api.php`, `login.php`, `logout.php` atau `index.php` lama ke repo baru.
- Frontend memuat Tailwind, Lucide, Google Fonts, dan Supabase JS dari CDN, sehingga membutuhkan koneksi internet. Generator berjalan di browser sebagaimana versi awal.

## 8. Tes lokal opsional

Jalankan dari folder hasil ekstrak:

```sh
python -m http.server 8000 --directory docs
```

Buka `http://localhost:8000/`. Jika config belum diisi, aplikasi menunjukkan pesan konfigurasi (tanpa menerbitkan data).
Untuk menjalankan pemeriksaan logika simulasi tanpa proyek Supabase, gunakan Node.js:

```sh
node tests/smoke_test.cjs
```

Pemeriksaan ini mencakup konfigurasi, login admin/non-admin, simpan/muat ulang state, tampilan tab, contoh solver, ekspor, retry, konflik perubahan dan mode pengunjung. Ini bukan pengujian integrasi terhadap proyek Supabase sungguhan atau tampilan visual di browser. Jalankan SQL dan lakukan langkah uji manual pada proyek Anda sebelum produksi.
