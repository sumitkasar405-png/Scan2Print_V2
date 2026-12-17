const fs = require('fs');

for (const name of ['dashboard', 'pending-queue', 'completed-queue', 'upload-requests']) {
  const base = `${__dirname}/src/app/features/${name}/${name}`;
  let html = fs.readFileSync(base + '.html', 'utf8');
  if (html.includes('class="viewer-image"')) { console.log('Already fixed', name); continue; }

  const image = `['.jpg', '.jpeg', '.png'].includes(viewerFileName.slice(viewerFileName.lastIndexOf('.')).toLowerCase())`;
  const next = html.replace(/<iframe\b([\s\S]*?)(\/?>\s*<\/iframe>)/, (tag) =>
    `<img class="viewer-image" *ngIf="${image}" [src]="viewerBlobUrl" [alt]="viewerFileName"
          style="display: block; width: 100%; height: 100%; object-fit: contain;">
        ${tag.replace('<iframe', `<iframe *ngIf="!${image}"`)}`);
  if (next === html) { console.log('No preview found in', name); continue; }
  fs.writeFileSync(base + '.html', next);

  const ts = fs.readFileSync(base + '.ts', 'utf8');
  fs.writeFileSync(base + '.ts', ts.replace(/private\s+viewerBlobUrl/, 'viewerBlobUrl'));
  console.log('Fixed', name);
}