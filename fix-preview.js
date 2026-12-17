const fs = require('fs');

for (const name of ['dashboard', 'pending-queue', 'completed-queue', 'upload-requests']) {
  const base = `${__dirname}/src/app/features/${name}/${name}`;
  const code = fs.readFileSync(base + '.ts', 'utf8');
  const next = code.replace(
    /const pdfBlob = new Blob\(\[(\w+)\], \{ type: 'application\/pdf' \}\);/g,
    (_, file) => `const ext = String(this.viewerFileName).split('.').pop()?.toLowerCase() || '';
        const types: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
        const pdfBlob = types[ext]
          ? new Blob([${file}], { type: types[ext] })
          : new Blob(['Preview is not available for this file type.'], { type: 'text/plain' });`
  );
  if (next === code) { console.log('No change', name); continue; }
  fs.writeFileSync(base + '.ts', next);

  const html = fs.readFileSync(base + '.html', 'utf8');
  fs.writeFileSync(base + '.html', html.replace('<div class="viewer-file-icon">PDF</div>', '<div class="viewer-file-icon">FILE</div>'));
  console.log('Fixed', name);
}