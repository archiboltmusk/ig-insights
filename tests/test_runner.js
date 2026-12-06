import { runParserTests } from './parser.test.js';

const out = document.getElementById('test-output');
try {
  const results = await runParserTests();
  out.textContent = `${results.join('\n')}\n\nAll ${results.length} test suites passed.`;
} catch (err) {
  out.textContent = `TEST FAILED:\n${err.stack || err.message}`;
}
