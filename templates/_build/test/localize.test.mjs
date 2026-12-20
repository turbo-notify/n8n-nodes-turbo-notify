// node --test templates/_build/test
// One generator makes both languages: the Portuguese file on disk is what the generator makes today, a text that stops
// existing in the English source stops the build, and a translation is never translated again.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build as attendant } from '../attendant/build.mjs';
import { build as assistant } from '../assistant/build.mjs';
import { swapSources } from '../lib/localize.mjs';

const templates = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

for (const [slug, build] of [
	['whatsapp-virtual-attendant-with-knowledge-and-handoff', attendant],
	['whatsapp-personal-assistant-errands-with-owner-approval', assistant],
]) {
	test(`${slug}: the Portuguese workflow on disk is what the generator makes`, () => {
		assert.equal(readFileSync(join(templates, `${slug}-pt-br`, 'workflow.json'), 'utf8'), build('pt-br').serialize());
	});

	test(`${slug}: the English build does not depend on the Portuguese tables`, () => {
		const english = build('en');
		build('pt-br');
		assert.equal(build('en').sha256(), english.sha256());
	});
}

test('a swap that matches nothing stops the build', () => {
	assert.throws(() => swapSources(['one two'], [['three', '3']]), /1 swap\(s\) match nothing/);
});

test('swaps apply longest first, in one pass, and a translation is not translated again', () => {
	assert.deepEqual(swapSources(["'Send now' and 'Send'"], [["'Send'", "'Enviar'"], ["'Send now'", "'Enviar agora'"]]), ["'Enviar agora' and 'Enviar'"]);
	assert.deepEqual(swapSources(['a b'], [['a', 'b'], ['b', 'c']]), ['b c']);
});
