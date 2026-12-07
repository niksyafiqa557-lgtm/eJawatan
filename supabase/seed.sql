-- Run AFTER schema.sql.  Loads the current advertisement and the 6 positions.
-- Edit later in Supabase > Table Editor (iklan / jawatan) - no code change needed.

insert into public.iklan (bil, tajuk, tarikh_buka, tarikh_tutup)
select '02/2026', 'Iklan Kekosongan Jawatan Bil. 02/2026', date '2026-12-01', date '2026-12-21'
where not exists (select 1 from public.iklan where bil = '02/2026');

insert into public.jawatan (kod, tajuk, gred, kumpulan, taraf, kekosongan, gaji, jabatan, syarat, tugas, susunan) values
('N29','Penolong Pegawai Tadbir','Gred N29','Pelaksana (Diploma)','Tetap',1,'RM1,493.00 – RM5,672.00','Jabatan Khidmat Pengurusan',
  array['STPM atau kelayakan yang diiktiraf setaraf dengannya oleh Kerajaan; ATAU',
        'Diploma dalam bidang pentadbiran awam, pengurusan sumber manusia atau bidang berkaitan yang diiktiraf oleh Kerajaan.',
        'Kepujian (sekurang-kurangnya Gred C) dalam subjek Bahasa Melayu pada peringkat SPM/SVM.'],
  'Bertanggungjawab menguruskan hal-ehwal pentadbiran am, pengurusan sumber manusia, perolehan jabatan, serta penyelarasan mesyuarat Ahli Majlis MDPP.', 1),
('JA29','Penolong Jurutera (Awam)','Gred JA29','Pelaksana (Diploma)','Tetap',2,'RM1,549.00 – RM5,701.00','Jabatan Kejuruteraan & Landskap',
  array['Diploma dalam bidang Kejuruteraan Awam yang diiktiraf oleh Kerajaan daripada institusi pengajian tinggi tempatan atau kelayakan yang diiktiraf setaraf dengannya.',
        'Kepujian dalam subjek Bahasa Melayu pada peringkat SPM.'],
  'Menyelia projek pembangunan infrastruktur awam, penyelenggaraan jalan raya, sistem perparitan, dan bangunan milik Majlis di sekitar daerah Pasir Puteh.', 2),
('KP19','Pembantu Penguat Kuasa','Gred KP19','Pelaksana (SPM)','Tetap',3,'RM1,360.00 – RM4,052.00','Bahagian Penguatkuasaan',
  array['Sijil Pelajaran Malaysia (SPM) atau kelayakan yang diiktiraf setaraf dengannya oleh Kerajaan.',
        'Mempunyai syarat ukuran fizikal dan pancaindera: Tinggi sekurang-kurangnya 1.57m (Lelaki) / 1.53m (Wanita) tanpa bersepatu dan BMI di antara 19 hingga 26.',
        'Memiliki lesen memandu kelas B2 atau D yang sah.'],
  'Menjalankan rondaan, pemantauan dan penguatkuasaan Undang-Undang Kecil (UUK) Majlis Daerah Pasir Puteh termasuk kawalan penjaja, premis perniagaan dan lalu lintas.', 3),
('N19','Pembantu Tadbir (Perkeranian/Operasi)','Gred N19','Pelaksana (SPM)','Kontrak (CFS)',2,'RM1,352.00 – RM4,003.00','Jabatan Pelesenan & Kesihatan Awam',
  array['Sijil Pelajaran Malaysia (SPM) atau kelayakan yang diiktiraf setaraf dengannya oleh Kerajaan.',
        'Keutamaan diberikan kepada calon yang berkebolehan mengendalikan komputer dan perisian pejabat (MS Word, Excel).'],
  'Melaksanakan tugas-tugas perkeranian meliputi pemprosesan lesen perniagaan, pengurusan fail, rekod kutipan hasil dan khidmat kaunter pelanggan.', 4),
('W19','Pembantu Akauntan','Gred W19','Pelaksana (SPM)','Tetap',1,'RM1,353.00 – RM4,005.00','Jabatan Perbendaharaan',
  array['Sijil Pelajaran Malaysia (SPM) dengan kepujian dalam subjek Matematik dan Prinsip Perakaunan; ATAU',
        'Sijil Perdagangan Malaysia peringkat Pertengahan (Simpan Kira-kira).'],
  'Membantu menguruskan terimaan hasil cukai taksiran, penyediaan baucar bayaran, penyesuaian bank serta rekod perakaunan Majlis.', 5),
('H11','Pembantu Awam','Gred H11','Pelaksana (PT3/PMR)','Kontrak (CFS)',3,'RM1,218.00 – RM2,939.00','Jabatan Perkhidmatan Perbandaran',
  array['Pentaksiran Tingkatan Tiga (PT3) / Penilaian Menengah Rendah (PMR) atau kelayakan yang diiktiraf setaraf dengannya oleh Kerajaan.',
        'Sihat tubuh badan dan sanggup bekerja di lapangan.'],
  'Menjalankan tugas-tugas penyelenggaraan kebersihan bandar, pemotongan rumput, pembersihan pasar awam dan kerja-kerja am perbandaran.', 6)
on conflict (kod) do nothing;
