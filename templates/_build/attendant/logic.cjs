// Decision logic of the virtual attendant, as pure functions.
//
// Each function is SELF CONTAINED (it uses only its arguments and language built ins) on purpose: the builder
// embeds `fn.toString()` into an n8n Code node, and `node --test` runs the very same function. What is tested is
// what ships. Code decides roles and gates from structured fields only; no message text ever changes a role
// (the skill's rule: a stranger cannot become an administrator by what they write).

/**
 * Turns the event envelope (the same shape from the instant trigger and the polling trigger) into flat fields.
 * Anything that is not an object, or has no id or type, returns null and is counted by the caller.
 */
function normalize(event) {
	if (!event || typeof event !== 'object' || typeof event.id !== 'string' || typeof event.type !== 'string') return null;
	const d = event.data && typeof event.data === 'object' ? event.data : {};
	const from = d.from && typeof d.from === 'object' ? d.from : {};
	const to = d.to && typeof d.to === 'object' ? d.to : {};
	const transcription = d.transcription && typeof d.transcription === 'object' ? d.transcription : null;
	return {
		event_id: event.id,
		event_type: event.type,
		number_id: String(event.number_id || ''),
		created_at: String(event.created_at || ''),
		message_id: String(d.id || ''),
		direction: String(d.direction || ''),
		origin: String(d.origin || ''),
		content_type: String(d.content_type || ''),
		preview: String(d.preview || ''),
		from_number: String(from.number || ''),
		from_name: String(from.name || ''),
		to_number: String(to.number || ''),
		group_id: String(to.group_id || ''),
		transcript: transcription && transcription.kind === 'available' ? String(transcription.text || '') : '',
		transcript_language: transcription && transcription.kind === 'available' ? String(transcription.language || '') : '',
	};
}

/**
 * Who an event is from, by structured fields only.
 *   console   the number's own chat with itself, typed on the phone (origin native): the business owner at the device
 *   admin     a message from a registered administrator number
 *   contact   anyone else who writes to the number
 *   takeover  a person typed to a contact in the WhatsApp app (origin native): the assistant steps back
 *   ignore    groups, this workflow's own echoes (origin tn), events that are not messages
 * The reason is kept so the daily report can count what was dropped and why.
 */
function classify(n, settings) {
	const digits = (value) => String(value || '').replace(/\D/g, '');
	const list = (value) => String(value || '').split(',').map(digits).filter(Boolean);
	const messageTypes = ['message.received', 'message.replied', 'message.sent'];
	if (!messageTypes.includes(n.event_type)) return { role: 'ignore', why: 'not a message event' };
	if (n.group_id) return { role: 'ignore', why: 'group message' };
	const from = digits(n.from_number);
	const to = digits(n.to_number);
	const admins = list(settings.admin_phones);
	const ignored = list(settings.ignore_phones);
	if (n.origin === 'native' && from && from === to) return { role: 'console', phone: '+' + from, why: '' };
	if (n.direction === 'outbound') {
		if (n.origin !== 'native') return { role: 'ignore', why: 'own message sent through the API' };
		if (!to) return { role: 'ignore', why: 'no recipient' };
		if (ignored.includes(to)) return { role: 'ignore', why: 'phone on the ignore list' };
		return { role: 'takeover', phone: '+' + to, why: '' };
	}
	if (n.direction === 'inbound') {
		if (!from) return { role: 'ignore', why: 'no sender' };
		if (admins.includes(from)) return { role: 'admin', phone: '+' + from, why: '' };
		if (ignored.includes(from)) return { role: 'ignore', why: 'phone on the ignore list' };
		return { role: 'contact', phone: '+' + from, why: '' };
	}
	return { role: 'ignore', why: 'event not handled' };
}

/**
 * Words of a text for matching: lower case, no accents, no punctuation, filler words dropped, each word cut to
 * its first four letters so "pagar" finds "pagamento" and "horario" finds "horarios".
 */
function stems(text) {
	const filler = new Set(
		'a o as os um uma uns umas de do da dos das em no na nos nas por para com sem que e ou se me te lhe voce vcs eu nos the an of to in on at for with and or is are do does can how what when where which who i you we it my your our please por favor oi ola hello hi hey bom dia tarde noite good morning afternoon evening posso pode quero gostaria queria como qual quais quando onde'.split(' '),
	);
	return String(text || '')
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((word) => word.length > 2 && !filler.has(word))
		.map((word) => word.slice(0, 4));
}

/**
 * The knowledge rows that answer a question: public rows only, scored by shared word stems (title counts double),
 * best first, at most `limit`. Ties break by title so a rebuild is stable. Rows still flagged as samples never count.
 */
function retrieve(question, rows, limit) {
	const wanted = new Set(stems(question));
	if (wanted.size === 0) return [];
	const scored = [];
	for (const row of rows || []) {
		if (!row || row.public !== true || row.sample === true) continue;
		const title = new Set(stems(row.title));
		const body = new Set(stems(row.text));
		let score = 0;
		for (const word of wanted) {
			if (title.has(word)) score += 2;
			if (body.has(word)) score += 1;
		}
		if (score > 0) scored.push({ title: String(row.title), text: String(row.text), score });
	}
	scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
	return scored.slice(0, limit || 3);
}

/**
 * The gate of one contact turn. Decides what the workflow does BEFORE any model is called:
 *   silent    nobody is answered: opted out, a person is handling the chat, the contact is paused
 *   stop      the contact asked to stop: record it and confirm once
 *   resume    the contact asked to start again after stopping
 *   handoff   a word that always needs a person (complaint, refund, ...): no model decides this
 *   fixed     a fixed reply with no model: outside business hours, or the daily cap was reached
 *   ai        go on to the model
 * `now` is a Date, `contact` the stored row (or null). Text matching here only picks among the contact's OWN
 * conversation options; it never changes who somebody is.
 */
function gate(input) {
	const { text, contact, settings, now } = input;
	const norm = (value) => String(value || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
	const words = (value) => String(value || '').split(',').map(norm).filter(Boolean);
	const said = norm(text).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
	const state = contact && contact.status ? String(contact.status) : 'active';
	const humanUntil = contact && contact.human_until ? new Date(contact.human_until) : null;

	if (state === 'stopped') {
		if (words(settings.optin_words).includes(said)) return { action: 'resume', reason: 'the contact asked to start again' };
		return { action: 'silent', reason: 'the contact asked to stop' };
	}
	if (words(settings.optout_words).includes(said)) return { action: 'stop', reason: 'the contact asked to stop' };
	if (state === 'paused') return { action: 'silent', reason: 'the contact is paused by the business' };
	if (state === 'human' && humanUntil && humanUntil.getTime() > now.getTime()) {
		return { action: 'silent', reason: 'a person is handling this chat until ' + humanUntil.toISOString() };
	}
	if (words(settings.handoff_words).some((word) => word && said.includes(word))) {
		return { action: 'handoff', reason: 'the contact used a word that needs a person' };
	}

	const cap = Number(settings.max_ai_answers_per_day);
	if (cap > 0) {
		const start = contact && contact.ai_window_start ? new Date(contact.ai_window_start) : null;
		const inWindow = start && now.getTime() - start.getTime() < 24 * 3600 * 1000;
		if (inWindow && Number(contact.ai_answers || 0) >= cap) {
			return { action: 'fixed', reply: String(settings.cap_reply || ''), reason: 'daily answer limit reached for this contact' };
		}
	}

	const open = String(settings.open_from || '').trim();
	const close = String(settings.open_until || '').trim();
	if (open && close) {
		const offset = Number(settings.utc_offset_hours || 0);
		const local = new Date(now.getTime() + offset * 3600 * 1000);
		const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
		const toMinutes = (hhmm) => {
			const [h, m] = hhmm.split(':').map(Number);
			return h * 60 + (m || 0);
		};
		const days = String(settings.open_days || '1,2,3,4,5,6,7').split(',').map((d) => Number(d.trim()));
		const weekday = local.getUTCDay() === 0 ? 7 : local.getUTCDay();
		const within = days.includes(weekday) && minutes >= toMinutes(open) && minutes < toMinutes(close);
		if (!within && String(settings.after_hours_reply || '').trim()) {
			return { action: 'fixed', reply: String(settings.after_hours_reply), reason: 'outside business hours' };
		}
	}
	return { action: 'ai', reason: '' };
}


/**
 * The last check before anything reaches a contact (the skill's deterministic egress check). The model writes the
 * text; this code decides whether it may leave. Returns { ok: true } or { ok: false, reason }. A refusal turns the
 * turn into a handoff to a person: nothing is sent.
 *   - a phone number that is not public (not in the public knowledge, the business facts or the contact's own number)
 *   - a credential shaped string
 *   - a long piece of a row that is NOT public
 *   - the platform's own plan, quota or price talk
 *   - an empty or very long text
 */
function egress(input) {
	const { text, phone, knowledge, settings } = input;
	const out = String(text || '').trim();
	if (!out) return { ok: false, reason: 'the answer is empty' };
	if (out.length > 1500) return { ok: false, reason: 'the answer is too long for a chat message' };
	const squash = (value) =>
		String(value || '')
			.normalize('NFKC')
			.replace(/[​-‏⁠﻿]/g, '')
			.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660));
	const flat = squash(out);
	if (/sk-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._-]{16,}|tn_(?:live|test)_[A-Za-z0-9]{4,}|xi-api-key/i.test(flat)) {
		return { ok: false, reason: 'the answer looks like it carries a credential' };
	}
	const digitsOf = (value) => squash(value).replace(/\D/g, '');
	const publicRows = (knowledge || []).filter((row) => row && row.public === true && row.sample !== true);
	const publicDigits = digitsOf(
		publicRows.map((row) => row.title + ' ' + row.text).join(' ') + ' ' + String(settings.business_facts || '') + ' ' + String(phone || ''),
	);
	const runs = flat.match(/\+?\d[\d\s().-]{6,}\d/g) || [];
	for (const run of runs) {
		const d = digitsOf(run);
		if (d.length >= 8 && !publicDigits.includes(d)) return { ok: false, reason: 'the answer holds a phone number that is not public' };
	}
	const compact = (value) => squash(value).toLowerCase().replace(/\s+/g, ' ');
	const haystack = compact(out);
	for (const row of knowledge || []) {
		if (!row || row.public === true) continue;
		const secret = compact(row.text);
		for (let i = 0; i + 30 <= secret.length; i += 10) {
			if (haystack.includes(secret.slice(i, i + 30))) return { ok: false, reason: 'the answer repeats text that is not public' };
		}
	}
	if (/turbo\s*notify/i.test(flat) && /\b(plan|plano|quota|cota|limit|limite|upgrade|pric|pre[cç]o)/i.test(flat)) {
		return { ok: false, reason: 'the answer talks about the platform plan' };
	}
	return { ok: true };
}

/**
 * A command typed by the business in its own chat (role console) or by an administrator. Names in pt-BR and en.
 * Returns { command, target, rest } or { command: 'none' } when the text is not a command. `target` is a phone
 * (digits kept, plus sign added) when the first argument looks like one.
 */
function parseCommand(text) {
	const aliases = {
		pause: ['pausar', 'pause'],
		resume: ['ativar', 'resume'],
		handback: ['devolver', 'handback'],
		teach: ['ensinar', 'teach'],
		public: ['publico', 'public'],
		help: ['ajuda', 'help'],
	};
	const raw = String(text || '').trim();
	if (!raw.startsWith('/')) return { command: 'none' };
	const match = raw.match(/^\/([A-Za-zÀ-ÿ]+)\s*([\s\S]*)$/);
	if (!match) return { command: 'none' };
	const name = match[1].normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
	let command = 'none';
	for (const [key, list] of Object.entries(aliases)) if (list.includes(name)) command = key;
	if (command === 'none') return { command: 'unknown', name };
	let rest = match[2].trim();
	let target = '';
	const first = rest.match(/^(\+?[\d][\d\s().-]{6,}\d)\s*([\s\S]*)$/);
	if (first && command !== 'teach') {
		target = '+' + first[1].replace(/\D/g, '');
		rest = first[2].trim();
	}
	return { command, target, rest };
}

module.exports = { normalize, classify, stems, retrieve, gate, egress, parseCommand };
