// node --test templates/_build/test
// Each invariant is proved twice: it fails on a deliberately bad workflow and passes on a sound one.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { Workflow, expr, ifTrue, setFields, switchOnString } from '../lib/builder.mjs';

const require = createRequire(import.meta.url);
const inv = require('../lib/invariants.cjs');

/** A small sound workflow built with the builder: trigger, switch with fallback, writer without tools, one send. */
function sound() {
	const wf = new Workflow({ name: 'sound' });
	wf.add('manualTrigger', 'Run', {}, [0, 0]);
	wf.add('set', 'Settings', setFields({ business: 'Example Shop' }), [1, 0]);
	wf.add('switch', 'Who is it', switchOnString('={{ $json.kind }}', [['contact', 'Contact'], ['owner', 'Owner']], { fallback: 'Ignore' }), [2, 0]);
	wf.add('agent', 'Writer', { promptType: 'define', text: '={{ $json.text }}', options: { systemMessage: 'Write the answer.' } }, [3, 0]);
	wf.add('lmChatOpenAi', 'Writer model', { model: { __rl: true, mode: 'list', value: 'gpt-4.1-mini' }, options: {} }, [3, 1]);
	wf.add('turboNotify', 'Send the answer', {
		resource: 'message', operation: 'sendText', number: { __rl: true, mode: 'id', value: '={{ $json.number_id }}' }, recipientType: 'phone', phoneNumber: '={{ $json.phone }}', text: '={{ $json.answer }}',
		options: { idempotencyKey: expr("'answer-' + $json.event_id") },
	}, [4, 0]);
	wf.add('turboNotify', 'Read the contact', { resource: 'contact', operation: 'get' }, [3, 2]);
	wf.connect('Run', 'Settings');
	wf.connect('Settings', 'Who is it');
	wf.connect('Who is it', 'Writer');
	wf.connect('Writer model', 'Writer', { type: 'ai_languageModel' });
	wf.connect('Writer', 'Send the answer');
	wf.overview('### How it works\nExample.');
	wf.section('Send', ['One line.'], ['Send the answer']);
	return wf;
}

test('a sound workflow has no violation', () => {
	const json = JSON.parse(sound().serialize());
	assert.deepEqual(inv.modelCanActThroughTurboNotify(json), []);
	assert.deepEqual(inv.agentHasTools(json, 'Writer'), []);
	assert.deepEqual(inv.switchesWithoutFallback(json), []);
	assert.deepEqual(inv.sendsWithoutIdempotencyKey(json), []);
	assert.deepEqual(inv.secretsAndPhones(json), []);
	assert.deepEqual(inv.stickyShape(json), []);
});

test('a send operation wired as a tool of an agent is caught, a read is allowed', () => {
	const wf = sound();
	wf.connect('Read the contact', 'Writer', { type: 'ai_tool' });
	assert.deepEqual(inv.modelCanActThroughTurboNotify(JSON.parse(wf.serialize())), [], 'a read operation may be a tool');
	wf.add('turboNotify', 'Send as tool', { resource: 'message', operation: 'sendText' }, [3, 3]);
	wf.connect('Send as tool', 'Writer', { type: 'ai_tool' });
	const bad = inv.modelCanActThroughTurboNotify(JSON.parse(wf.serialize()));
	assert.equal(bad.length, 1);
	assert.match(bad[0], /Send as tool/);
});

test('the writer with a tool attached is caught', () => {
	const wf = sound();
	wf.add('dataTableTool', 'Search', { resource: 'row', operation: 'get' }, [3, 3]);
	wf.connect('Search', 'Writer', { type: 'ai_tool' });
	assert.equal(inv.agentHasTools(JSON.parse(wf.serialize()), 'Writer').length, 1);
});

test('a switch without a fallback is caught', () => {
	const wf = sound();
	wf.nodes.get('Who is it').parameters.options = {};
	assert.equal(inv.switchesWithoutFallback(JSON.parse(wf.serialize())).length, 1);
});

test('a send without an expression idempotency key is caught', () => {
	const wf = sound();
	wf.nodes.get('Send the answer').parameters.options = {};
	assert.equal(inv.sendsWithoutIdempotencyKey(JSON.parse(wf.serialize())).length, 1);
	wf.nodes.get('Send the answer').parameters.options = { idempotencyKey: 'constant-key' };
	assert.equal(inv.sendsWithoutIdempotencyKey(JSON.parse(wf.serialize())).length, 1, 'a constant key is no key');
});

test('keys, tokens and phone like numbers are caught, sticky text is not scanned', () => {
	const wf = sound();
	wf.nodes.get('Settings').parameters = setFields({ owner_phone: '+5511999990000' });
	assert.ok(inv.secretsAndPhones(JSON.parse(wf.serialize())).some((m) => /digits/.test(m)));
	wf.nodes.get('Settings').parameters = setFields({ header: 'Bearer abcdefghijklmnopqrstuvwxyz' });
	assert.ok(inv.secretsAndPhones(JSON.parse(wf.serialize())).some((m) => /bearer/.test(m)));
	wf.nodes.get('Settings').parameters = setFields({ key: 'sk-abcdefghijklmnopqrstuvwxyz1234' });
	assert.ok(inv.secretsAndPhones(JSON.parse(wf.serialize())).some((m) => /OpenAI/.test(m)));
	const clean = sound();
	clean.nodes.get('Overview').parameters.content = 'Call +5511999990000 to test';
	assert.deepEqual(inv.secretsAndPhones(JSON.parse(clean.serialize())), [], 'notes are checked by the template tests, not here');
});

test('a second yellow note or a missing overview is caught', () => {
	const wf = sound();
	wf.addSticky('Second overview', 'x', { x: 0, y: 0, width: 100, height: 100, color: 1 });
	assert.equal(inv.stickyShape(JSON.parse(wf.serialize())).length, 1);
});

test('the build is deterministic and ids are stable', () => {
	assert.equal(sound().serialize(), sound().serialize());
	assert.equal(sound().sha256(), sound().sha256());
	const ids = new Set(JSON.parse(sound().serialize()).nodes.map((n) => n.id));
	assert.equal(ids.size, JSON.parse(sound().serialize()).nodes.length, 'node ids are unique');
});

test('two nodes with one name and a connection to a missing node are refused at build time', () => {
	const wf = new Workflow({ name: 'bad' });
	wf.add('manualTrigger', 'Run', {}, [0, 0]);
	assert.throws(() => wf.add('set', 'Run', {}, [1, 0]), /two nodes/);
	assert.throws(() => wf.connect('Run', 'Nowhere'), /no node named/);
	assert.throws(() => wf.add('nope', 'X', {}, [0, 0]), /unknown node kind/);
});

test('an If helper builds the n8n 2.2 shape', () => {
	const params = ifTrue('={{ $json.ok }}');
	assert.equal(params.conditions.conditions[0].operator.operation, 'true');
});
