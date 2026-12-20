/**
 * Turns a built workflow into another language without copying any logic.
 *
 * The English workflow is built first, then only what a person reads is replaced:
 *   - `swaps`: pieces of source (string literals, or a whole small expression) inside Code nodes and expressions,
 *     including the functions embedded from `logic.cjs`. Each pair must match at least once, so a text that changes
 *     in the English source stops the build instead of staying untranslated.
 *   - `fields`: whole parameters written as prose (prompts, tool descriptions, sample rows).
 *   - `outputs`: the names of the Switch outputs shown on the canvas. It must name every one of them.
 *   - `settings` and `settingNotes`: the values a person edits and their explanations. Both must name every setting.
 *   - `notes`: every sticky note of the canvas.
 * The test scenarios use `swapSources` the same way, so there is one scenario per flow too.
 * The English path never calls this, so the English file cannot change because of it.
 */
import { KINDS, uuidFor } from './builder.mjs';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

/** Every string of a parameters tree, with a way to write it back. */
function strings(value, key, holder, out = []) {
	if (typeof value === 'string') out.push({ key, value, set: (next) => (holder[key] = next) });
	else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) strings(v, k, value, out);
	return out;
}

/** Code and expressions: the only places where a swap applies. */
const isSource = (entry) => entry.key === 'jsCode' || entry.value.startsWith('=');

/**
 * Replaces every piece of `text` in one pass: the longest first (a short piece never cuts a longer one apart), and a
 * translation is never translated again. A piece not found in ANY of the texts is an error.
 */
export function swapSources(texts, swaps) {
	const ordered = [...swaps].sort((a, b) => b[0].length - a[0].length);
	const unused = ordered.filter(([from]) => !texts.some((text) => text.includes(from)));
	if (unused.length) throw new Error(`localize: ${unused.length} swap(s) match nothing:\n${unused.map(([from]) => from).join('\n')}`);
	return texts.map((source) => {
		const done = [];
		let text = source;
		for (const [from, to] of ordered) {
			if (!text.includes(from)) continue;
			text = text.split(from).join(`\u0000${done.length}\u0000`);
			done.push(to);
		}
		return text.replace(/\u0000(\d+)\u0000/g, (match, i) => done[Number(i)]);
	});
}

function sameKeys(label, expected, given) {
	const missing = expected.filter((k) => !(k in given));
	const extra = Object.keys(given).filter((k) => !expected.includes(k));
	if (missing.length || extra.length) throw new Error(`localize: ${label}: missing [${missing}], unknown [${extra}]`);
}

export function localize(workflow, locale) {
	const nodes = [...workflow.nodes.values()];
	const sticky = (node) => node.type === KINDS.stickyNote[0];
	workflow.name = locale.name;

	const sources = nodes.filter((node) => !sticky(node)).flatMap((node) => strings(node.parameters, 'parameters', node)).filter(isSource);
	swapSources(sources.map((entry) => entry.value), locale.swaps).forEach((value, i) => sources[i].set(value));

	for (const [name, values] of Object.entries(locale.fields)) {
		const node = workflow.nodes.get(name);
		if (!node) throw new Error(`localize: no node named "${name}"`);
		for (const [path, value] of Object.entries(values)) {
			const keys = path.split('.');
			const last = keys.pop();
			const holder = keys.reduce((at, k) => at?.[k], node.parameters);
			if (!holder || !(last in holder)) throw new Error(`localize: "${name}" has no parameter ${path}`);
			holder[last] = value;
		}
	}

	const labels = nodes
		.filter((node) => node.type === KINDS.switch[0])
		.flatMap((node) => [
			...node.parameters.rules.values.map((rule) => ({ holder: rule, key: 'outputKey' })),
			{ holder: node.parameters.options, key: 'renameFallbackOutput' },
		]);
	sameKeys('outputs', [...new Set(labels.map(({ holder, key }) => holder[key]))], locale.outputs);
	for (const { holder, key } of labels) holder[key] = locale.outputs[holder[key]];

	const settings = workflow.nodes.get('Your settings');
	const assignments = settings.parameters.assignments.assignments;
	const names = assignments.map((a) => a.name);
	sameKeys('settings', names, locale.settings);
	sameKeys('settingNotes', names, locale.settingNotes);
	for (const assignment of assignments) assignment.value = locale.settings[assignment.name];
	settings.notes = names.map((k) => `${k}: ${locale.settingNotes[k]}`).join('\n');

	sameKeys('notes', nodes.filter(sticky).map((node) => node.name), locale.notes);
	for (const node of nodes.filter(sticky)) {
		const note = locale.notes[node.name];
		const { content, height } = typeof note === 'string' ? { content: note } : note;
		node.parameters.content = content;
		if (height) node.parameters.height = height;
	}

	// Its own ids, so both languages can live in the same n8n.
	for (const node of nodes) {
		node.id = uuidFor(`${locale.name}/${node.name}`);
		if (node.webhookId) node.webhookId = locale.webhookId;
		if (node.parameters.jsCode) new AsyncFunction(node.parameters.jsCode);
	}
	return workflow;
}
