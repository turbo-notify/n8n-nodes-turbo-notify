// The Portuguese templates are generated from the same logic as the English ones. These tests hold the two together:
// same nodes and wiring, same settings, and no English left in what a person reads.
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');

const root = join(__dirname, '..', 'templates');
const read = (slug) => JSON.parse(readFileSync(join(root, slug, 'workflow.json'), 'utf8'));
const translated = readdirSync(root).filter((name) => name.endsWith('-pt-br'));

const isSticky = (node) => node.type === 'n8n-nodes-base.stickyNote';
// The first line to a counterpart who writes in another language stays in English, on purpose.
const ENGLISH_ON_PURPOSE = ['Hello, I am the personal assistant of ', ' and I am writing on their behalf.'];
const ENGLISH = /\b(the|you|your|is|are|was|not|send|with)\b/i;

/** Every text a Code node or an expression holds as a string literal. */
function literals(code) {
	const out = [];
	(function walk(node) {
		if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) out.push(node.text);
		ts.forEachChild(node, walk);
	})(ts.createSourceFile('node.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS));
	return out;
}

function textsOf(key, value) {
	if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => textsOf(k, v));
	if (typeof value !== 'string') return [];
	if (key === 'jsCode') return literals(value);
	if (value.startsWith('={{') && value.endsWith('}}') && !value.slice(3, -2).includes('{{')) return literals(`(${value.slice(3, -2)})`);
	return [value];
}

describe('Portuguese templates match their English twin', () => {
	it('covers both flagship templates', () => {
		expect(translated).toHaveLength(2);
	});

	describe.each(translated)('%s', (slug) => {
		const pt = read(slug);
		const en = read(slug.replace(/-pt-br$/, ''));
		const shape = (workflow) => workflow.nodes.map((n) => ({ name: n.name, type: n.type, typeVersion: n.typeVersion, disabled: Boolean(n.disabled), onError: n.onError ?? '' }));
		const settings = (workflow) => workflow.nodes.find((n) => n.name === 'Your settings').parameters.assignments.assignments;

		it('has the same nodes and the same wiring', () => {
			expect(shape(pt)).toEqual(shape(en));
			expect(pt.connections).toEqual(en.connections);
		});

		it('has its own name and node ids, so both languages live in one n8n', () => {
			expect(pt.name).not.toBe(en.name);
			const ids = new Set(en.nodes.flatMap((n) => [n.id, n.webhookId].filter(Boolean)));
			expect(pt.nodes.flatMap((n) => [n.id, n.webhookId].filter(Boolean)).filter((id) => ids.has(id))).toEqual([]);
		});

		it('keeps every setting and explains it', () => {
			expect(settings(pt).map((a) => a.name)).toEqual(settings(en).map((a) => a.name));
			const notes = pt.nodes.find((n) => n.name === 'Your settings').notes.split('\n');
			for (const { name } of settings(pt)) expect(notes.some((line) => line.startsWith(`${name}: `))).toBe(true);
		});

		it('leaves no English sentence in what a person or a model reads', () => {
			const found = [];
			for (const node of pt.nodes) {
				const texts = isSticky(node) ? [node.parameters.content] : textsOf('', node.parameters).concat(node.notes ?? []);
				const names = new Set(pt.nodes.map((n) => n.name));
				for (const text of texts) {
					// Node names, the word list that the matching ignores, and commands, setting names and product names are not prose.
					if (names.has(text) || text.startsWith('a o as os ') || ENGLISH_ON_PURPOSE.includes(text)) continue;
					const prose = text.replace(/"[^"\n]*"|`[^`\n]*`|\$\('[^']*'\)|Your settings|Use Responses API|Execute workflow|Error workflow/g, '');
					if (/\s/.test(prose.trim()) && ENGLISH.test(prose)) found.push(`${node.name}: ${text.slice(0, 120)}`);
				}
			}
			expect(found).toEqual([]);
		});
	});
});
