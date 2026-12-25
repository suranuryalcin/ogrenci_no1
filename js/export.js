export function exportResultsCsv(results) {
  const header = ['Öğrenci No', 'Ad Soyad', 'Puan', 'Doğru', 'Yanlış', 'Boş', 'Mükerrer'];
  const rows = results.map(r => [
    r.studentNo,
    r.name || '',
    r.score,
    r.correct,
    r.wrong,
    r.blank,
    r.dup
  ]);

  const csv = [header, ...rows]
    .map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(';'))
    .join('\r\n');

  // UTF-8 BOM → Excel Türkçe karakterleri doğru açar
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `omr_sonuclar_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}