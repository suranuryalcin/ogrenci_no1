import { openCamera, toggleTorch } from './camera.js';
import { readFrame, ThreeStageVerifier } from './reader.js';
import { evaluate, resolveStudentName } from './evaluate.js';
import {
  saveKey, getKey, deleteKey,
  getResults, saveResult, clearResults
} from './storage.js';
import { exportResultsCsv } from './export.js';
import { KEY_STUDENT_NO } from '../data/students.js';

const $ = (sel) => document.querySelector(sel);
const video = $('#camera');
const canvas = $('#frame');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

const threeStageToggle = $('#threeStage');
const tabButtons = document.querySelectorAll('.tabs button');
const tabSections = document.querySelectorAll('.tab');

let stream = null;
let scanning = false;
let torchOn = false;
let mode = null;
let verifier = new ThreeStageVerifier(true);
let lastProcessTime = 0;
const FRAME_INTERVAL = 250;

tabButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    tabButtons.forEach(b => b.classList.toggle('active', b === btn));
    tabSections.forEach(s => s.classList.toggle('active', s.id === `tab-${target}`));
    stopCamera();
  });
});

function showPopup({ type, message, mandatory = false, duration = 0 }) {
  const wrap = document.createElement('div');
  wrap.className = `popup ${type}`;
  const box = document.createElement('div');
  box.className = 'box';
  box.textContent = message;
  wrap.appendChild(box);
  document.body.appendChild(wrap);

  const close = () => wrap.remove();
  if (!mandatory) {
    setTimeout(close, duration || 1500);
  } else {
    const ok = document.createElement('button');
    ok.className = 'btn primary';
    ok.textContent = 'Tamam';
    ok.style.marginTop = '14px';
    ok.addEventListener('click', close);
    box.appendChild(ok);
  }
}

function successPopup(msg) {
  showPopup({ type: 'success', message: msg, mandatory: false, duration: 1500 });
}

function dangerPopup(msg) {
  showPopup({ type: 'danger', message: msg, mandatory: true });
}

async function startCamera(forMode) {
  if (forMode === 'scan' && !getKey()) {
    dangerPopup('Cevap anahtarı okutulmadan öğrenci taraması yapılamaz. Lütfen önce Anahtar sekmesinden cevap anahtarını okutun.');
    return;
  }

  try {
    stream = await openCamera(video, 'environment');
    video.hidden = false;
  } catch (err) {
    video.hidden = true;
    dangerPopup(
      err.message === 'KAMERA_DESTEKLENMIYOR'
        ? 'Bu cihazda kamera erişimi desteklenmiyor.'
        : 'Kamera izni verilmedi. Lütfen tarayıcı ayarlarından kamera iznini açın.'
    );
    return;
  }

  mode = forMode;
  scanning = true;
  verifier.enabled = threeStageToggle.checked;
  verifier.reset();

  const infoEl = mode === 'key' ? $('#keyDisplay') : $('#scanResult');
  infoEl.innerHTML = `
    <div class="status-line">
      📷 Kamera açık — formu kadraja alın.
      <button id="torchBtn" class="btn" style="margin-top:8px">
        ${torchOn ? '🔦 Feneri Kapat' : '🔦 Feneri Aç'}
      </button>
    </div>
  `;

  const torchBtn = $('#torchBtn');
  torchBtn.addEventListener('click', async () => {
    try {
      torchOn = !torchOn;
      await toggleTorch(stream, torchOn);
      torchBtn.textContent = torchOn ? '🔦 Feneri Kapat' : '🔦 Feneri Aç';
    } catch {
      dangerPopup('Bu cihaz fener kontrolünü desteklemiyor.');
      torchOn = false;
    }
  });

  requestAnimationFrame(loop);
}

function stopCamera() {
  scanning = false;
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
  }
  video.srcObject = null;
  video.hidden = true;
  torchOn = false;
}

function processImageData(imageData, forMode, singleShot = false) {
  const result = readFrame(imageData);

  if (result.error === 'WRONG_ORIENTATION') {
    showOrientationWarning();
    verifier.reset();
    return;
  }
  if (result.error === 'MARKER_NOT_FOUND' || result.error === 'HOMOGRAPHY_FAILED') {
    verifier.reset();
    if (singleShot) dangerPopup('Form köşe işaretleri bulunamadı. Lütfen daha net ve tam kadrajlı bir fotoğraf seçin.');
    return;
  }

  if (singleShot) {
    mode = forMode;
    handleCompletedRead(result);
    return;
  }

  const outcome = verifier.push(result);
  if (!outcome.done) {
    if (outcome.restart) return;
    if (outcome.progress) showProgressCheck(outcome.progress);
    return;
  }

  handleCompletedRead(outcome.result);
}

function loop(now) {
  if (!scanning) return;
  requestAnimationFrame(loop);

  if (now - lastProcessTime < FRAME_INTERVAL) return;
  lastProcessTime = now;

  if (video.readyState < 2 || video.videoWidth === 0) return;

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = Math.min(1, 1280 / Math.max(vw, vh));
  canvas.width = Math.round(vw * scale);
  canvas.height = Math.round(vh * scale);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  let imageData;
  try {
    imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return;
  }

  processImageData(imageData, mode, false);
}

function handlePickedFile(file, forMode) {
  if (!file) return;
  if (forMode === 'scan' && !getKey()) {
    dangerPopup('Cevap anahtarı okutulmadan öğrenci taraması yapılamaz.');
    return;
  }

  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    processImageData(imageData, forMode, true);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    dangerPopup('Fotoğraf yüklenemedi.');
  };
  img.src = url;
}

let progressTimer = null;
function showProgressCheck(step) {
  let el = $('#progressCheck');
  if (!el) {
    el = document.createElement('div');
    el.id = 'progressCheck';
    el.className = 'popup success';
    el.innerHTML = '<div class="box"></div>';
    document.body.appendChild(el);
  }
  el.querySelector('.box').textContent = `✔ ${step}/3`;
  el.style.display = 'flex';
  clearTimeout(progressTimer);
  progressTimer = setTimeout(() => { el.style.display = 'none'; }, 1000);
}

let orientationWarnUntil = 0;
function showOrientationWarning() {
  const now = Date.now();
  if (now < orientationWarnUntil) return;
  orientationWarnUntil = now + 2200;

  let el = $('#orientationWarn');
  if (!el) {
    el = document.createElement('div');
    el.id = 'orientationWarn';
    el.className = 'popup danger';
    el.innerHTML = '<div class="box"></div>';
    document.body.appendChild(el);
  }
  el.querySelector('.box').textContent = '⚠️ Formu döndürün. Üst kenar kameranın soluna bakmalıdır.';
  el.style.display = 'flex';
  setTimeout(() => { el.style.display = 'none'; }, 2200);
}

function handleCompletedRead(result) {
  if (mode === 'key') {
    if (result.studentNo !== KEY_STUDENT_NO) {
      dangerPopup('Bu form cevap anahtarı değil. Cevap anahtarı için öğrenci numarası 000000000 olmalıdır.');
      return;
    }
    const validAnswers = result.answers.filter(a => typeof a === 'number').length;
    if (validAnswers === 0) {
      dangerPopup('Cevap anahtarında hiç işaretli soru bulunamadı.');
      return;
    }
    saveKey(result.answers);
    successPopup('✔ Cevap anahtarı başarıyla kaydedildi.');
    renderKey();
    stopCamera();
    return;
  }

  if (result.studentNo === KEY_STUDENT_NO) {
    dangerPopup('Bu form cevap anahtarı. Öğrenci taraması için öğrenci numarası 000000000 olmayan bir form okutun.');
    return;
  }
  if (!result.studentNo) {
    dangerPopup('Öğrenci numarası okunamadı. Lütfen formu düzgün doldurduğunuzdan emin olun.');
    return;
  }
  const key = getKey();
  if (!key) {
    dangerPopup('Cevap anahtarı bulunamadı. Lütfen önce anahtarı okutun.');
    return;
  }

  const evaluation = evaluate(result.answers, key);
  const name = resolveStudentName(result.studentNo, null);
  const record = {
    studentNo: result.studentNo,
    name: name || null,
    score: evaluation.score,
    correct: evaluation.correct,
    wrong: evaluation.wrong,
    blank: evaluation.blank,
    dup: evaluation.dup,
    details: evaluation.details,
    answers: result.answers,
    timestamp: Date.now()
  };

  saveResult(record);
  renderResults();
  successPopup(`✔ ${result.studentNo} — Puan: ${evaluation.score}`);
  renderScanResult(record);
  stopCamera();
}

function renderKey() {
  const key = getKey();
  const el = $('#keyDisplay');
  if (!key) {
    el.innerHTML = '<p class="muted">Henüz cevap anahtarı okutulmadı.</p>';
    return;
  }
  const opts = ['A', 'B', 'C', 'D', 'E'];
  const cards = key.map((a, i) => {
    const label = typeof a === 'number' ? opts[a] : (a === 'DUP' ? 'MÜKERRER' : 'BOŞ');
    const cls = typeof a === 'number' ? 'card-correct' : 'card-blank';
    return `<div class="answer-card ${cls}"><div class="q">${i + 1}</div><div class="a">${label}</div></div>`;
  }).join('');
  el.innerHTML = `<div class="answer-grid">${cards}</div>`;
}

function renderScanResult(record) {
  const opts = ['A', 'B', 'C', 'D', 'E'];
  const cards = record.details.map(d => {
    const q = d.q + 1;
    const s = record.answers[d.q];
    const sLabel = typeof s === 'number' ? opts[s] : (s === 'DUP' ? 'MÜKERRER' : 'BOŞ');
    const cls = {
      CORRECT: 'card-correct',
      WRONG: 'card-wrong',
      BLANK: 'card-blank',
      DUP: 'card-dupe',
      SKIP: 'card-blank'
    }[d.status] || 'card-blank';
    return `<div class="answer-card ${cls}"><div class="q">${q}</div><div class="a">${sLabel}</div></div>`;
  }).join('');

  $('#scanResult').innerHTML = `
    <div class="result-summary">
      <p><b>Öğrenci No:</b> ${record.studentNo}</p>
      <p><b>Ad Soyad:</b> ${record.name || 'Sistemde bulunamadı — elle girin'}</p>
      <p><b>Puan:</b> ${record.score}</p>
      <p><b>Doğru:</b> ${record.correct} • <b>Yanlış:</b> ${record.wrong} • <b>Boş:</b> ${record.blank}</p>
    </div>
    <div class="answer-grid">${cards}</div>
  `;

  if (!record.name) {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <input id="manualName" placeholder="Ad Soyad girin" class="input">
      <button id="saveManualName" class="btn primary">Kaydet</button>
    `;
    $('#scanResult').appendChild(wrap);
    $('#saveManualName').addEventListener('click', () => {
      const val = $('#manualName').value.trim();
      if (!val) return;
      record.name = val;
      const list = getResults();
      const idx = list.findIndex(r => r.timestamp === record.timestamp);
      if (idx >= 0) {
        list[idx].name = val;
        localStorage.setItem('omr_results', JSON.stringify(list));
      }
      renderResults();
      renderScanResult(record);
    });
  }
}

function renderResults() {
  const results = getResults();
  const el = $('#resultsList');
  if (results.length === 0) {
    el.innerHTML = '<p class="muted">Henüz sonuç yok.</p>';
    return;
  }
  el.innerHTML = results.map(r => `
    <div class="result-row">
      <div><b>${r.studentNo}</b> — ${r.name || 'Sistemde bulunamadı'}</div>
      <div>Puan: <b>${r.score}</b> • D: ${r.correct} • Y: ${r.wrong} • B: ${r.blank}</div>
    </div>
  `).join('');
}

$('#openKeyCam').addEventListener('click', () => startCamera('key'));
$('#openScanCam').addEventListener('click', () => startCamera('scan'));

$('#pickKeyPhoto').addEventListener('click', () => $('#keyPhoto').click());
$('#pickScanPhoto').addEventListener('click', () => $('#scanPhoto').click());

$('#keyPhoto').addEventListener('change', (e) => {
  handlePickedFile(e.target.files?.[0], 'key');
  e.target.value = '';
});
$('#scanPhoto').addEventListener('change', (e) => {
  handlePickedFile(e.target.files?.[0], 'scan');
  e.target.value = '';
});

$('#deleteKey').addEventListener('click', () => {
  if (!confirm('Cevap anahtarı silinsin mi? Öğrenci sonuçları korunur.')) return;
  deleteKey();
  renderKey();
  successPopup('✔ Cevap anahtarı silindi.');
});

$('#exportCsv').addEventListener('click', () => {
  const results = getResults();
  if (results.length === 0) {
    dangerPopup('Dışa aktarılacak sonuç yok.');
    return;
  }
  exportResultsCsv(results);
});

$('#clearResults').addEventListener('click', () => {
  if (!confirm('Tüm sonuçlar silinsin mi? Cevap anahtarı korunacaktır.')) return;
  clearResults();
  renderResults();
  successPopup('✔ Sonuçlar silindi.');
});

threeStageToggle.addEventListener('change', () => {
  verifier.enabled = threeStageToggle.checked;
  verifier.reset();
});

renderKey();
renderResults();