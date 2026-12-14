/**
 * V3 (spec 2026-12-14): an orchestrator agent with a structured output parser calls a read only specialist
 * (AI Agent Tool). The specialist has no tool; the orchestrator ends with the format tool of the parser.
 * Trap found while writing it: a scripted rule that matches the system prompt must not match a word the
 * orchestrator prompt also contains ("researcher"), anchor the regex on the start of the prompt.
 */
export default async function scenario(t) {
	const { assert } = t;
	t.llm.script([
		{ user: /opening hours/i, system: /^You are the orchestrator/i, toolCalls: [{ name: 'researcher', arguments: { question: 'opening hours' } }] },
		{ system: /^You are the researcher/i, reply: 'Open Monday to Friday, 9 to 18.' },
		{ afterTool: /Monday to Friday/, toolCalls: [{ name: 'format_final_json_response', arguments: { output: { action: 'reply', text: 'We are open Monday to Friday, 9 to 18.' } } }] },
		{ reply: 'unexpected' },
	]);
	const execution = await t.step('run the orchestrator', () => t.run('Run'));
	assert.equal(execution.status, 'success', execution.describe());
	const decision = execution.items('Read the decision')[0];
	assert.equal(decision.action, 'reply', 'structured decision action');
	assert.match(decision.text, /Monday to Friday/, 'structured decision text');
	await t.step('the specialist ran as a tool without tools of its own', () => {
		const specialist = t.llm.requests.find((r) => /^You are the researcher/.test(String(r.ctx.system)));
		assert.ok(specialist, 'the specialist asked the model');
		assert.equal(specialist.ctx.tools, [], 'the specialist holds no tool');
		const orchestrator = t.llm.requests[0];
		assert.includes(orchestrator.ctx.tools, 'Researcher', 'the orchestrator was offered the specialist');
		assert.includes(orchestrator.ctx.tools, 'format_final_json_response', 'the orchestrator was offered the format tool');
	});
}
