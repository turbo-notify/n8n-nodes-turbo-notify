/**
 * V1 (spec 2026-12-14): can a workflow be its own error workflow, with an Error Trigger in the same file?
 * Only a production run (an active workflow started by its trigger) calls an error workflow, never a manual run.
 */
export default async function scenario(t) {
	const { assert } = t;
	await t.activate(); // n8n 2.x refuses an error workflow that has no published version
	const current = await t.n8n.rest('GET', `/rest/workflows/${t.workflow.id}`);
	await t.n8n.rest('PATCH', `/rest/workflows/${t.workflow.id}`, { settings: { ...(current.settings ?? {}), errorWorkflow: t.workflow.id }, versionId: current.versionId });
	await t.n8n.activate(t.workflow.id);
	const url = t.workflow.webhookUrl('Hook');
	const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
	console.error('HOOK', res.status);
	await t.sleep(4000);
	const list = await t.n8n.listExecutions(t.workflow.id);
	console.error('EXECUTIONS', JSON.stringify(list.map((e) => ({ id: e.id, mode: e.mode, status: e.status }))));
	const errorRun = list.find((e) => e.mode === 'error');
	assert.ok(errorRun, 'the error trigger of the same workflow ran');
	const full = await t.n8n.getExecution(errorRun.id);
	console.error('ERRORRUN', JSON.stringify(full.runData?.['Say what failed'] ? 'ran' : Object.keys(full.runData ?? {})));
}
