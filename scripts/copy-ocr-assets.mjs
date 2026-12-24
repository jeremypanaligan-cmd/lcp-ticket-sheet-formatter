import { copyFileSync, mkdirSync } from 'node:fs';

const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'public/tesseract/worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'public/tesseract/tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'public/tesseract/lang/eng.traineddata.gz'],
];

mkdirSync('public/tesseract/lang', { recursive: true });
for (const [from, to] of files) {
  copyFileSync(from, to);
  console.log(`copied ${to}`);
}
