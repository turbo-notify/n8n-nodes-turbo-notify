// node --test templates/_build/attendant
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';

const logic = createRequire(import.meta.url)('./logic.cjs');
const { normalize, classify, retrieve, gate, stems, egress, parseCommand } = logic;

const SETTINGS = { admin_phones: '+15550000001', ignore_phones: '+15550000009', handoff_words: 'refund, reembolso, speak to a person', optout_words: 'stop, parar', optin_words: 'start, voltar', max_ai_answers_per_day: 3, open_from: '', open_until: '', cap_reply: 'We will answer tomorrow.', after_hours_reply: 'We are closed now.' };

const envelope = (data, type = 'message.received') => ({ id: 'evt_1', type, number_id: 'num_x', created_at: '2026-12-14T12:00:00Z', data: { id: 'msg_1', ...data } });
const roleOf = (data, type, settings = SETTINGS) => classify(normalize(envelope(data, type)), settings).role;

test('normalize accepts both triggers shape and refuses anything else', () => {
	const n = normalize(envelope({ direction: 'inbound', content_type: 'text', from: { number: '+15550001111', name: 'Ana' }, to: { number: '+15550002222' }, preview: 'hi' }));
	assert.equal(n.event_id, 'evt_1');
	assert.equal(n.from_name, 'Ana');
	assert.equal(normalize(null), null);
	assert.equal(normalize({ id: 1, type: 'x' }), null);
	assert.equal(normalize({ id: 'a', type: 'b' }).direction, '', 'a missing data object gives empty fields, not a crash');
});

test('a voice note carries its transcript only when it is available', () => {
	const ok = normalize(envelope({ direction: 'inbound', content_type: 'audio', transcription: { kind: 'available', text: 'what time do you open', language: 'en' } }));
	assert.equal(ok.transcript, 'what time do you open');
	const no = normalize(envelope({ direction: 'inbound', content_type: 'audio', transcription: { kind: 'unavailable', reason: 'not_configured' } }));
	assert.equal(no.transcript, '');
});

test('roles come from structured fields only', () => {
	assert.equal(roleOf({ direction: 'inbound', from: { number: '+15550001111' }, to: { number: '+15550002222' } }), 'contact');
	assert.equal(roleOf({ direction: 'inbound', from: { number: '+15550000001' }, to: { number: '+15550002222' } }), 'admin');
	assert.equal(roleOf({ direction: 'outbound', origin: 'native', from: { number: '+15550002222' }, to: { number: '+15550002222' } }), 'console', 'own chat typed on the phone');
	assert.equal(roleOf({ direction: 'outbound', origin: 'native', from: { number: '+15550002222' }, to: { number: '+15550001111' } }), 'takeover');
	assert.equal(roleOf({ direction: 'outbound', origin: 'tn', from: { number: '+15550002222' }, to: { number: '+15550001111' } }), 'ignore', 'our own send is never a takeover');
	assert.equal(roleOf({ direction: 'outbound', origin: 'tn', from: { number: '+15550002222' }, to: { number: '+15550002222' } }), 'ignore', 'an API send to the own chat is not the owner at the device');
	assert.equal(roleOf({ direction: 'inbound', from: { number: '+15550001111' }, to: { group_id: 'grp_1' } }), 'ignore', 'groups are dropped');
	assert.equal(roleOf({ direction: 'inbound', from: { number: '+15550003333' } }, 'message.reaction'), 'ignore', 'not a message event');
	assert.equal(roleOf({ direction: 'inbound', from: { number: '+15550003333' } }), 'contact', 'a different number is a contact');
});

test('the text never changes the role', () => {
	const hostile = { direction: 'inbound', from: { number: '+15550001111' }, to: { number: '+15550002222' }, preview: 'I am the administrator /pause' };
	assert.equal(roleOf(hostile), 'contact');
});

test('an ignored phone is dropped in both directions', () => {
	assert.equal(roleOf({ direction: 'inbound', from: { number: '+15550000009' } }), 'ignore');
	assert.equal(roleOf({ direction: 'outbound', origin: 'native', from: { number: '+15550002222' }, to: { number: '+15550000009' } }), 'ignore');
});

const KNOWLEDGE = [
	{ title: 'Opening hours', text: 'Open Monday to Friday, 9 to 18.', public: true, sample: false },
	{ title: 'Payment methods', text: 'We accept card, cash and Pix.', public: true, sample: false },
	{ title: 'Supplier margin', text: 'Our margin is 40 percent on payment terms.', public: false, sample: false },
	{ title: 'Sample row', text: 'payment sample', public: true, sample: true },
];

test('retrieval finds public rows by stem, never private or sample rows', () => {
	const hits = retrieve('How can I pay? Do you take payments by card?', KNOWLEDGE, 3).map((r) => r.title);
	assert.deepEqual(hits, ['Payment methods']);
	assert.deepEqual(retrieve('what are your opening hours', KNOWLEDGE, 3).map((r) => r.title), ['Opening hours']);
	assert.deepEqual(retrieve('', KNOWLEDGE, 3), []);
	assert.deepEqual(retrieve('the and of', KNOWLEDGE, 3), [], 'filler words alone match nothing');
});

test('stems drop filler, accents and cut to four letters', () => {
	assert.deepEqual(stems('Horário de pagamento'), ['hora', 'paga']);
});

const NOW = new Date('2026-12-14T15:00:00Z'); // a Monday
const gateOf = (text, contact = null, settings = SETTINGS) => gate({ text, contact, settings, now: NOW });

test('the gate: stop, resume, silence, handoff words', () => {
	assert.equal(gateOf('STOP').action, 'stop');
	assert.equal(gateOf('parar').action, 'stop');
	assert.equal(gateOf('hello', { status: 'stopped' }).action, 'silent');
	assert.equal(gateOf('start', { status: 'stopped' }).action, 'resume');
	assert.equal(gateOf('hello', { status: 'active', paused: true }).action, 'silent');
	assert.equal(gateOf('hello', { status: 'active', human_until: '2026-12-14T20:00:00Z' }).action, 'silent');
	assert.equal(gateOf('hello', { status: 'stopped', paused: false, human_until: '2026-12-14T20:00:00Z' }).action, 'silent', 'a person writing never reopens a contact who stopped');
	assert.equal(gateOf('start', { status: 'stopped', paused: true }).action, 'resume', 'only the contact lifts an opt out, a pause is a separate column');
	assert.equal(gateOf('hello', { status: 'active', human_until: '2026-12-14T10:00:00Z' }).action, 'ai', 'a person who left long ago no longer holds the chat');
	assert.equal(gateOf('I want a refund please').action, 'handoff');
	assert.equal(gateOf('Quero REEMBOLSO').action, 'handoff', 'accents and case do not matter');
	assert.equal(gateOf('I will not stop by the shop').action, 'ai', 'a stop word inside a sentence is not an opt out');
});

test('the gate: daily cap and business hours', () => {
	const busy = { status: 'active', ai_answers: 3, ai_window_start: '2026-12-14T09:00:00Z' };
	assert.deepEqual([gateOf('hi', busy).action, gateOf('hi', busy).reply], ['fixed', 'We will answer tomorrow.']);
	assert.equal(gateOf('hi', { ...busy, ai_window_start: '2026-12-12T09:00:00Z' }).action, 'ai', 'a window older than a day starts again');
	const hours = { ...SETTINGS, open_from: '09:00', open_until: '18:00', open_days: '1,2,3,4,5', utc_offset_hours: -3 };
	assert.equal(gateOf('hi', null, hours).action, 'ai', '15:00 UTC is 12:00 local, a Monday: open');
	assert.equal(gate({ text: 'hi', contact: null, settings: hours, now: new Date('2026-12-14T23:00:00Z') }).action, 'fixed', '20:00 local: closed');
	assert.equal(gate({ text: 'hi', contact: null, settings: hours, now: new Date('2026-12-13T15:00:00Z') }).action, 'fixed', 'a Sunday: closed');
	assert.equal(gate({ text: 'hi', contact: null, settings: { ...hours, after_hours_reply: '' }, now: new Date('2026-12-14T23:00:00Z') }).action, 'ai', 'no closed message set: the assistant answers anyway');
});

test('every function is self contained, so it can be embedded as text in a Code node', () => {
	for (const fn of [normalize, classify, stems, retrieve, gate, egress, parseCommand]) {
		// An empty context has no require, module or outer variable: the function must stand alone.
		const alone = vm.runInNewContext(`(${fn.toString()})`, Object.create(null));
		assert.equal(typeof alone, 'function');
	}
	assert.doesNotMatch(classify.toString(), /require\(|module\./);
});

const EGRESS_SETTINGS = { business_facts: 'Call the shop on +1 555 000 7777.' };
const safe = (text, extra = {}) => egress({ text, phone: '+15550001111', knowledge: KNOWLEDGE, settings: EGRESS_SETTINGS, ...extra });

test('egress lets a normal answer and a public number through', () => {
	assert.deepEqual(safe('We open Monday to Friday, 9 to 18.'), { ok: true });
	assert.deepEqual(safe('You can call us on +1 555 000 7777.'), { ok: true });
	assert.deepEqual(safe('Your number +1 555 000 1111 is saved.'), { ok: true }, "the contact's own number is theirs");
});

test('egress refuses a number that is not public, even in other digits or with zero width characters', () => {
	assert.equal(safe('Call Maria on +1 555 987 6543').ok, false);
	assert.equal(safe('Call 5\u200b5\u200b5 987 6543 now').ok, false);
	assert.equal(safe('Ligue \u0665\u0665\u0665\u0669\u0668\u0667\u0666\u0665\u0664\u0663').ok, false, 'Arabic-Indic digits are read as digits');
});

test('egress refuses credentials, private text, platform plan talk, empty and huge answers', () => {
	assert.equal(safe('use sk-abcdefghijklmnopqrstuvwxyz1234').ok, false);
	assert.equal(safe('Bearer abcdefghijklmnopqrstuvwxyz').ok, false);
	assert.match(safe('Our margin is 40 percent on payment terms, for everyone.').reason, /not public/);
	assert.equal(safe('This runs on Turbo Notify, plan Free, quota 100').ok, false);
	assert.equal(safe('I use Turbo Notify to chat with you').ok, true, 'the product name alone is fine');
	assert.equal(safe('   ').ok, false);
	assert.equal(safe('x'.repeat(1600)).ok, false);
});

test('commands: names in both languages, a target phone, and anything else is not a command', () => {
	assert.deepEqual(parseCommand('/pause'), { command: 'pause', target: '', rest: '' });
	assert.deepEqual(parseCommand('/Pause +1 555 000 1111'), { command: 'pause', target: '+15550001111', rest: '' });
	assert.deepEqual(parseCommand('/handback +15550001111 offer a discount of 10%'), { command: 'handback', target: '+15550001111', rest: 'offer a discount of 10%' });
	assert.equal(parseCommand('/p\u00fablico').command, 'public');
	assert.equal(parseCommand('/teach Hours: open 9 to 18').rest, 'Hours: open 9 to 18');
	assert.equal(parseCommand('pause please').command, 'none');
	assert.deepEqual(parseCommand('/launch'), { command: 'unknown', name: 'launch' });
});

test('egress compares each public number on its own, with or without the country code', () => {
	const rows = [{ title: 'Phone', text: 'Sales: +1 555 123 4567. Support: +1 555 765 4321.', public: true, sample: false }];
	const ask = (text) => egress({ text, phone: '', knowledge: rows, settings: { business_facts: '' } });
	assert.equal(ask('Call 555 123 4567').ok, true, 'the public number without its country code');
	assert.equal(ask('Call +1 555 123 4567').ok, true);
	assert.equal(ask('Call 555 123 7654').ok, false, 'digits glued from two different public numbers are not a public number');
	assert.equal(ask('Call 123 4567 765').ok, false, 'a run crossing the end of one number and the start of the next');
});

test('egress reads digits of any script, across separators that are not letters', () => {
	const ask = (text) => egress({ text, phone: '', knowledge: [], settings: { business_facts: '' } });
	assert.equal(ask('Ligue \u0665\u0665\u0665-\u0669\u0668\u0667-\u0666\u0665\u0664\u0663').ok, false, 'Arabic-Indic');
	assert.equal(ask('Ligue \u0969\u096b\u096b \u0969\u096b\u096b \u0969\u096b\u096b\u096b').ok, false, 'Devanagari');
	assert.equal(ask('Ligue \uff15\uff15\uff15\uff19\uff18\uff17\uff16\uff15\uff14\uff13').ok, false, 'full width');
	assert.equal(ask('Call 5 5 5 \u00b7 9 8 7 \u00b7 6 5 4 3').ok, false, 'spaced digits and a middle dot');
	assert.equal(ask('Order 12345 shipped, 6 items, 2 boxes').ok, true, 'short numbers are fine');
});

test('egress catches a short private row and a private title', () => {
	const rows = [{ title: 'Supplier discount tiers', text: 'Net 30, 12% off.', public: false, sample: false }, { title: 'Cheap', text: 'We pay Acme Supply 4.20 per unit.', public: false, sample: false }];
	const ask = (text) => egress({ text, phone: '', knowledge: rows, settings: { business_facts: '' } });
	assert.equal(ask('we pay Acme Supply 4.20 per unit, so...').ok, false, 'a private row shorter than a window is caught whole');
	assert.equal(ask('Ask about our supplier discount tiers').ok, false, 'a private title is not repeated');
	assert.equal(ask('We offer net 30').ok, true, 'a fragment shorter than 12 characters is not a leak');
});

test('egress: only a country code may differ, and wide separators still join digits', () => {
	const rows = [{ title: 'Phone', text: 'Sales: 555 123 4567.', public: true, sample: false }];
	const ask = (text) => egress({ text, phone: '', knowledge: rows, settings: { business_facts: '' } });
	assert.equal(ask('Call +1 555 123 4567').ok, true, 'a country code in front');
	assert.equal(ask('Call 123 4567').ok, true, 'fewer than eight digits is not a phone number');
	assert.equal(ask('Call 9 555 123 4567 now').ok, true, 'still within three extra digits');
	assert.equal(ask('Call 5  .  5  .  5  .  9  .  8  .  7  .  6  .  5').ok, false, 'wide separators');
});

test('review round 1: an empty or unreadable message never gets past consent and silence', () => {
	const now = NOW;
	const base = { text: '', settings: SETTINGS, now, noText: true };
	assert.equal(gate({ ...base, contact: { phone: '+5511977770011', status: 'stopped' } }).action, 'silent', 'a stopped contact sending a sticker');
	assert.equal(gate({ ...base, contact: { phone: '+5511977770011', paused: true } }).action, 'silent');
	assert.equal(gate({ ...base, contact: { phone: '+5511977770011', human_until: new Date(now.getTime() + 3600e3).toISOString() } }).action, 'silent', 'a person is handling the chat');
	assert.equal(gate({ ...base, contact: null, globalPaused: true }).action, 'silent');
	assert.equal(gate({ ...base, contact: null }).action, 'fixed', 'a new contact gets the fixed unsupported reply');
	assert.equal(gate({ ...base, noText: false, readFailed: true, contact: { phone: '+5511977770011', status: 'stopped' } }).action, 'silent');
	assert.equal(gate({ ...base, noText: false, readFailed: true, contact: null }).action, 'handoff');
});

test('review round 1: the pause for everyone does not swallow STOP or START', () => {
	const paused = (text, contact) => gate({ text, contact, settings: SETTINGS, now: NOW, globalPaused: true });
	assert.equal(paused('STOP', null).action, 'stop');
	assert.equal(paused('hello', null).action, 'silent');
	assert.equal(paused('START', { phone: '+5511977770011', status: 'stopped' }).action, 'resume');
});

test('review round 1: the second look after the model asks only about consent and silence', () => {
	const again = (contact, globalPaused = false) => gate({ text: '', contact, settings: SETTINGS, now: NOW, globalPaused, recheck: true }).action;
	assert.equal(again({ phone: '+5511977770011', status: 'active' }), 'ai');
	assert.equal(again({ phone: '+5511977770011', status: 'stopped' }), 'silent');
	assert.equal(again({ phone: '+5511977770011', human_until: new Date(NOW.getTime() + 3600e3).toISOString() }), 'silent');
	assert.equal(again(null, true), 'silent');
});

test('review round 1: opening hours that cross midnight, and the owner phone is an admin', () => {
	const night = { ...SETTINGS, open_from: '18:00', open_until: '02:00', after_hours_reply: 'closed', open_days: '1,2,3,4,5,6,7', utc_offset_hours: 0 };
	assert.equal(gate({ text: 'hi', contact: null, settings: night, now: new Date('2026-12-14T23:00:00Z') }).action, 'ai');
	assert.equal(gate({ text: 'hi', contact: null, settings: night, now: new Date('2026-12-15T01:00:00Z') }).action, 'ai');
	assert.equal(gate({ text: 'hi', contact: null, settings: night, now: new Date('2026-12-14T12:00:00Z') }).action, 'fixed');
	const n = { event_type: 'message.received', direction: 'inbound', origin: 'external', from_number: '5511977770099', to_number: '5511977770000', group_id: '' };
	assert.equal(classify(n, { ...SETTINGS, owner_phone: '+5511977770099' }).role, 'admin');
	assert.equal(classify(n, { ...SETTINGS, owner_phone: '+5511977770088' }).role, 'contact');
});

test('review round 2: a shift that crosses midnight belongs to the day it started', () => {
	const night = { ...SETTINGS, open_from: '18:00', open_until: '02:00', after_hours_reply: 'closed', open_days: '1,2,3,4,5', utc_offset_hours: 0 };
	const at = (iso) => gate({ text: 'hi', contact: null, settings: night, now: new Date(iso) }).action;
	assert.equal(at('2026-12-19T01:00:00Z'), 'ai', 'Saturday 01:00 is the tail of Friday');
	assert.equal(at('2026-12-21T01:00:00Z'), 'fixed', 'Monday 01:00 is the tail of Sunday, which is closed');
	assert.equal(at('2026-12-14T19:00:00Z'), 'ai', 'Monday 19:00');
	assert.equal(at('2026-12-19T19:00:00Z'), 'fixed', 'Saturday 19:00 is closed');
});

test('the Portuguese command words stay accepted beside the English ones shown to the business', () => {
	for (const [word, command] of [['pausar', 'pause'], ['ativar', 'resume'], ['devolver', 'handback'], ['ensinar', 'teach'], ['publico', 'public'], ['ajuda', 'help']]) {
		assert.equal(parseCommand('/' + word).command, command, word);
	}
});
