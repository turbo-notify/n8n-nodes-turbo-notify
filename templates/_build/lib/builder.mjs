/**
 * Builder for the flagship workflow templates (spec 2026-12-14).
 *
 * A 70 node workflow is generated, never edited by hand. The builder gives:
 *   - deterministic node ids (a hash of the node name), so a rebuild is byte for byte the same file;
 *   - a grid for positions (column, row) instead of pixels;
 *   - sticky notes computed from the nodes they cover (section notes) or from the top left corner (overview);
 *   - named node kinds with the type versions the existing templates already pass on n8n 2.45.5.
 *
 * It does no I/O and has no dependency. `build.mjs` of each template calls it and writes `workflow.json`.
 */
import { createHash } from 'node:crypto';

export const TN_TYPE = '@turbo-notify/n8n-nodes-turbo-notify';
export const CREDENTIAL_PLACEHOLDER = 'REPLACE_WITH_YOUR_CREDENTIAL';

/** short name -> [type, typeVersion] */
export const KINDS = {
	manualTrigger: ['n8n-nodes-base.manualTrigger', 1],
	scheduleTrigger: ['n8n-nodes-base.scheduleTrigger', 1.2],
	webhook: ['n8n-nodes-base.webhook', 2.1],
	errorTrigger: ['n8n-nodes-base.errorTrigger', 1],
	set: ['n8n-nodes-base.set', 3.4],
	code: ['n8n-nodes-base.code', 2],
	if: ['n8n-nodes-base.if', 2.2],
	switch: ['n8n-nodes-base.switch', 3.2],
	merge: ['n8n-nodes-base.merge', 3.2],
	noOp: ['n8n-nodes-base.noOp', 1],
	wait: ['n8n-nodes-base.wait', 1.1],
	splitInBatches: ['n8n-nodes-base.splitInBatches', 3],
	dataTable: ['n8n-nodes-base.dataTable', 1.1],
	dataTableTool: ['n8n-nodes-base.dataTableTool', 1.1],
	httpRequest: ['n8n-nodes-base.httpRequest', 4.2],
	crypto: ['n8n-nodes-base.crypto', 2],
	agent: ['@n8n/n8n-nodes-langchain.agent', 3.1],
	agentTool: ['@n8n/n8n-nodes-langchain.agentTool', 3],
	lmChatOpenAi: ['@n8n/n8n-nodes-langchain.lmChatOpenAi', 1.3],
	outputParserStructured: ['@n8n/n8n-nodes-langchain.outputParserStructured', 1.3],
	memoryBufferWindow: ['@n8n/n8n-nodes-langchain.memoryBufferWindow', 1.3],
	mcpClientTool: ['@n8n/n8n-nodes-langchain.mcpClientTool', 1.2],
	turboNotify: [`${TN_TYPE}.turboNotify`, 1],
	turboNotifyTrigger: [`${TN_TYPE}.turboNotifyTrigger`, 1],
	turboNotifyPollingTrigger: [`${TN_TYPE}.turboNotifyPollingTrigger`, 1],
	stickyNote: ['n8n-nodes-base.stickyNote', 1],
};

/** Credential type each kind needs, filled with a placeholder the user replaces. */
const CREDENTIALS = {
	turboNotify: ['turboNotifyApi', 'Turbo Notify API'],
	turboNotifyTrigger: ['turboNotifyApi', 'Turbo Notify API'],
	turboNotifyPollingTrigger: ['turboNotifyApi', 'Turbo Notify API'],
	lmChatOpenAi: ['openAiApi', 'OpenAI account'],
};

/** Layout of the grid, in canvas pixels. A node icon is about 100 px wide. */
export const GRID = { cellWidth: 240, cellHeight: 160, originX: 0, originY: 0 };
const NODE_BOX = { width: 100, height: 100 };

/** Section notes are white (color 7), the overview yellow (1), a warning red (3). */
export const STICKY = { yellow: 1, red: 3, white: 7 };

export function uuidFor(seed) {
	// No run of more than three digits: a long digit run in a template looks like a phone number to a reviewer and to the
	// phone check of the template tests. A digit that would extend a run of three becomes a hex letter.
	const hex = createHash('sha1')
		.update(String(seed))
		.digest('hex')
		.replace(/\d/g, (digit, at, whole) => (/^\d{3}$/.test(whole.slice(Math.max(0, at - 3), at)) ? 'abcdef'[Number(digit) % 6] : digit));
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export class Workflow {
	constructor({ name, settings } = {}) {
		this.name = name;
		this.settings = settings ?? { executionOrder: 'v1' };
		/** @type {Map<string, object>} name -> node */
		this.nodes = new Map();
		/** @type {Record<string, Record<string, Array<Array<{node: string, type: string, index: number}>>>>} */
		this.connections = {};
	}

	/**
	 * Adds a node. `at` is [column, row] on the grid. Returns the node name, which is what `connect` takes.
	 * `extra` is merged on the node (onError, alwaysOutputData, notes, retryOnFail, webhookId ...).
	 */
	add(kind, name, parameters, at, extra = {}) {
		if (!KINDS[kind]) throw new Error(`unknown node kind "${kind}"`);
		if (this.nodes.has(name)) throw new Error(`two nodes are named "${name}"`);
		const [type, typeVersion] = KINDS[kind];
		const node = {
			parameters: parameters ?? {},
			id: uuidFor(`${this.name}/${name}`),
			name,
			type,
			typeVersion,
			position: this.position(at),
			...extra,
		};
		if (CREDENTIALS[kind]) {
			const [credentialType, credentialName] = CREDENTIALS[kind];
			node.credentials = { [credentialType]: { id: CREDENTIAL_PLACEHOLDER, name: credentialName } };
		}
		this.nodes.set(name, node);
		return name;
	}

	position([column, row]) {
		return [GRID.originX + Math.round(column * GRID.cellWidth), GRID.originY + Math.round(row * GRID.cellHeight)];
	}

	/**
	 * Wires `from` to `to`. `output` is the output index of `from` (a Switch or If has several),
	 * `type` is `main` or an AI connection (`ai_languageModel`, `ai_tool`, `ai_outputParser`, `ai_memory`).
	 */
	connect(from, to, { output = 0, type = 'main', input = 0 } = {}) {
		for (const name of [from, to]) if (!this.nodes.has(name)) throw new Error(`connect: no node named "${name}"`);
		const byType = (this.connections[from] ??= {});
		const outputs = (byType[type] ??= []);
		while (outputs.length <= output) outputs.push([]);
		outputs[output].push({ node: to, type, index: input });
		return to;
	}

	/** Wires a chain a -> b -> c on output 0. */
	chain(...names) {
		for (let i = 0; i < names.length - 1; i++) this.connect(names[i], names[i + 1]);
		return names[names.length - 1];
	}

	/** Bounding box of the named nodes, in canvas pixels. */
	box(names) {
		const list = names.map((name) => {
			const node = this.nodes.get(name);
			if (!node) throw new Error(`box: no node named "${name}"`);
			return node.position;
		});
		const xs = list.map((p) => p[0]);
		const ys = list.map((p) => p[1]);
		return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs) + NODE_BOX.width, bottom: Math.max(...ys) + NODE_BOX.height };
	}

	/**
	 * A white section note drawn over the nodes it describes (`## Title` plus one or two short lines, see the
	 * library rules). It sits behind the nodes: n8n draws a sticky note under the nodes whatever its position.
	 */
	section(title, lines, names, { pad = 50, titleSpace = 120, color = STICKY.white } = {}) {
		const box = this.box(names);
		const body = [`## ${title}`, ...lines].join('\n\n');
		return this.addSticky(`Section: ${title}`, body, {
			x: box.left - pad,
			y: box.top - pad - titleSpace + 60,
			width: box.right - box.left + pad * 2,
			height: box.bottom - box.top + pad * 2 + titleSpace - 60,
			color,
		});
	}

	/** The yellow overview note, top left, above and left of everything else. */
	overview(markdown, { width = 560, height = 760 } = {}) {
		const all = [...this.nodes.values()].filter((n) => n.type !== KINDS.stickyNote[0]);
		const left = Math.min(...all.map((n) => n.position[0]));
		const top = Math.min(...all.map((n) => n.position[1]));
		return this.addSticky('Overview', markdown, { x: left - width - 120, y: top - 100, width, height, color: STICKY.yellow });
	}

	/** A red warning above ONE node, or with `cover` drawn over it (the node sits in the lower part of the note). */
	warning(name, markdown, { width = 260, height = 200, dx = -80, cover = false } = {}) {
		const node = this.nodes.get(name);
		if (!node) throw new Error(`warning: no node named "${name}"`);
		return this.addSticky(`Warning: ${name}`, markdown, { x: node.position[0] + dx, y: cover ? node.position[1] - height + NODE_BOX.height + 60 : node.position[1] - height - 20, width, height, color: STICKY.red });
	}

	addSticky(name, content, { x, y, width, height, color }) {
		if (this.nodes.has(name)) throw new Error(`two notes are named "${name}"`);
		const node = {
			parameters: { content, height, width, color },
			id: uuidFor(`${this.name}/${name}`),
			name,
			type: KINDS.stickyNote[0],
			typeVersion: KINDS.stickyNote[1],
			position: [Math.round(x), Math.round(y)],
		};
		this.nodes.set(name, node);
		return name;
	}

	toJSON() {
		return {
			name: this.name,
			nodes: [...this.nodes.values()],
			connections: this.connections,
			active: false,
			settings: this.settings,
			tags: [],
			pinData: {},
		};
	}

	/** Stable text of the file: what is written and hashed. */
	serialize() {
		return `${JSON.stringify(this.toJSON(), null, '\t')}\n`;
	}

	sha256() {
		return createHash('sha256').update(this.serialize()).digest('hex');
	}
}

/* ------------------------------------------------------------ expression helpers */

/** `={{ ... }}` around an expression. */
export const expr = (body) => `={{ ${body} }}`;

/** One assignment of a Set node (version 3.4). */
export function assignment(name, value, type = 'string') {
	return { id: uuidFor(`assignment/${name}`), name, value, type };
}

/** Parameters of a Set node from a plain object of name -> [value, type?]. */
export function setFields(fields) {
	return {
		assignments: {
			assignments: Object.entries(fields).map(([name, spec]) => {
				const [value, type] = Array.isArray(spec) ? spec : [spec, typeof spec === 'number' ? 'number' : typeof spec === 'boolean' ? 'boolean' : 'string'];
				return assignment(name, value, type);
			}),
		},
		options: {},
	};
}

/** Rules of a Switch node (3.2) that compare one expression to constant strings, one output per rule. */
export function switchOnString(expression, outputs, { fallback = 'Ignore' } = {}) {
	return {
		rules: {
			values: outputs.map(([value, key]) => ({
				conditions: {
					options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
					conditions: [{ id: uuidFor(`switch/${expression}/${value}`), leftValue: expression, rightValue: value, operator: { type: 'string', operation: 'equals' } }],
					combinator: 'and',
				},
				renameOutput: true,
				outputKey: key ?? value,
			})),
		},
		options: { fallbackOutput: 'extra', renameFallbackOutput: fallback },
	};
}

/** Parameters of an If node (2.2) on one boolean expression. */
export function ifTrue(expression) {
	return {
		conditions: {
			options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
			conditions: [{ id: uuidFor(`if/${expression}`), leftValue: expression, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
			combinator: 'and',
		},
		options: {},
	};
}

/* ------------------------------------------------------------ Data Table helpers (node version 1.1) */

const tableRef = (name) => ({ __rl: true, mode: 'name', value: name });
const columnType = { string: 'string', number: 'number', boolean: 'boolean', date: 'dateTime' };
const eqFilter = (key, value) => ({ keyName: key, condition: 'eq', keyValue: value });

/** Creates a table when it is missing. `columns` is [[name, type]]. */
export function dtCreate(table, columns) {
	return {
		resource: 'table',
		operation: 'create',
		tableName: table,
		columns: { column: columns.map(([name, type]) => ({ name, type })) },
		options: { createIfNotExists: true },
	};
}

/** Reads rows. `where` is [[column, expression]] joined by AND; `limit` of 0 reads every row. */
export function dtGet(table, where = [], { limit = 1 } = {}) {
	return {
		resource: 'row',
		operation: 'get',
		dataTableId: tableRef(table),
		matchType: 'allConditions',
		filters: { conditions: where.map(([key, value]) => eqFilter(key, value)) },
		...(limit === 0 ? { returnAll: true } : { returnAll: false, limit, orderBy: false }),
	};
}

/** Defines the column mapping shared by upsert and insert. `columns` is [[name, type, expression]]. */
function mapping(columns) {
	return {
		mappingMode: 'defineBelow',
		value: Object.fromEntries(columns.map(([name, , value]) => [name, value])),
		matchingColumns: [],
		schema: columns.map(([name, type]) => ({
			id: name,
			displayName: name,
			required: false,
			defaultMatch: false,
			display: true,
			type: columnType[type] ?? type,
			canBeUsedToMatch: true,
		})),
	};
}

/** Updates the row where `key` equals the expression, or adds it. Only the columns given are written. */
export function dtUpsert(table, key, keyExpression, columns) {
	return {
		resource: 'row',
		operation: 'upsert',
		dataTableId: tableRef(table),
		matchType: 'allConditions',
		filters: { conditions: [eqFilter(key, keyExpression)] },
		columns: mapping(columns),
		options: {},
	};
}

/** Adds a row. */
export function dtInsert(table, columns) {
	return { resource: 'row', operation: 'insert', dataTableId: tableRef(table), columns: mapping(columns), options: {} };
}

/** Deletes the rows where `column` is before `expression` (a date). */
export function dtDeleteOlder(table, column, expression) {
	return {
		resource: 'row',
		operation: 'deleteRows',
		dataTableId: tableRef(table),
		matchType: 'allConditions',
		filters: { conditions: [{ keyName: column, condition: 'lt', keyValue: expression }] },
	};
}

/* ------------------------------------------------------------ Turbo Notify node helpers */

/** The number picker as the existing templates set it: by id, from an expression. */
export const numberRef = (expression) => ({ __rl: true, mode: 'id', value: expression });

/** A plain text send to a phone, with an idempotency key built from an expression. */
export function sendText({ number, phone, text, key }) {
	return {
		resource: 'message',
		operation: 'sendText',
		number: numberRef(number),
		recipientType: 'phone',
		phoneNumber: phone,
		text,
		options: { idempotencyKey: key },
	};
}

/** Source of a Code node from pure functions: each is embedded as text, so what is tested is what ships. */
export function codeSource(functions, body) {
	const defs = functions.map((fn) => `const ${fn.name} = ${fn.toString()};`).join('\n\n');
	return `${defs}\n\n${body}\n`;
}
