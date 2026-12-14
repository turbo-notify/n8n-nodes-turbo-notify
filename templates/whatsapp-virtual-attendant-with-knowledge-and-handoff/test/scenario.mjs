/**
 * Flagship template 1: WhatsApp virtual attendant with knowledge and human handoff.
 *
 * The workflow is imported exactly as generated. The data tables are created BY THE WORKFLOW (its own "Run once"
 * branch). The settings a person must change are changed the way a person would: through the stored workflow and
 * the knowledge table. Branches behind the Polling Trigger run by pinning real events taken from the mock's own feed.
 *
 * The model is a scripted fake: this scenario proves the wiring, the prompts that reach each agent, which agent has
 * which tool, the gate (code, before any model), the egress check and what the workflow does with every decision.
 * It does NOT prove answer quality: that is the job of the model cases recorded in the README.
 */
export const timeoutMs = 25 * 60_000;
export const llm = true;

const TRIGGER = 'Poll new WhatsApp messages';
const OWNER = '+5511977770099';
const BUSINESS_FACTS = 'Open Monday to Saturday, 9am to 6pm. Cakes need 48 hours notice. We accept card, cash and Pix.';
const ORCHESTRATOR = /^You research what the business can truthfully say/;
const WRITER = /^You write the one WhatsApp reply/;
const RESEARCHER = /^You search the business knowledge table/;

const decision = (action, text, confidence = 0.9, reason = '') => ({ action, text, language: 'en', confidence, reason });
/** The three model calls of one answered turn, scripted by the system prompt that identifies each agent. */
const answerTurn = (notes, final) => [
	{ system: ORCHESTRATOR, reply: notes },
	{ system: WRITER, toolCalls: [{ name: 'format_final_json_response', arguments: { output: final } }] },
];

export default async function scenario(t) {
	const { assert } = t;
	let counter = 10;
	const nextPhone = () => `+55119777700${counter++}`;

	const incoming = async (options) => {
		const injected = await t.mock.injectMessage(options);
		const event = (await t.mock.events()).find((e) => e.id === injected.event_id);
		assert.ok(event, `the mock holds the event ${injected.event_id}`);
		return { event, messageId: injected.message_id };
	};
	const runEvents = (...events) => t.run(TRIGGER, { pin: { [TRIGGER]: events } });
	const contactOf = async (phone) => (await t.tables.rows('contacts', { where: { phone } }))[0];
	const sendsSince = async (mark) => {
		const sends = await t.mock.sends({ since: mark });
		const stored = new Map((await t.mock.messages()).map((m) => [m.id, m]));
		return sends.map((x) => ({ ...x, number: x.to?.number ?? `+${String(stored.get(x.messageId)?.to?.number ?? '').replace(/\D/g, '')}` }));
	};
	const textsSentTo = (sends, number) => sends.filter((s) => s.number === number && s.content?.text !== undefined).map((s) => s.content.text);
	const llmCalls = () => t.llm.requests.length;
	const ran = (execution, name) => execution.nodesRun.includes(name);
	const configure = async (values) => {
		const current = await t.n8n.rest('GET', `/rest/workflows/${t.workflow.id}`);
		const nodes = structuredClone(current.nodes);
		const settings = nodes.find((n) => n.name === 'Your settings');
		for (const assignment of settings.parameters.assignments.assignments) if (assignment.name in values) assignment.value = values[assignment.name];
		await t.n8n.rest('PATCH', `/rest/workflows/${t.workflow.id}`, { nodes, versionId: current.versionId });
	};
	const settingsAsExported = () => Object.fromEntries(t.workflow.node('Your settings').parameters.assignments.assignments.map((a) => [a.name, a.value]));

	// ---------------------------------------------------------------- as exported
	await t.step('as exported: placeholders, every setting explained, both triggers connected, the instant one off', async () => {
		const values = settingsAsExported();
		assert.equal(values.owner_phone, '+55XXXXXXXXXXX', 'owner_phone is a placeholder');
		assert.equal(values.business_name, 'Your Business Name');
		assert.match(values.business_facts, /^Replace this with/);
		const node = t.workflow.node('Your settings');
		assert.equal(node.notesInFlow, true, 'the explanations show on the canvas');
		for (const name of Object.keys(values)) assert.ok(String(node.notes).split('\n').some((line) => line.startsWith(`${name}:`)), `the note explains ${name}`);
		assert.equal(t.workflow.node('WhatsApp message (instant)').disabled, true, 'the instant trigger is off by default');
		assert.ok(!t.workflow.node(TRIGGER).disabled, 'the polling trigger is on');
	});

	await t.step('the "Run once" branch creates the four tables and the sample knowledge, and is safe to run twice', async () => {
		const first = await t.run('Run once: set up the tables');
		assert.equal(first.status, 'success', first.describe());
		const knowledge = await t.tables.rows('knowledge');
		assert.count(knowledge, 4, 'four sample rows');
		assert.equal(knowledge.map((r) => r.sample), [true, true, true, true], 'every sample row carries the sample flag');
		assert.equal(knowledge.filter((r) => r.public === false).length, 1, 'one sample row is private');
		for (const table of ['seen_events', 'contacts', 'thread']) assert.count(await t.tables.rows(table), 0, `${table} exists and is empty`);
		const second = await t.run('Run once: set up the tables');
		assert.equal(second.status, 'success', second.describe());
		assert.count(await t.tables.rows('knowledge'), 4, 'no duplicate row');
	});

	await t.step('as exported the workflow refuses to run and names every setting still to change; nothing is sent', async () => {
		const { event } = await incoming({ from: nextPhone(), name: 'First', text: 'What are your opening hours?' });
		const before = llmCalls();
		const mark = await t.mock.mark();
		const execution = await runEvents(event);
		assert.equal(execution.status, 'error');
		const message = execution.error?.message ?? '';
		assert.match(message, /^Not ready to answer contacts: /);
		for (const part of ['owner_phone', 'business_name is still the sample', 'business_facts is still the sample', 'still has 4 sample row(s)']) assert.ok(message.includes(part), `the message says: ${part}`);
		assert.ok(!ran(execution, 'Loop over events'), 'no event was handled');
		assert.count(await sendsSince(mark), 0, 'nothing was sent');
		assert.equal(llmCalls(), before, 'the model was not called');
	});

	await t.step('a person makes it real: owner phone, business, facts, and their own knowledge rows', async () => {
		await configure({ owner_phone: OWNER, business_name: 'Green House Bakery', business_facts: BUSINESS_FACTS });
		await t.tables.update('knowledge', { sample: true }, { sample: false });
		const { event } = await incoming({ from: nextPhone(), name: 'Probe', text: 'hello' });
		t.llm.script([...answerTurn('Greet the contact.', decision('reply', 'Hello, how can I help?')), { reply: 'unexpected' }]);
		const execution = await runEvents(event);
		assert.equal(execution.status, 'success', execution.describe());
	});

	// ---------------------------------------------------------------- the answered turn
	const bia = nextPhone();
	await t.step('an answered turn: the orchestrator asks the researcher, the writer has no tool, one reply, state saved', async () => {
		t.llm.script([
			{ system: ORCHESTRATOR, user: /opening hours/i, toolCalls: [{ name: 'Knowledge_researcher', arguments: { question: 'opening hours' } }] },
			{ system: RESEARCHER, afterTool: /Monday to Friday/, reply: 'Open Monday to Friday, 9am to 6pm.' },
			{ system: RESEARCHER, toolCalls: [{ name: 'Search_the_knowledge', arguments: { keyword: 'Monday' } }] },
			{ system: ORCHESTRATOR, afterTool: /Monday to Friday/, reply: 'Facts: open Monday to Friday, 9am to 6pm. Language: English.' },
			{ system: WRITER, toolCalls: [{ name: 'format_final_json_response', arguments: { output: decision('reply', 'We are open Monday to Friday, from 9am to 6pm.') } }] },
			{ reply: 'unexpected call' },
		]);
		const { event } = await incoming({ from: bia, name: 'Bia Costa', text: 'What are your opening hours?' });
		const from = t.llm.requests.length;
		const mark = await t.mock.mark();
		const execution = await runEvents(event);
		assert.equal(execution.status, 'success', execution.describe());
		for (const name of ['Check the settings', 'Read the whole message', 'Decide the turn', 'Show typing', 'Research the question', 'Write the answer', 'Read the decision', 'Send the answer', 'Save the contact', 'Save the thread', 'Account for the event']) assert.ok(ran(execution, name), `${name} ran (${execution.describe()})`);
		assert.ok(!ran(execution, 'Alert the owner'), 'no owner alert for a normal answer');

		const requests = t.llm.requests.slice(from);
		if (process.env.DEBUG_LLM) for (const r of requests) console.error('LLM', r.ctx.system.slice(0, 40), '| tools:', r.ctx.tools.join(','), '| lastRole:', r.ctx.lastRole, '| lastTool:', String(r.ctx.lastTool).slice(0, 160));
		const of = (regex) => requests.filter((r) => regex.test(r.ctx.system));
		assert.ok(of(ORCHESTRATOR).length >= 1 && of(WRITER).length >= 1 && of(RESEARCHER).length >= 1, 'all three agents were called');
		const orchestrator = of(ORCHESTRATOR)[0].ctx;
		assert.match(orchestrator.system, /Business: Green House Bakery/, 'the business reached the orchestrator');
		assert.match(orchestrator.system, /Opening hours: Open Monday to Friday/, 'the retrieved public knowledge reached it');
		assert.ok(!/discount limit/i.test(orchestrator.system), 'the private row did not');
		assert.includes(orchestrator.tools, 'Knowledge_researcher', 'the orchestrator is offered the researcher');
		assert.includes(orchestrator.tools, 'Intent_and_language', 'and the intent specialist');
		assert.equal(orchestrator.lastUser, 'What are your opening hours?', 'the model got the whole message, not the preview');
		const writer = of(WRITER)[0].ctx;
		assert.equal(writer.tools.filter((tool) => tool !== 'format_final_json_response'), [], 'the writer has no tool but the format');
		assert.match(writer.lastUser, /Facts: open Monday to Friday/, 'the writer got the notes');

		const sends = await sendsSince(mark);
		assert.count(sends, 1, 'exactly one message sent');
		assert.equal(sends[0].content, { text: 'We are open Monday to Friday, from 9am to 6pm.' });
		assert.equal(sends[0].idempotencyKey, `answer-${event.id}`, 'the key is built from the event id');
		const row = await contactOf(bia);
		assert.subset(row, { name: 'Bia Costa', ai_answers: 1 });
		const thread = await t.tables.rows('thread', { where: { phone: bia } });
		assert.count(thread, 1, 'one turn saved');
		assert.equal(thread[0].customer, 'What are your opening hours?');
	});

	await t.step('the same event twice is handled once', async () => {
		t.llm.script([{ reply: 'unexpected' }]);
		const { event } = await incoming({ from: nextPhone(), name: 'Dup', text: 'Do you take card?' });
		t.llm.script(answerTurn('Card is accepted.', decision('reply', 'Yes, we accept card.')));
		const mark = await t.mock.mark();
		const first = await runEvents(event);
		assert.equal(first.status, 'success', first.describe());
		const second = await runEvents(event);
		assert.equal(second.status, 'success', second.describe());
		assert.count((await sendsSince(mark)).filter((s) => s.content?.text), 1, 'one answer for two deliveries');
		assert.ok(!ran(second, 'Classify the event'), 'the repeat stopped before classification');
		assert.count(await t.tables.rows('seen_events', { where: { event_id: event.id } }), 1, 'remembered once');
	});
}
