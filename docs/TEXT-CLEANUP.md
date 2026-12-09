# Pembersihan teks produksi

`scripts/remove-uji.cjs` menghapus huruf pada kata utuh `uji` tanpa membedakan
kapitalisasi. Bagian kata seperti `pengujian`, `menguji`, `Fuji`, atau `uji_1`
tetap utuh. Penanda kosong `[]` juga dihapus sesuai permintaan lanjutan pengguna.
Spasi dan tanda baca lainnya dalam database tetap utuh. Nilai JSON berupa array
kosong tetap dipertahankan; yang dihapus hanya `[]` di dalam nilai teks.

Skrip memproses kolom teks tampilan (termasuk nomor transaksi/batch/shift) dan
nilai teks JSON, termasuk salinan nama/catatan di audit log. Primary key,
foreign key, slug, alamat email, kredensial, tanggal, serta nama/path/URL lampiran
dipertahankan. JSON diproses di PostgreSQL agar presisi angka dan tanggal tidak
berubah akibat konversi JavaScript.

Sebelum UPDATE, skrip mengunci penulisan selama transaksi dan meninjau trigger
serta rules. Hanya trigger notifikasi dengan body yang sama persis dengan
migrasi `20261128020000_notification_events` yang diterima. Trigger tersebut
tetap aktif. Trigger/rule lain menghentikan proses sebelum perubahan data.

Skrip membandingkan seluruh tabel sebelum/sesudah terhadap hasil yang diharapkan
dengan `EXCEPT ALL` dua arah. Perbedaan lain, duplikasi nilai unik, atau error
apa pun menyebabkan rollback. Tidak ada INSERT/DELETE pada tabel aplikasi.
`createdAt`, tanggal awal data, tanggal opname, lampiran, angka, ID dan juga
`updatedAt` tetap utuh. Default-nya melakukan UPDATE lalu ROLLBACK untuk menguji
jalur yang sama dengan penerapan sesungguhnya. NOTIFY dari simulasi tidak dikirim.

Jalankan dari root repo dengan konfigurasi produksi privat yang telah diverifikasi:

```sh
node scripts/remove-uji.cjs --env-file .env.hostinger.local --expected-host HOST_DATABASE_LANGSUNG
node scripts/remove-uji.cjs --env-file .env.hostinger.local --expected-host HOST_DATABASE_LANGSUNG --apply --backup .local-backups/text-cleanup/before.jsonl
```

Penerapan memerlukan backup baru. File berisi data privat, dibuat dengan mode
0600 di direktori 0700, dan tidak boleh masuk Git. Jangan gunakan ulang nama
backup yang sudah ada. Laporan hanya mencetak tabel/kolom/jumlah, tanpa isi data
atau kredensial. Kemunculan yang dilindungi dilaporkan melalui `preserved`.
Tidak ada pembersihan otomatis saat build atau deploy.

Pengujian `node --test tests/remove-uji.test.cjs` hanya menerima PostgreSQL lokal
dan memakai schema sementara yang terisolasi dari data aplikasi.

## Hasil penerapan produksi, 10 Desember 2026

- Database produksi Neon dari konfigurasi Hostinger: 53 tabel, 7.716 record.
- 6.972 record pada 13 tabel dibersihkan; 12 trigger notifikasi ditinjau.
- Perbandingan seluruh tabel: 0 perbedaan di luar teks yang ditentukan.
- Pemeriksaan ulang setelah COMMIT: 0 record yang masih perlu dibersihkan;
  jumlah seluruh record tetap 7.716.
- Dua kemunculan dilindungi: slug organisasi dan email pengguna. Nilai primary
  key/foreign key yang mengandung bagian `uji` juga tetap utuh.
- Backup privat: `.local-backups/remove-uji-20261210/before.jsonl` di workspace
  asal. Backup tidak disertakan dalam commit.
- Pengujian integrasi pembersihan, pemeriksaan teks aplikasi, ESLint, TypeScript
  dan build produksi webpack lulus.

## Penghapusan penanda kosong, 10 Desember 2026

Atas permintaan lanjutan pengguna, sisa penanda `[]` dihapus dari nilai teks.
6.966 record pada 11 tabel diperbarui; jumlah seluruh record tetap 7.716.
Verifikasi seluruh 53 tabel menunjukkan 0 perubahan di luar sasaran dan
pemeriksaan ulang menemukan 0 record yang masih perlu dibersihkan. Semua tanggal,
ID, lampiran, dan nilai JSON berupa array kosong tetap utuh. Pengujian integrasi
dan ESLint lulus. API Hostinger pada dua outlet merespons HTTP 200, masing-masing
dengan 154 item menu dan tanpa penanda kosong pada teks yang diperiksa.

Backup privat terpisah disimpan di workspace asal:
`.local-backups/remove-empty-markers-20261210/before.jsonl`.
Perubahan data ini langsung terbaca oleh web hosting tanpa redeploy aplikasi.

## Mengosongkan SKU dan Catatan Internal semua menu

Permintaan lanjutan pengguna hanya mengosongkan isi kolom pada menu. Kolom
tetap tersedia di aplikasi. Bahan baku dan riwayat audit tetap utuh.

`scripts/clear-menu-metadata.cjs` mengatur `sku` dan `notes` menjadi SQL `NULL`
hanya untuk `InventoryItem.isMenuItem = true`. Skrip memakai pemeriksaan trigger
yang sama, backup privat, transaksi, dan perbandingan seluruh tabel dua arah.
Default menjalankan simulasi UPDATE lalu ROLLBACK.

```sh
node scripts/clear-menu-metadata.cjs --env-file .env.hostinger.local --expected-host HOST_DATABASE_LANGSUNG
node scripts/clear-menu-metadata.cjs --env-file .env.hostinger.local --expected-host HOST_DATABASE_LANGSUNG --apply --backup .local-backups/clear-menu-metadata/before.jsonl
```

Pengujian lokal: `node --test tests/clear-menu-metadata.test.cjs tests/remove-uji.test.cjs`.

Penerapan produksi 10 Desember 2026 mengosongkan 96 SKU dan 154 Catatan Internal
pada 154 menu. Seluruh 155 menu di database (termasuk satu menu bisnis lain
yang sebelumnya sudah kosong) kini memiliki `sku = NULL` dan `notes = NULL`.
Jumlah seluruh record tetap 7.716 pada 53 tabel, dan 0 perbedaan lain ditemukan.
Pemeriksaan ulang setelah COMMIT menghasilkan 0 perubahan yang masih diperlukan.

Endpoint menu web Hostinger diperiksa melalui dua halaman respons HTTP 200:
154 menu Three Patties terverifikasi, semuanya memiliki SKU dan Catatan Internal
kosong. Tiga pengujian integrasi/pemeriksaan teks dan ESLint lulus. Backup privat:
`.local-backups/clear-menu-metadata-20261210/before.jsonl` di workspace asal.
Perubahan ini langsung terlihat pada data yang dibaca web tanpa redeploy.
