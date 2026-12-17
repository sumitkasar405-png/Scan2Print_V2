const fs = require('fs');
const path = require('path');

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (file.endsWith('.ts') && !file.endsWith('.spec.ts')) fix(file);
  }
}

function fix(file) {
  const code = fs.readFileSync(file, 'utf8');
  if (!code.includes('@Component(') || code.includes('changeDetection:')) return;
  const next = code
    .replace(/import\s*\{(?=[^}]*\}\s*from\s*['"]@angular\/core['"])/, 'import { ChangeDetectionStrategy,')
    .replace(/@Component\(\{/, '@Component({\n  changeDetection: ChangeDetectionStrategy.Eager,');
  fs.writeFileSync(file, next);
  console.log('Fixed', file);
}

walk(path.join(__dirname, 'src', 'app'));