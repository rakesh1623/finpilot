import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Use Git's index rather than a filesystem walk: local ignored .env files are OK.
const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' }).trim();
const normalize = path => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
if (normalize(top) !== normalize(root)) throw new Error('Expected one Git repository rooted at finpilot/');
const files = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).split('\0').filter(Boolean));
const required = [
    '.github/workflows/finpilot-ci.yml', '.github/scripts/check-repository.mjs', '.github/scripts/frontend-gate.mjs',
    'backend/package.json', 'backend/package-lock.json', 'backend/prisma/schema.prisma',
    'backend/scripts/security-gate.mjs', 'backend/scripts/security-test.env',
    'frontend/package.json', 'frontend/package-lock.json',
    'frontend/tests/performance-contract.test.mjs', 'frontend/tests/performance-runtime.test.mjs',
];
const missing = required.filter(file => !files.has(file));
// This is a filename safeguard, NOT a content-based secret scanner.
const suspect = [...files].filter(file => {
    const name = file.split('/').at(-1);
    return /^\.env(?:\.|$)/i.test(name) && !/\.(?:example|sample|template)$/i.test(name);
});
if (missing.length) console.error('Required tracked files missing:\n' + missing.join('\n'));
if (suspect.length) console.error('Tracked environment files must be reviewed and removed from the index:\n' + suspect.join('\n'));
if (missing.length || suspect.length) process.exitCode = 1;
else console.log('Repository preflight passed: required tracked files present; no disallowed .env filenames.');
