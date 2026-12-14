// Graph invariants of the flagship workflow templates (spec 2026-12-14, table "What is taken from the skills").
//
// Plain CommonJS on purpose: the jest suite of the module (`test/flagship-graph.test.js`) requires it, and the
// builder tests (`templates/_build/test`, node:test) require it too, so one definition serves both. Every function
// takes the parsed workflow JSON and returns a list of violations (empty when sound). Nothing here changes a file.

const TN_PREFIX = '@turbo-notify/n8n-nodes-turbo-notify.';
const AGENT_TYPE = '@n8n/n8n-nodes-langchain.agent';
const AGENT_TOOL_TYPE = '@n8n/n8n-nodes-langchain.agentTool';
const SWITCH_TYPE = 'n8n-nodes-base.switch';
const STICKY_TYPE = 'n8n-nodes-base.stickyNote';

/** Operations of the Turbo Notify node that only read. Anything else can change the world and must not be a tool. */
const READ_OPERATIONS = new Set(['get', 'getMany', 'getQuota', 'getStatus']);

/** Operations that put a message on WhatsApp: each must carry an idempotency key (a retry must not send twice). */
const SENDING_OPERATIONS = new Set([
	'sendText',
	'sendMedia',
	'sendLocation',
	'sendContactCard',
	'sendLinkButton',
	'sendCalendarEvent',
	'reply',
]);

const byName = (workflow) => new Map(workflow.nodes.map((node) => [node.name, node]));

/** Every [fromName, connectionType, toName] edge. */
function edges(workflow) {
	const list = [];
	for (const [from, byType] of Object.entries(workflow.connections ?? {})) {
		for (const [type, outputs] of Object.entries(byType)) {
			for (const output of outputs) for (const target of output ?? []) list.push([from, type, target.node]);
		}
	}
	return list;
}

const isTurboNotify = (node) => node.type === `${TN_PREFIX}turboNotify`;

/** A Turbo Notify node wired as an AI tool with an operation that is not a plain read: the model could send. */
function modelCanActThroughTurboNotify(workflow) {
	const nodes = byName(workflow);
	const violations = [];
	for (const [from, type, to] of edges(workflow)) {
		if (type !== 'ai_tool') continue;
		const node = nodes.get(from);
		if (!node || !isTurboNotify(node)) continue;
		const operation = node.parameters?.operation;
		if (!READ_OPERATIONS.has(operation)) {
			violations.push(`"${from}" (${node.parameters?.resource ?? '?'}.${operation ?? '?'}) is a tool of "${to}" but is not a read operation`);
		}
	}
	return violations;
}

/** An agent tool or agent that has any tool attached (used for the tool less writer). */
function agentHasTools(workflow, agentName) {
	const attached = edges(workflow).filter(([, type, to]) => type === 'ai_tool' && to === agentName).map(([from]) => from);
	return attached.length ? [`"${agentName}" has tools attached: ${attached.join(', ')}`] : [];
}

/** Every Switch has a fallback output: a role or status nobody foresaw must go somewhere visible, not nowhere. */
function switchesWithoutFallback(workflow) {
	return workflow.nodes
		.filter((node) => node.type === SWITCH_TYPE && node.parameters?.options?.fallbackOutput !== 'extra')
		.map((node) => `Switch "${node.name}" has no fallback output`);
}

/** Every sending operation sets an idempotency key built from an expression (not a constant). */
function sendsWithoutIdempotencyKey(workflow) {
	return workflow.nodes
		.filter((node) => isTurboNotify(node) && node.parameters?.resource === 'message' && SENDING_OPERATIONS.has(node.parameters?.operation))
		.filter((node) => {
			const key = node.parameters?.options?.idempotencyKey;
			return typeof key !== 'string' || !key.startsWith('=') || !key.includes('{{');
		})
		.map((node) => `"${node.name}" (${node.parameters.operation}) has no expression idempotency key`);
}

/** Strings a template must never carry: keys, tokens, URLs with a secret, long digit runs that look like a phone. */
function secretsAndPhones(workflow) {
	const text = JSON.stringify(workflow, (key, value) => (key === 'content' ? undefined : value));
	const found = [];
	const rules = [
		[/sk-[A-Za-z0-9_-]{16,}/, 'an OpenAI style key'],
		[/xi-api-key"\s*:\s*"(?!=)[^"]{8,}/, 'a literal ElevenLabs key header'],
		[/tn_(?:live|test)_[A-Za-z0-9]{6,}/, 'a Turbo Notify key'],
		[/Bearer\s+[A-Za-z0-9._-]{16,}/, 'a bearer token'],
		[/https?:\/\/[^"\s]*[?&](?:token|key|secret|signature)=[^"\s&]+/i, 'a URL that carries a secret'],
		[/\+?\d{8,}/, 'a run of 8 or more digits (looks like a phone number)'],
	];
	for (const [pattern, label] of rules) if (pattern.test(text)) found.push(`the file contains ${label}`);
	return found;
}

/** Sticky rules of the n8n library that are mechanical (the words are checked by the template tests). */
function stickyShape(workflow) {
	const notes = workflow.nodes.filter((node) => node.type === STICKY_TYPE);
	const yellow = notes.filter((node) => node.parameters?.color === 1);
	const violations = [];
	if (yellow.length !== 1) violations.push(`expected exactly one yellow overview note, found ${yellow.length}`);
	for (const note of notes.filter((node) => node.parameters?.color === 3)) {
		if (!/Warning:/.test(note.name)) violations.push(`red note "${note.name}" is not named after the node it covers`);
	}
	return violations;
}

/** Agent nodes that are the final writer must declare so, by name, in `agents` of the flagship manifest. */
function agentNames(workflow) {
	return workflow.nodes.filter((node) => node.type === AGENT_TYPE || node.type === AGENT_TOOL_TYPE).map((node) => node.name);
}

module.exports = {
	READ_OPERATIONS,
	SENDING_OPERATIONS,
	agentHasTools,
	agentNames,
	edges,
	modelCanActThroughTurboNotify,
	secretsAndPhones,
	sendsWithoutIdempotencyKey,
	stickyShape,
	switchesWithoutFallback,
};
