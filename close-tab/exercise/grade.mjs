import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const key = JSON.parse(readFileSync(new URL('key.json', import.meta.url)));

export function grade(answers) {
  if (!Array.isArray(answers) || answers.length !== key.length) throw Error('Expected seven answers');
  return key.map(({ record, rule, verdict }, i) => ({
    record, pass: record === answers[i]?.record && rule === answers[i]?.rule && verdict === answers[i]?.verdict
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const scores = grade(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  console.table(scores);
  if (scores.some(x => !x.pass)) process.exitCode = 1;
}
