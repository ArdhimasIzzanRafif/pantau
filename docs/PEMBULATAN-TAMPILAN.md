# Pembulatan tampilan Pantau

Jumlah stok, pemakaian, konversi kemasan, dan persentase ditampilkan dengan
maksimal dua angka desimal dalam format Indonesia. Angka bulat ditampilkan
tanpa tambahan `,00`. Nilai rupiah ditampilkan dalam rupiah bulat.

Pembulatan berlaku pada tampilan dan format sel ekspor. Nilai numerik asli
tetap digunakan untuk perhitungan dan tetap tersimpan dalam berkas Excel.
Contohnya, nilai 0,117 ditampilkan sebagai 0,12, tetapi perhitungannya tetap
memakai 0,117.

Kolom input resep dan inventori mempertahankan format serta validasi presisi
yang sudah ada. Nilai yang dimuat saat mengedit tidak diubah menjadi angka
tampilan. Perubahan ini tidak mengubah formula HPP, saldo stok, transaksi,
atau penyimpanan data.

Pembulatan tampilan tidak menetapkan toleransi opname. Petugas memasukkan
angka yang benar-benar terbaca pada alat. Ketelitian mengikuti satuan dan
resolusi alat, bukan jumlah desimal yang dapat disimpan aplikasi. Batas
toleransi pengukuran per bahan belum diaktifkan oleh perubahan ini; angka
selisih asli tetap dihitung dan disimpan.
