// Copies the single measurement engine (backend/src/engine) into web and mobile so all three compute identically.
const fs = require('fs'); const path = require('path');
const src = path.join(__dirname, '../backend/src/engine');
for (const dest of ['../web/lib/engine', '../mobile/src/engine']) {
  const d = path.join(__dirname, dest);
  fs.mkdirSync(d, { recursive: true });
  for (const f of ['expr.js', 'activity.js']) fs.copyFileSync(path.join(src, f), path.join(d, f));
  console.log('engine →', dest);
}
