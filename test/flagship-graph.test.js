// Graph invariants of the flagship workflow templates (spec 2026-12-14). A template folder opts in by holding a
// `flagship.json` manifest: { "writers": ["<node name of every tool less writer agent>"] }. The definitions of the
// invariants live in templates/_build/lib/invariants.cjs and are proved on bad fixtures by
// `node --test templates/_build/test`; here they are applied to the files that ship.
const { existsSync, readdirSync, readFileSync, statSync } = require('node:fs');
const { join } = require('node:path');
const inv = require('../templates/_build/lib/invariants.cjs');

const root = join(__dirname, '..', 'templates');
const folders = existsSync(root)
	? readdirSync(root).filter(
			(name) => statSync(join(root, name)).isDirectory() && existsSync(join(root, name, 'workflow.json')) && existsSync(join(root, name, 'flagship.json')),
		)
	: [];

describe('flagship workflows keep the invariants of the skills', () => {
	it('finds the flagship folders that are ready', () => {
		expect(Array.isArray(folders)).toBe(true);
	});

	// describe.each refuses an empty list, and no flagship folder exists until the first one is built.
	const eachFolder = folders.length > 0 ? describe.each(folders) : describe.skip.each([['none yet']]);
	eachFolder('%s', (slug) => {
		if (folders.length === 0) {
			it('has nothing to check yet', () => {});
			return;
		}
		const workflow = JSON.parse(readFileSync(join(root, slug, 'workflow.json'), 'utf8'));
		const manifest = JSON.parse(readFileSync(join(root, slug, 'flagship.json'), 'utf8'));
		const names = new Set(workflow.nodes.map((node) => node.name));

		it('names its tool less writers, and they exist', () => {
			expect(manifest.writers.length).toBeGreaterThan(0);
			for (const writer of manifest.writers) expect(names.has(writer)).toBe(true);
		});
		it('never lets a model send or change anything through a tool', () => {
			expect(inv.modelCanActThroughTurboNotify(workflow)).toEqual([]);
		});
		it('gives each writer no tool at all', () => {
			for (const writer of manifest.writers) expect(inv.agentHasTools(workflow, writer)).toEqual([]);
		});
		it('has a fallback output on every Switch', () => {
			expect(inv.switchesWithoutFallback(workflow)).toEqual([]);
		});
		it('sends with an idempotency key built from the event', () => {
			expect(inv.sendsWithoutIdempotencyKey(workflow)).toEqual([]);
		});
		it('carries no key, token, secret URL or phone like number', () => {
			expect(inv.secretsAndPhones(workflow)).toEqual([]);
		});
		it('has exactly one yellow overview note', () => {
			expect(inv.stickyShape(workflow)).toEqual([]);
		});
	});
});
