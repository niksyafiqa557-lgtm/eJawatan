// Read the public Supabase settings from config.js and create the browser client.
const config = window.APP_CONFIG || {}
const isConfigured = Boolean(
  config.SUPABASE_URL &&
  config.SUPABASE_KEY &&
  config.SUPABASE_URL.startsWith('https://'),
)
const supabaseClient = isConfigured
  ? window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
  : null

/* ------------------------------------------------------------------ helpers */

const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]

// Escape anything that comes from the database or the user before it goes into innerHTML.
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember']

// 'YYYY-MM-DD' -> '21 Disember 2026'
function fmtDate(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number)
  return `${String(d).padStart(2, '0')} ${BULAN[m - 1]} ${y}`
}

// ISO timestamp -> '07 Disember 2026, 12:12' (Malaysia time)
function fmtDateTime(iso) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  )
  return `${parts.day} ${BULAN[Number(parts.month) - 1]} ${parts.year}, ${parts.hour}:${parts.minute}`
}

function todayMY() {
  // 'YYYY-MM-DD' for today in Malaysia
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date())
}

function ageOn(dobYmd, onYmd) {
  const [by, bm, bd] = dobYmd.split('-').map(Number)
  const [oy, om, od] = onYmd.split('-').map(Number)
  let age = oy - by
  if (om < bm || (om === bm && od < bd)) age--
  return age
}

const jobLabel = (j) => `${j.tajuk} (${j.gred})`

/* ------------------------------------------------------------------ state */

const state = {
  iklan: null,
  jobs: [],
  open: false, // is the advert open for applications?
  closedReason: '',
  submitting: false,
}

/* ------------------------------------------------------------------ navigation */

const SECTIONS = ['senarai', 'mohon', 'semak', 'panduan']

function switchTab(name) {
  if (!SECTIONS.includes(name)) name = 'senarai'
  SECTIONS.forEach((s) => $(`#section-${s}`).classList.toggle('hidden', s !== name))
  $$('.nav-btn').forEach((b) => {
    const active = b.dataset.tab === name
    b.classList.toggle('tab-active', active)
    b.classList.toggle('text-slate-600', !active)
    b.classList.toggle('font-medium', !active)
  })
  $('#mobile-menu').classList.add('hidden')
  $('#mobile-menu-btn').setAttribute('aria-expanded', 'false')
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/* ------------------------------------------------------------------ load data */

function showNotice(html, tone = 'amber') {
  const tones = {
    amber: 'bg-amber-50 border-amber-300 text-amber-900',
    red: 'bg-red-50 border-red-300 text-red-800',
  }
  const el = $('#app-notice')
  el.className = `no-print border-b px-4 py-3 text-sm text-center ${tones[tone]}`
  el.innerHTML = html
}

async function loadData() {
  if (!isConfigured) {
    showNotice(
      '<strong>Konfigurasi Supabase belum ditetapkan.</strong> Isi <code>SUPABASE_URL</code> dan <code>SUPABASE_KEY</code> dalam fail <code>config.js</code>.',
      'red',
    )
    $('#jobs-container').innerHTML = emptyBox('Sambungan pangkalan data belum ditetapkan.')
    state.closedReason = 'Sambungan pangkalan data belum ditetapkan.'
    applyOpenState()
    return
  }

  const [iklanRes, jobsRes] = await Promise.all([
    supabaseClient.from('iklan').select('*').eq('aktif', true).order('tarikh_tutup', { ascending: false }).limit(1),
    supabaseClient.from('jawatan').select('*').eq('aktif', true).order('susunan', { ascending: true }),
  ])

  if (iklanRes.error || jobsRes.error) {
    console.error(iklanRes.error || jobsRes.error)
    showNotice('Maaf, senarai jawatan tidak dapat dimuatkan sekarang. Sila muat semula halaman atau cuba sebentar lagi.', 'red')
    $('#jobs-container').innerHTML = emptyBox('Senarai jawatan tidak dapat dimuatkan.')
    state.closedReason = 'Sistem tidak dapat dihubungi sekarang. Sila cuba sebentar lagi.'
    applyOpenState()
    return
  }

  state.iklan = iklanRes.data[0] || null
  state.jobs = jobsRes.data || []

  // is the advert open? (server re-checks on submit)
  const today = todayMY()
  if (!state.iklan) {
    state.closedReason = 'Tiada iklan kekosongan yang dibuka pada masa ini.'
  } else if (today < state.iklan.tarikh_buka) {
    state.closedReason = `Permohonan akan dibuka pada ${fmtDate(state.iklan.tarikh_buka)}.`
  } else if (today > state.iklan.tarikh_tutup) {
    state.closedReason = `Permohonan telah ditutup pada ${fmtDate(state.iklan.tarikh_tutup)}.`
  } else {
    state.open = true
  }

  renderHero()
  buildFilters()
  populateJobDropdowns()
  filterJobs()
  applyOpenState()
}

function applyOpenState() {
  if (!state.open && state.closedReason && isConfigured && state.iklan) showNotice(esc(state.closedReason))
  $('#form-closed').classList.toggle('hidden', state.open)
  $('#form-wrapper').classList.toggle('hidden', !state.open)
  $('#form-closed-msg').textContent = state.closedReason
}

function renderHero() {
  const { iklan, jobs } = state
  if (!iklan) return
  $('#hero-bil').textContent = `IKLAN KEKOSONGAN JAWATAN BIL. ${iklan.bil}`
  $('#hero-buka').textContent = fmtDate(iklan.tarikh_buka)
  $('#hero-tutup').textContent = fmtDate(iklan.tarikh_tutup)
  const total = jobs.reduce((n, j) => n + j.kekosongan, 0)
  $('#hero-jumlah').textContent = `${jobs.length} Jawatan (${total} Kekosongan)`
}

/* ------------------------------------------------------------------ job list */

const emptyBox = (msg) =>
  `<div class="col-span-full text-center py-12 bg-white rounded-2xl border border-slate-200 text-slate-500">${esc(msg)}</div>`

function buildFilters() {
  const fill = (sel, values) => {
    const el = $(sel)
    ;[...new Set(values)].forEach((v) => el.insertAdjacentHTML('beforeend', `<option value="${esc(v)}">${esc(v)}</option>`))
  }
  fill('#filter-kumpulan', state.jobs.map((j) => j.kumpulan))
  fill('#filter-taraf', state.jobs.map((j) => j.taraf))
}

function renderJobs(list) {
  const container = $('#jobs-container')
  if (list.length === 0) {
    container.innerHTML = emptyBox('Tiada jawatan yang sepadan dengan carian anda.')
    return
  }
  container.innerHTML = list
    .map(
      (job) => `
    <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm hover:shadow-md transition flex flex-col justify-between">
      <div>
        <div class="flex justify-between items-start gap-2 mb-3">
          <span class="px-3 py-1 rounded-lg bg-red-50 text-kelantan-red font-extrabold text-xs">${esc(job.gred)}</span>
          <span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${job.taraf === 'Tetap' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}">${esc(job.taraf)}</span>
        </div>
        <h3 class="text-lg font-bold text-slate-900 mb-1">${esc(job.tajuk)}</h3>
        <p class="text-xs text-slate-500 mb-4"><i class="fas fa-building mr-1.5"></i>${esc(job.jabatan)}</p>
        <div class="space-y-2 text-xs text-slate-600 border-t border-slate-100 pt-3 mb-5">
          <div class="flex justify-between gap-3"><span>Kumpulan:</span><span class="font-semibold text-slate-800 text-right">${esc(job.kumpulan)}</span></div>
          <div class="flex justify-between gap-3"><span>Kekosongan:</span><span class="font-semibold text-slate-800">${esc(job.kekosongan)} Kekosongan</span></div>
          <div class="flex justify-between gap-3"><span>Gaji Pokok:</span><span class="font-bold text-emerald-700 text-right">${esc(job.gaji)}</span></div>
        </div>
      </div>
      <div class="flex gap-2 pt-2">
        <button data-job-detail="${esc(job.kod)}" class="flex-1 py-2.5 px-3 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition">Syarat &amp; Tugas</button>
        <button data-job-apply="${esc(job.kod)}" class="flex-1 py-2.5 px-3 rounded-xl bg-kelantan-red hover:bg-kelantan-darkred text-white text-xs font-bold transition">Mohon <i class="fas fa-arrow-right ml-1"></i></button>
      </div>
    </div>`,
    )
    .join('')
}

function filterJobs() {
  const q = $('#search-job').value.trim().toLowerCase()
  const kumpulan = $('#filter-kumpulan').value
  const taraf = $('#filter-taraf').value
  renderJobs(
    state.jobs.filter(
      (j) =>
        (!q || [j.tajuk, j.gred, j.jabatan, j.kod].some((f) => f.toLowerCase().includes(q))) &&
        (kumpulan === 'all' || j.kumpulan === kumpulan) &&
        (taraf === 'all' || j.taraf === taraf),
    ),
  )
}

function openJobModal(kod) {
  const job = state.jobs.find((j) => j.kod === kod)
  if (!job) return
  $('#modal-gred').textContent = `${job.gred} • ${job.jabatan}`
  $('#modal-title').textContent = job.tajuk
  $('#modal-taraf').textContent = job.taraf
  $('#modal-kekosongan').textContent = `${job.kekosongan} Kekosongan`
  $('#modal-gaji').textContent = job.gaji
  $('#modal-tugas').textContent = job.tugas
  $('#modal-syarat').innerHTML = job.syarat.map((s) => `<li>${esc(s)}</li>`).join('')
  $('#modal-apply-btn').onclick = () => {
    closeModal('job-modal')
    applyDirect(job.kod)
  }
  $('#job-modal').classList.remove('hidden')
}

const closeModal = (id) => $(`#${id}`).classList.add('hidden')

function populateJobDropdowns() {
  ;['#input-jawatan-1', '#input-jawatan-2'].forEach((sel) => {
    const el = $(sel)
    state.jobs.forEach((j) => el.insertAdjacentHTML('beforeend', `<option value="${esc(j.kod)}">${esc(jobLabel(j))}</option>`))
  })
}

function applyDirect(kod) {
  switchTab('mohon')
  $('#input-jawatan-1').value = kod
  validateJawatan2()
}

/* ------------------------------------------------------------------ form: live validation */

function normPhone(v) {
  let d = String(v).replace(/[^0-9]/g, '')
  if (d.startsWith('60')) d = d.slice(1)
  return d
}

function parseIC() {
  const input = $('#input-ic')
  input.value = input.value.replace(/\D/g, '')
  const ic = input.value
  const helper = $('#ic-helper')
  const set = (msg, cls) => {
    input.setCustomValidity(msg)
    helper.textContent = msg || 'No. Kad Pengenalan sah.'
    helper.className = `text-xs mt-1 block ${cls}`
  }
  $('#input-dob').value = ''
  $('#input-umur').value = ''
  $('#umur-label').textContent = ''

  if (ic.length < 12) {
    input.setCustomValidity('')
    helper.textContent = 'Tarikh lahir & umur akan dijana automatik.'
    helper.className = 'text-xs text-slate-500 mt-1 block'
    return
  }

  const yy = Number(ic.slice(0, 2))
  const mm = Number(ic.slice(2, 4))
  const dd = Number(ic.slice(4, 6))
  const nowYY = Number(todayMY().slice(2, 4))
  const year = (yy > nowYY ? 1900 : 2000) + yy
  const dt = new Date(Date.UTC(year, mm - 1, dd))
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== mm - 1 || dt.getUTCDate() !== dd) {
    set('No. Kad Pengenalan tidak sah (tarikh lahir tidak betul).', 'text-red-600 font-semibold')
    return
  }

  const dobYmd = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  $('#input-dob').value = fmtDate(dobYmd)
  const refDate = state.iklan?.tarikh_tutup || todayMY()
  const age = ageOn(dobYmd, refDate)
  $('#input-umur').value = `${age} Tahun`
  $('#umur-label').textContent = state.iklan ? '(pada tarikh tutup)' : ''
  $('#input-jantina').value = Number(ic[11]) % 2 === 1 ? 'Lelaki' : 'Perempuan'

  if (age < 18) {
    set('Pemohon mesti berumur sekurang-kurangnya 18 tahun pada tarikh tutup iklan.', 'text-red-600 font-semibold')
  } else {
    set('', 'text-emerald-600 font-semibold')
  }
}

function validatePhone() {
  const el = $('#input-telefon')
  const ok = /^01\d{8,9}$/.test(normPhone(el.value))
  el.setCustomValidity(el.value && !ok ? 'Sila masukkan No. telefon bimbit Malaysia yang sah (cth: 0139876543).' : '')
}

function validateJawatan2() {
  const j1 = $('#input-jawatan-1').value
  const j2 = $('#input-jawatan-2')
  j2.setCustomValidity(j1 && j2.value && j1 === j2.value ? 'Pilihan kedua mestilah berbeza daripada pilihan pertama.' : '')
}

function validateBM() {
  const el = $('#input-spm-bm')
  el.setCustomValidity(
    ['D', 'G'].includes(el.value) ? 'Syarat am: mesti memiliki Kepujian (sekurang-kurangnya Gred C) dalam Bahasa Melayu.' : '',
  )
}

/* ------------------------------------------------------------------ form: dynamic rows */

const GRED_OPTIONS = `<option value="A">A+ / A / A-</option><option value="B">B+ / B</option><option value="C">C+ / C</option><option value="D">D / E</option><option value="G">G</option>`

function addSpmRow(nama = '', gred = 'B') {
  const row = document.createElement('div')
  row.className = 'spm-row grid grid-cols-12 gap-2'
  row.innerHTML = `
    <input type="text" maxlength="60" placeholder="Nama Subjek" aria-label="Nama subjek" class="spm-nama col-span-8 border border-slate-300 rounded-lg px-3 py-1.5 text-sm bg-white">
    <select aria-label="Gred" class="spm-gred col-span-4 border border-slate-300 rounded-lg px-3 py-1.5 text-sm bg-white">${GRED_OPTIONS}</select>`
  $('.spm-nama', row).value = nama
  $('.spm-gred', row).value = gred
  $('#spm-subjects-container').appendChild(row)
}

function addExperienceRow() {
  const row = document.createElement('div')
  row.className = 'exp-row p-4 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3'
  const f = (key, label, ph) => `
    <div>
      <label class="block text-[11px] font-bold uppercase text-slate-600 mb-1">${label}</label>
      <input type="text" data-f="${key}" maxlength="100" placeholder="${ph}" class="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white">
    </div>`
  row.innerHTML =
    f('majikan', 'Nama Majikan / Jabatan', 'Cth: Syarikat Pembinaan Maju Sdn Bhd') +
    f('jawatan', 'Jawatan Disandang', 'Cth: Pembantu Tadbir / Kerani') +
    f('tempoh', 'Tempoh Berkhidmat', 'Cth: Jan 2023 – Nov 2026')
  $('#experience-container').appendChild(row)
}

/* ------------------------------------------------------------------ form: files */

const MAX_BYTES = 5 * 1024 * 1024
const MIME_BY_EXT = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }
const EXT_BY_MIME = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }

function fileMime(file) {
  const ext = file.name.split('.').pop().toLowerCase()
  return MIME_BY_EXT[ext] || ''
}

function onFileChange(input) {
  const key = input.dataset.doc
  const status = $(`[data-doc-status="${key}"]`)
  const file = input.files?.[0]
  const reset = (msg, cls) => {
    status.textContent = msg
    status.className = `block text-[11px] mt-1.5 ${cls}`
  }
  if (!file) return reset('Belum ada fail dipilih', 'text-slate-500')

  const mime = fileMime(file)
  const photoOnly = key === 'gambar'
  const resumeOnly = key === 'resume'
  const allowed = resumeOnly ? ['application/pdf'] : photoOnly ? ['image/jpeg', 'image/png'] : Object.keys(EXT_BY_MIME)

  if (!allowed.includes(mime)) {
    input.value = ''
    return reset(`Format fail tidak dibenarkan. Sila pilih ${resumeOnly ? 'PDF' : photoOnly ? 'JPG / PNG' : 'PDF / JPG / PNG'}.`, 'text-red-600 font-semibold')
  }
  if (file.size > MAX_BYTES) {
    input.value = ''
    return reset('Saiz fail melebihi 5MB. Sila pilih fail yang lebih kecil.', 'text-red-600 font-semibold')
  }
  status.innerHTML = `<i class="fas fa-check-circle text-emerald-600 mr-1"></i>${esc(file.name)} (${(file.size / 1024).toFixed(0)} KB)`
  status.className = 'block text-[11px] text-emerald-700 font-semibold mt-1.5'
}

/* ------------------------------------------------------------------ form: steps */

let currentStep = 1

function showStep(step) {
  currentStep = step
  for (let i = 1; i <= 4; i++) $(`#form-step-${i}`).classList.toggle('hidden', i !== step)
  $$('.step-badge').forEach((badge, idx) => {
    const i = idx + 1
    badge.className =
      'step-badge px-3 py-1 rounded-full ' +
      (i === step ? 'bg-kelantan-red font-bold text-white' : i < step ? 'bg-emerald-600 font-semibold text-white' : 'bg-slate-700 text-slate-300')
  })
  if (step === 4) populateReview()
  $('#section-mohon').scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// Validate every field in a step; show the browser's own message on the first problem.
function validateStep(step) {
  parseIC()
  validatePhone()
  validateJawatan2()
  validateBM()
  const fields = $$('input, select, textarea', $(`#form-step-${step}`))
  for (const f of fields) {
    if (!f.checkValidity()) {
      f.reportValidity()
      return false
    }
  }
  return true
}

function goStep(target) {
  // going back is always allowed; going forward needs every step in between to be valid
  if (target > currentStep) {
    for (let s = currentStep; s < target; s++) if (!validateStep(s)) return
  }
  showStep(target)
}

function selectedText(sel) {
  const el = $(sel)
  return el.options[el.selectedIndex]?.text || ''
}

function populateReview() {
  const row = (label, value, cls = 'text-slate-900') =>
    `<div><span class="text-slate-500 block text-xs">${label}</span><strong class="${cls}">${esc(value) || '–'}</strong></div>`
  const j2 = $('#input-jawatan-2').value ? selectedText('#input-jawatan-2') : ''
  const docs = ['ic', 'sijil', 'gambar', 'resume'].filter((k) => $(`#file-${k}`).files?.[0]).length
  $('#review-summary').innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      ${row('Nama Pemohon:', $('#input-nama').value.trim().toUpperCase())}
      ${row('No. Kad Pengenalan:', $('#input-ic').value)}
      ${row('Jawatan Pilihan Pertama:', selectedText('#input-jawatan-1'), 'text-kelantan-red')}
      ${row('Jawatan Pilihan Kedua:', j2)}
      ${row('No. Telefon / E-mel:', `${$('#input-telefon').value.trim()} / ${$('#input-emel').value.trim()}`)}
      ${row('Bahasa Melayu (SPM):', selectedText('#input-spm-bm'))}
      ${row('Kelayakan Tertinggi:', $('#input-ipt-tahap').value)}
      ${row('Dokumen Dimuat Naik:', `${docs} fail`)}
    </div>`
}

/* ------------------------------------------------------------------ form: submit */

function collectPayload(submissionId, docPaths) {
  return {
    submission_id: submissionId,
    jawatan_1: $('#input-jawatan-1').value,
    jawatan_2: $('#input-jawatan-2').value || null,
    nama: $('#input-nama').value.trim(),
    ic: $('#input-ic').value.trim(),
    jantina: $('#input-jantina').value,
    negeri_lahir: $('#input-negeri-lahir').value,
    telefon: normPhone($('#input-telefon').value),
    emel: $('#input-emel').value.trim(),
    alamat: $('#input-alamat').value.trim(),
    lesen: $$('input[name="lesen"]:checked').map((c) => c.value),
    status_awam: $('#input-status-awam').value,
    spm_tahun: Number($('#input-spm-tahun').value),
    spm_bm: $('#input-spm-bm').value,
    spm_sejarah: $('#input-spm-sejarah').value,
    spm_lain: $$('.spm-row')
      .map((r) => ({ subjek: $('.spm-nama', r).value.trim(), gred: $('.spm-gred', r).value }))
      .filter((s) => s.subjek),
    ipt_tahap: $('#input-ipt-tahap').value,
    ipt_nama: $('#input-ipt-nama').value.trim(),
    ipt_bidang: $('#input-ipt-bidang').value.trim(),
    ipt_cgpa: $('#input-ipt-cgpa').value.trim(),
    pengalaman: $$('.exp-row')
      .map((r) => Object.fromEntries($$('input[data-f]', r).map((i) => [i.dataset.f, i.value.trim()])))
      .filter((e) => e.majikan || e.jawatan || e.tempoh),
    dokumen: docPaths,
  }
}

const ERRORS = {
  ERR_TUTUP: 'Permohonan telah ditutup atau belum dibuka.',
  ERR_DUPLIKAT: 'Permohonan dengan No. Kad Pengenalan ini telah wujud bagi iklan ini. Sila gunakan menu "Semak Status" jika anda telah memohon.',
  ERR_UMUR: 'Pemohon mesti berumur sekurang-kurangnya 18 tahun pada tarikh tutup iklan.',
  ERR_BM: 'Anda tidak memenuhi syarat Kepujian Bahasa Melayu (sekurang-kurangnya Gred C).',
  ERR_IC: 'No. Kad Pengenalan tidak sah.',
  ERR_TEL: 'No. telefon bimbit tidak sah.',
  ERR_EMEL: 'Alamat e-mel tidak sah.',
  ERR_JAWATAN: 'Jawatan yang dipilih tidak sah atau tidak lagi dibuka.',
  ERR_DOKUMEN: 'Dokumen sokongan tidak lengkap atau gagal disahkan. Sila cuba semula.',
  ERR_DATA: 'Sebahagian maklumat tidak sah. Sila semak semula borang anda.',
}

function friendlyError(err) {
  const msg = String(err?.message || '')
  const code = Object.keys(ERRORS).find((k) => msg.includes(k))
  if (code) return ERRORS[code]
  if (err?.code === '23505') return ERRORS.ERR_DUPLIKAT
  return 'Maaf, permohonan tidak dapat dihantar sekarang. Sila semak sambungan internet anda dan cuba lagi.'
}

async function submitApplication(e) {
  e.preventDefault()
  if (state.submitting || !state.open) return

  // pressing Enter inside a field on steps 1-3 behaves like "Seterusnya", not "Hantar"
  if (currentStep < 4) return goStep(currentStep + 1)

  // re-validate everything (also catches edits made after going back)
  for (let s = 1; s <= 3; s++) {
    if (!validateStep(s)) {
      showStep(s)
      validateStep(s) // show the message now that the step is visible
      return
    }
  }
  if (!$('#input-pengakuan').checked) {
    $('#input-pengakuan').setCustomValidity('Sila tandakan pengakuan untuk meneruskan.')
    $('#input-pengakuan').reportValidity()
    $('#input-pengakuan').setCustomValidity('')
    return
  }

  const btn = $('#submit-btn')
  const errBox = $('#submit-error')
  errBox.classList.add('hidden')
  state.submitting = true
  btn.disabled = true
  btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i>Menghantar... sila jangan tutup halaman'

  try {
    // 1. upload documents to the private bucket:  dokumen/<submissionId>/<type>.<ext>
    const submissionId = crypto.randomUUID()
    const docPaths = {}
    for (const input of $$('.doc-input')) {
      const file = input.files?.[0]
      if (!file) continue
      const mime = fileMime(file)
      const path = `${submissionId}/${input.dataset.doc}.${EXT_BY_MIME[mime]}`
      const { error } = await supabaseClient.storage.from('dokumen').upload(path, file, { contentType: mime, upsert: false })
      if (error) throw Object.assign(new Error('upload'), { cause: error })
      docPaths[input.dataset.doc] = path
    }

    // 2. save the application (validated again on the server)
    const application = collectPayload(submissionId, docPaths)
    const { data, error } = await supabaseClient.rpc('hantar_permohonan', { p: application })
    if (error) throw error

    const uploadedFiles = $$('.doc-input').map((input) => ({
      type: input.dataset.doc,
      name: input.files?.[0]?.name || '',
    }))
    showReceipt(data, application, uploadedFiles)
    $('#application-form').reset()
    $('#spm-subjects-container').innerHTML = ''
    $('#experience-container').innerHTML = ''
    seedDynamicRows()
    $$('.doc-input').forEach(onFileChange)
    parseIC()
  } catch (err) {
    console.error(err)
    errBox.textContent = err.message === 'upload' ? 'Muat naik dokumen gagal. Sila semak saiz/format fail dan sambungan internet, kemudian cuba lagi.' : friendlyError(err)
    errBox.classList.remove('hidden')
  } finally {
    state.submitting = false
    btn.disabled = false
    btn.innerHTML = '<i class="fas fa-check-circle mr-2"></i>Hantar Permohonan Rasmi'
  }
}

let lastReceipt = null

function showReceipt(r, application, uploadedFiles) {
  lastReceipt = { ref: r.ref_no, ic: application.ic }
  const field = (label, value) => `
    <div class="report-field">
      <span class="text-xs text-slate-500">${esc(label)}</span>
      <strong class="text-sm text-slate-900">${esc(value || '–')}</strong>
    </div>`
  const section = (title, content) => `
    <section class="report-section bg-white border border-slate-200 rounded-xl p-4">
      <h3 class="report-section-title text-sm font-bold text-kelantan-darkred uppercase border-b border-slate-200 pb-2 mb-3">${esc(title)}</h3>
      ${content}
    </section>`
  const subjects = application.spm_lain.length
    ? `<table class="report-table text-sm"><thead><tr><th>Subjek</th><th>Gred</th></tr></thead><tbody>${application.spm_lain.map((subject) => `<tr><td>${esc(subject.subjek)}</td><td>${esc(subject.gred)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="text-sm text-slate-500">Tiada subjek tambahan direkodkan.</p>'
  const experiences = application.pengalaman.length
    ? `<table class="report-table text-sm"><thead><tr><th>Majikan / Jabatan</th><th>Jawatan</th><th>Tempoh</th></tr></thead><tbody>${application.pengalaman.map((job) => `<tr><td>${esc(job.majikan)}</td><td>${esc(job.jawatan)}</td><td>${esc(job.tempoh)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="text-sm text-slate-500">Tiada pengalaman kerja direkodkan.</p>'
  const documentLabels = {
    ic: 'Kad Pengenalan & Sijil Lahir',
    sijil: 'Sijil SPM / Diploma / Ijazah',
    gambar: 'Gambar berukuran pasport',
    resume: 'Resume & sijil kokurikulum',
  }
  const documents = uploadedFiles
    .map((file) => `<tr><td>${esc(documentLabels[file.type])}</td><td>${esc(file.name || 'Tidak dimuat naik (pilihan)')}</td></tr>`)
    .join('')

  $('#receipt-content').innerHTML = `
    <article id="print-report" class="space-y-4">
      <header class="report-header flex items-center gap-4 border-b border-slate-300 pb-4">
        <img src="images/mdpp-logo.jpeg" alt="Logo Majlis Daerah Pasir Puteh" class="w-14 h-14 object-contain">
        <div>
          <h2 class="font-extrabold text-slate-900 uppercase">Majlis Daerah Pasir Puteh</h2>
          <p class="text-sm text-slate-600">Laporan Permohonan Jawatan Kosong</p>
        </div>
      </header>
      <section class="report-summary bg-slate-50 p-4 rounded-xl border border-slate-200">
        <div class="report-grid">
          ${field('No. Rujukan Rasmi', r.ref_no)}
          ${field('Tarikh & Masa Hantar', fmtDateTime(r.tarikh_hantar))}
          ${field('Nama Pemohon', application.nama.toUpperCase())}
          ${field('No. Kad Pengenalan', application.ic)}
        </div>
      </section>
      ${section('A. Pilihan Jawatan', `<div class="report-grid">${field('Pilihan Pertama', selectedText('#input-jawatan-1'))}${field('Pilihan Kedua', selectedText('#input-jawatan-2'))}</div>`)}
      ${section('B. Maklumat Peribadi', `<div class="report-grid">
        ${field('Tarikh Lahir', $('#input-dob').value)}
        ${field('Umur pada tarikh tutup iklan', $('#input-umur').value)}
        ${field('Jantina', application.jantina)}
        ${field('Negeri Kelahiran', application.negeri_lahir)}
        ${field('No. Telefon', application.telefon)}
        ${field('E-mel', application.emel)}
        ${field('Alamat Surat-Menyurat', application.alamat)}
        ${field('Lesen Memandu', application.lesen.join(', ') || 'Tiada')}
        ${field('Status Perkhidmatan Awam', application.status_awam)}
      </div>`)}
      ${section('C. Keputusan SPM / SVM', `<div class="report-grid mb-3">
        ${field('Tahun Peperiksaan', application.spm_tahun)}
        ${field('Bahasa Melayu', `Gred ${application.spm_bm}`)}
        ${field('Sejarah', `Gred ${application.spm_sejarah}`)}
      </div><h4 class="text-xs font-bold uppercase text-slate-700 mb-2">Subjek Lain</h4>${subjects}`)}
      ${section('D. Kelayakan Pengajian Tinggi', `<div class="report-grid">
        ${field('Tahap Kelayakan', application.ipt_tahap)}
        ${field('Institusi / Universiti', application.ipt_nama)}
        ${field('Bidang Pengkhususan', application.ipt_bidang)}
        ${field('CGPA / Purata Nilai Gred', application.ipt_cgpa)}
      </div>`)}
      ${section('E. Pengalaman Kerja', experiences)}
      ${section('F. Dokumen Sokongan', `<table class="report-table text-sm"><thead><tr><th>Jenis Dokumen</th><th>Nama Fail</th></tr></thead><tbody>${documents}</tbody></table>`)}
      <p class="text-xs text-slate-500 text-center">Salinan maklumat yang dihantar melalui Sistem e-Perjawatan MDPP. Simpan No. Rujukan untuk menyemak status permohonan.</p>
    </article>`
  $('#receipt-modal').classList.remove('hidden')
}

function closeReceipt() {
  closeModal('receipt-modal')
  showStep(1)
  switchTab('semak')
  if (lastReceipt) {
    $('#status-ic').value = lastReceipt.ic
    $('#status-ref').value = lastReceipt.ref
  }
}

/* ------------------------------------------------------------------ status check */

const STATUS_STYLE = {
  'Permohonan sedang diproses': 'bg-amber-100 text-amber-800 border-amber-300',
  'Dipanggil temu duga': 'bg-blue-100 text-blue-800 border-blue-300',
  'Permohonan diterima': 'bg-emerald-100 text-emerald-800 border-emerald-300',
  'Permohonan ditolak': 'bg-red-100 text-red-800 border-red-300',
  'PERMOHONAN DITERIMA': 'bg-blue-100 text-blue-800 border-blue-300',
  'DALAM PROSES TAPISAN': 'bg-amber-100 text-amber-800 border-amber-300',
  'DIPANGGIL TEMU DUGA': 'bg-emerald-100 text-emerald-800 border-emerald-300',
  DITAWARKAN: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  'TIDAK BERJAYA': 'bg-slate-200 text-slate-700 border-slate-300',
  DEFAULT: 'bg-slate-200 text-slate-700 border-slate-300',
}

async function checkStatus(e) {
  e.preventDefault()
  const box = $('#status-result-container')
  const btn = $('#status-btn')
  const ic = $('#status-ic').value.trim()
  const ref = $('#status-ref').value.trim().toUpperCase()
  box.classList.remove('hidden')

  if (!isConfigured) {
    box.innerHTML = notFound('Sambungan pangkalan data belum ditetapkan.')
    return
  }
  btn.disabled = true
  box.innerHTML = '<p class="text-center text-sm text-slate-500"><i class="fas fa-spinner fa-spin mr-2"></i>Menyemak...</p>'

  const { data, error } = await supabaseClient.rpc('semak_status', { p_ic: ic, p_ref: ref })
  setTimeout(() => (btn.disabled = false), 1500) // small cool-down against rapid guessing

  if (error) {
    console.error(error)
    box.innerHTML = notFound('Sistem tidak dapat dihubungi sekarang. Sila cuba lagi sebentar.')
    return
  }
  if (!data) {
    box.innerHTML = notFound("Sila pastikan No. Kad Pengenalan (12 digit tanpa '-') dan No. Rujukan dimasukkan dengan betul.")
    return
  }

  box.innerHTML = `
    <div class="bg-slate-50 rounded-2xl border border-slate-200 p-6 space-y-4">
      <div class="flex flex-wrap justify-between items-center gap-2 border-b border-slate-200 pb-4">
        <div>
          <span class="text-xs text-slate-500 block">No. Rujukan: <strong>${esc(data.ref_no)}</strong></span>
          <h3 class="text-lg font-extrabold text-slate-900">${esc(data.nama)}</h3>
        </div>
        <span class="px-4 py-1.5 rounded-full text-xs font-extrabold border ${STATUS_STYLE[data.status] || STATUS_STYLE.DEFAULT}">${esc(data.status)}</span>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <div><span class="text-xs text-slate-500 block">Jawatan Dipohon:</span><span class="font-bold text-slate-800">${esc(data.jawatan)}</span></div>
        <div><span class="text-xs text-slate-500 block">Tarikh Permohonan:</span><span class="font-bold text-slate-800">${esc(fmtDateTime(data.tarikh_mohon))}</span></div>
      </div>
      <div class="bg-white p-4 rounded-xl border border-slate-200 text-xs text-slate-700 leading-relaxed">
        <strong class="block text-slate-900 mb-1">Catatan Bahagian Perjawatan MDPP:</strong>
        ${esc(data.catatan)}
      </div>
    </div>`
}

const notFound = (msg) => `
  <div class="bg-red-50 border border-red-200 rounded-xl p-5 text-center">
    <i class="fas fa-times-circle text-red-500 text-2xl mb-2"></i>
    <p class="font-bold text-slate-900 text-sm">Rekod Permohonan Tidak Ditemui</p>
    <p class="text-xs text-slate-600 mt-1">${esc(msg)}</p>
  </div>`

/* ------------------------------------------------------------------ wiring */

function seedDynamicRows() {
  addSpmRow('Bahasa Inggeris', 'B')
  addSpmRow('Matematik', 'C')
  addExperienceRow()
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab],[data-step],[data-job-detail],[data-job-apply],[data-close]')
  if (!t) return
  if (t.dataset.tab) return switchTab(t.dataset.tab)
  if (t.dataset.step) return goStep(Number(t.dataset.step))
  if (t.dataset.jobDetail) return openJobModal(t.dataset.jobDetail)
  if (t.dataset.jobApply) return applyDirect(t.dataset.jobApply)
  if (t.dataset.close) return closeModal(t.dataset.close)
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal('job-modal')
})
$('#job-modal').addEventListener('click', (e) => {
  if (e.target.id === 'job-modal') closeModal('job-modal')
})

$('#mobile-menu-btn').addEventListener('click', () => {
  const menu = $('#mobile-menu')
  menu.classList.toggle('hidden')
  $('#mobile-menu-btn').setAttribute('aria-expanded', String(!menu.classList.contains('hidden')))
})

$('#search-job').addEventListener('input', filterJobs)
$('#filter-kumpulan').addEventListener('change', filterJobs)
$('#filter-taraf').addEventListener('change', filterJobs)

$('#input-ic').addEventListener('input', parseIC)
$('#input-telefon').addEventListener('input', validatePhone)
$('#input-jawatan-1').addEventListener('change', validateJawatan2)
$('#input-jawatan-2').addEventListener('change', validateJawatan2)
$('#input-spm-bm').addEventListener('change', validateBM)
$('#status-ic').addEventListener('input', (e) => (e.target.value = e.target.value.replace(/\D/g, '')))

$('#add-spm-row').addEventListener('click', () => addSpmRow())
$('#add-exp-row').addEventListener('click', addExperienceRow)
$$('.doc-input').forEach((i) => i.addEventListener('change', () => onFileChange(i)))

$('#application-form').addEventListener('submit', submitApplication)
$('#status-form').addEventListener('submit', checkStatus)
$('#print-btn').addEventListener('click', () => window.print())
$('#receipt-done-btn').addEventListener('click', closeReceipt)

seedDynamicRows()
loadData()
