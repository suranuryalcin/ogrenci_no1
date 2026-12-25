import { STUDENTS, KEY_STUDENT_NO } from '../data/students.js';

export function evaluate(studentAnswers, keyAnswers) {
  const total = keyAnswers.filter(a => typeof a === 'number').length;
  let correct = 0, wrong = 0, blank = 0, dup = 0;
  const details = [];

  for (let q = 0; q < 25; q++) {
    const k = keyAnswers[q];
    const s = studentAnswers[q];

    if (typeof k !== 'number') {
      details.push({ q, status: 'SKIP' });
      continue;
    }
    if (s === null) { blank++; details.push({ q, status: 'BLANK' }); }
    else if (s === 'DUP') { dup++; wrong++; details.push({ q, status: 'DUP' }); }
    else if (s === k) { correct++; details.push({ q, status: 'CORRECT' }); }
    else { wrong++; details.push({ q, status: 'WRONG' }); }
  }

  const score = total > 0 ? (correct / total) * 100 : 0;
  return { score: Math.round(score * 100) / 100, correct, wrong, blank, dup, total, details };
}

export function resolveStudentName(no, manualName) {
  const cleanNo = String(no || '').trim();
  if (cleanNo === KEY_STUDENT_NO) return 'CEVAP ANAHTARI';
  if (STUDENTS[cleanNo]) return STUDENTS[cleanNo];
  return manualName || null;
}