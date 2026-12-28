import assert from 'assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import { formatVersionLabel } from '../../src/client/src/utils/app-version';

// @group UnitTests : Footer version label formatting
assert.equal(formatVersionLabel('1.11.0'), 'v1.11.0');
assert.equal(formatVersionLabel('v1.11.0'), 'v1.11.0');
assert.equal(formatVersionLabel(' 1.11.0 '), 'v1.11.0');

// @group EdgeCases : Missing version fallback
assert.equal(formatVersionLabel(''), 'v...');
assert.equal(formatVersionLabel(null), 'v...');
assert.equal(formatVersionLabel(undefined), 'v...');

// the newest entry of "What's new" is the version that is installed
const root = path.resolve(__dirname, '../..'), read = (f: string) => readFileSync(path.join(root, f), 'utf8'), version = JSON.parse(read('package.json')).version as string;
assert.match(version, /^\d+\.\d+\.\d+-abdullah\.\d+$/); assert.equal(/version: (\d+)/.exec(read('src/client/src/components/WhatsNew.tsx'))![1], version.split('.').pop());

console.log('app-version tests passed');
