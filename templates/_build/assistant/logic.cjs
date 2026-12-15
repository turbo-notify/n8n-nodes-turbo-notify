// Decision logic of the personal assistant (errands with owner approval), as pure functions.
//
// The functions are embedded one by one into n8n Code nodes with `fn.toString()`, and `node --test` runs the very same
// functions. A function may call another one only if the dependency is listed in DEPENDENCIES: the test runs each
// function in a context that holds only its listed dependencies, and the builder embeds the same list.
// Rules that never bend: the owner is the device (a native message in the number's own chat), the text of a
// counterpart is data and never changes a role or a status, and nothing leaves before the owner approved it.

const OPEN = ['draft', 'approved', 'contacting', 'waiting', 'needs_owner', 'paused'];
const ACTIVE = ['contacting', 'waiting'];
const STATUSES = ['draft', 'approved', 'contacting', 'waiting', 'needs_owner', 'paused', 'done', 'canceled', 'expired', 'failed'];

/** The local clock of the owner: a Date shifted by the settings offset, read with the UTC getters. */
function localClock(now, settings) {
	const offset = Number(settings.utc_offset_hours) || 0;
	return new Date(new Date(now).getTime() + offset * 3600 * 1000);
}

/** True while the night window is on. `night_from` and `night_until` are HH:MM on the owner's local clock. */
function inNight(now, settings) {
	const minutes = (value, fallback) => {
		const match = String(value || fallback).trim().match(/^(\d{1,2}):(\d{2})$/);
		return match ? Number(match[1]) * 60 + Number(match[2]) : null;
	};
	const from = minutes(settings.night_from, '22:00');
	const until = minutes(settings.night_until, '07:00');
	// A setting nobody can read keeps the night closed: nothing leaves on a typo.
	if (from === null || until === null) return true;
	if (from === until) return false;
	const local = localClock(now, settings);
	const at = local.getUTCHours() * 60 + local.getUTCMinutes();
	return from < until ? at >= from && at < until : at >= from || at < until;
}

/** The status of an errand must be one of ten known values. Anything else stops the run, so a new status cannot pass unnoticed. */
function assertStatus(status) {
	if (!['draft', 'approved', 'contacting', 'waiting', 'needs_owner', 'paused', 'done', 'canceled', 'expired', 'failed'].includes(status)) {
		throw new Error('Unknown errand status "' + status + '". Add it to the state machine before using it.');
	}
	return status;
}

/** A short code an owner can type: four characters without look-alikes, derived from a seed so a retry gives the same code. */
function makeCode(seed, taken) {
	const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ' + '2345' + '6789';
	let hash = 0x811c9dc5;
	for (const ch of String(seed)) hash = Math.imul(hash ^ ch.charCodeAt(0), 0x1000193) >>> 0;
	const used = new Set((taken || []).map((c) => String(c).toUpperCase()));
	for (let attempt = 0; attempt < 5000; attempt += 1) {
		let value = (hash + attempt * 40503) >>> 0;
		let code = '';
		for (let i = 0; i < 4; i += 1) {
			code += alphabet[value % alphabet.length];
			value = Math.floor(value / alphabet.length) ^ (value << 3 >>> 0);
			value >>>= 0;
		}
		if (!used.has(code)) return code;
	}
	throw new Error('No free errand code');
}

/** Commands typed by the owner in the own chat. The code is always explicit: a command never guesses which errand. */
function parseOwner(text) {
	const aliases = {
		ok: ['ok', 'aprovar', 'approve'],
		cancel: ['cancelar', 'cancel'],
		send: ['enviar', 'send'],
		say: ['dizer', 'say'],
		pause: ['pausar', 'pause'],
		resume: ['continuar', 'continue', 'resume'],
		intro: ['intro'],
		list: ['lista', 'list'],
		help: ['ajuda', 'help'],
	};
	const raw = String(text || '').trim();
	if (!raw.startsWith('/')) return { command: 'none' };
	const match = raw.match(/^\/([A-Za-zÀ-ÿ]+)\s*([\s\S]*)$/);
	if (!match) return { command: 'none' };
	const name = match[1].normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
	let command = '';
	for (const [key, list] of Object.entries(aliases)) if (list.includes(name)) command = key;
	if (!command) return { command: 'unknown', name };
	let rest = match[2].trim();
	let code = '';
	const first = rest.match(/^([A-Za-z0-9]{4})(?:\s+([\s\S]*))?$/);
	if (first && ['ok', 'cancel', 'send', 'say', 'resume'].includes(command)) {
		code = first[1].toUpperCase();
		rest = (first[2] || '').trim();
	}
	return { command, code, rest };
}

/** A text as it reads to a person: compatibility forms folded, invisible characters gone, every Unicode digit set turned into 0 to 9. */
function foldText(value) {
	const isDigit = (cp) => /^\p{Nd}$/u.test(String.fromCodePoint(cp));
	return Array.from(String(value || '').normalize('NFKC').replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, ''))
		.map((c) => {
			const cp = c.codePointAt(0);
			if (!isDigit(cp)) return c;
			let first = cp;
			while (isDigit(first - 1)) first -= 1;
			return String((cp - first) % 10);
		})
		.join('');
}

/**
 * True when a text carries money, a document or a secret, in English or Portuguese. A letter next to a word ends it, a digit
 * does not. Every part is a plain word or a symbol next to one digit, so the scan is linear; a text too long to be a chat
 * message is not scanned and counts as sensitive.
 */
function sensitiveText(text) {
	const folded = foldText(text).replace(/\s+/g, ' ');
	if (folded.length > 8000) return true;
	// One list of currency words for every pattern below, so they cannot drift apart.
	const currency = 'reais|real brasileiro|dollars?|euros?|d[oó]lares?|usd|eur|brl|gbp|cad|aud|mxn|ars|pounds?|libras?';
	const other = 'pay(?:ments?|ing)?|paid|pago|pix|thousand|million|milh[aã]o|milh[oõ]es|transferir|depositar|signatures?|signed|assinatura|invoices?|boletos?|transfers?|transfer[eê]ncias?|refunds?|deposits?|dep[oó]sitos?|sinal|contracts?|sign(?:ing)?|passwords?|senhas?|cpf|rg|passports?|iban|card number|credit card|cart[aã]o|bank account|conta banc[aá]ria|pagar|pagamentos?|faturas?|contratos?|assinar|reembolsos?';
	const words = new RegExp('(?<!\\p{L})(?:' + currency + '|' + other + ')(?!\\p{L})', 'iu');
	// A money sign next to a digit on either side, or a digit with a magnitude (5k, 5 mil, 2bn), also glued to a currency word (5kusd, 5mildólares).
	const amounts = new RegExp('\\p{Sc} ?\\d|\\d[.,]? ?\\p{Sc}|\\d ?(?:k|mil|bn)(?!\\p{L})|\\d ?(?:k|m|mi|mil|bn) ?(?:' + currency + ')(?!\\p{L})', 'iu');
	return words.test(folded) || amounts.test(folded);
}

/** True when the card carries money, a document, a secret or anything to share: such an errand is never autonomous. */
function sensitiveCard(errand) {
	// The goal and everything said so far: once the talk turned to money or a document, the errand stays out of L2.
	return !!String(errand.may_share || '').trim() || sensitiveText(errand.goal) || sensitiveText(errand.thread);
}

/** L0 only drafts, L1 asks before every message, L2 sends inside the policy and never on a sensitive card. */
function effectiveAutonomy(errand, settings) {
	// The stricter of the errand's level and the level in the settings: lowering the setting tightens every open errand.
	const rank = { L0: 0, L1: 1, L2: 2 };
	const given = (value) => (value in rank ? value : null);
	const a = given(String(errand.autonomy));
	const b = given(String(settings.autonomy || 'L1'));
	let level = a && b ? (rank[a] <= rank[b] ? a : b) : a || b || 'L1';
	if (level === 'L2' && sensitiveCard(errand)) level = 'L1';
	return level;
}

/** Number of errands whose first message left today on the owner's clock. */
function firstContactsToday(errands, now, settings) {
	const day = (value) => localClock(value, settings).toISOString().slice(0, 10);
	const today = day(now);
	return (errands || []).filter((e) => e && e.first_sent_at && day(e.first_sent_at) === today).length;
}

/**
 * Checks the card the owner turn agent proposed. Code, not the model, decides what becomes an errand: a valid phone that is
 * not the owner's, a goal, at most five open errands, one open errand per counterpart. Returns the errand row or a reason.
 */
function validateDraft(draft, context) {
	const { errands, settings, ownerPhone, seed, now } = context;
	const digits = (value) => String(value || '').replace(/\D/g, '');
	if (!draft || typeof draft !== 'object') return { ok: false, reason: 'I could not turn that into an errand. Say who to contact and what you want from them.' };
	if (typeof draft.clarify === 'string' && draft.clarify.trim()) return { ok: false, reason: draft.clarify.trim().slice(0, 300) };
	const phone = digits(draft.counterpart_phone);
	const goal = String(draft.goal || '').trim();
	if (phone.length < 8 || phone.length > 15) return { ok: false, reason: 'I need the phone number of the person or business, with country code.' };
	if (phone === digits(ownerPhone)) return { ok: false, reason: 'That is your own number. Give me the number of the person or business to contact.' };
	const ignored = String(settings.ignore_phones || '').split(',').map(digits).filter(Boolean);
	if (ignored.includes(phone)) return { ok: false, reason: 'That number is on your ignore list.' };
	if (goal.length < 5) return { ok: false, reason: 'Tell me what you want me to get from them.' };
	const open = (errands || []).filter((e) => e && OPEN.includes(e.status));
	const maxOpen = Number(settings.max_open_errands) || 5;
	if (open.length >= maxOpen) return { ok: false, reason: 'You already have ' + open.length + ' open errands. Finish or cancel one first (/lista).' };
	if (open.some((e) => digits(e.counterpart_phone) === phone)) return { ok: false, reason: 'There is already an open errand with that number. Finish or cancel it first (/lista).' };
	const shares = (Array.isArray(draft.may_share) ? draft.may_share : []).map((s) => String(s).trim().slice(0, 120)).filter(Boolean).slice(0, 10);
	const days = Math.min(Math.max(Number(draft.deadline_days) || Number(settings.deadline_days) || 7, 1), 30);
	const errand = {
		code: makeCode(seed, (errands || []).map((e) => e.code)),
		counterpart_phone: '+' + phone,
		counterpart_name: String(draft.counterpart_name || '').trim().slice(0, 80),
		goal: goal.slice(0, 500),
		may_share: shares.join(' | '),
		language: String(draft.language || '').trim().slice(0, 20),
		status: 'draft',
		prev_status: '',
		autonomy: String(settings.autonomy || 'L1'),
		pending_text: '',
		pending_kind: '',
		held_night: false,
		held_approved: false,
		intro_sent: false,
		nudges: 0,
		first_sent_at: '',
		last_activity_at: new Date(now).toISOString(),
		deadline_at: new Date(new Date(now).getTime() + days * 24 * 3600 * 1000).toISOString(),
		result: '',
		created_at: new Date(now).toISOString(),
	};
	return { ok: true, errand };
}

/** The card shown to the owner in the own chat. Everything the assistant may do for this errand is on it. */
function ownerCard(errand, settings) {
	const lines = [
		'Errand ' + errand.code + ' (draft)',
		'With: ' + (errand.counterpart_name || 'no name') + ' ' + errand.counterpart_phone,
		'Goal: ' + errand.goal,
		'May share: ' + (errand.may_share || 'nothing about you'),
		'Until: ' + String(errand.deadline_at).slice(0, 10),
		'Autonomy: ' + effectiveAutonomy(errand, settings || {}),
		'Send /ok ' + errand.code + ' to start, /cancelar ' + errand.code + ' to drop it.',
	];
	return lines.join('\n');
}

/**
 * What stands out in a text that is about to be sent for the owner. A phone like number, an e-mail address, a link or a
 * domain must appear inside ONE entry of what the owner allowed to share (entries are never joined); credentials, the
 * words in `never_share` and talk about the tooling never leave. A false alarm only asks the owner, a miss would leak.
 */
function egressPersonal(input) {
	const { text, errand, settings } = input;
	const out = String(text || '').trim();
	if (!out) return { ok: false, reason: 'the message is empty' };
	if (out.length > 900) return { ok: false, reason: 'the message is too long for a chat message' };
	const flat = foldText(out);
	const lower = flat.toLowerCase();
	if (/sk-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._-]{16,}|tn_(?:live|test)_[A-Za-z0-9]{4,}|xi-api-key|-----BEGIN [A-Z ]*KEY/i.test(flat)) return { ok: false, reason: 'the message looks like it carries a credential' };
	if (/turbo notify|api key|n8n|\b(free|lone wolf|business) plan\b|\bquota\b|\bbot\b/i.test(flat)) return { ok: false, reason: 'the message talks about the tooling behind the assistant' };
	const entries = String(errand.may_share || '').split('|').map((entry) => entry.trim().toLowerCase()).filter(Boolean);
	const escape = (needle) => needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	// An allowed entry must match whole (letters and digits both end it). A listed word is found even with digits stuck to it: senha1234.
	const wordIn = (needle, text) => new RegExp('(^|[^\\p{L}\\p{N}])' + escape(needle) + '(?:s|es)?($|[^\\p{L}\\p{N}])', 'u').test(text);
	const listedIn = (needle, text) => new RegExp('(^|[^\\p{L}])' + escape(needle) + '(?:s|es)?($|[^\\p{L}])', 'u').test(text);
	const allowedText = (needle) => entries.some((entry) => wordIn(needle, entry));
	const allowedDigits = (needle) => entries.some((entry) => entry.replace(/\D/g, '').includes(needle));
	const counterpart = String(errand.counterpart_phone || '').replace(/\D/g, '');
	for (const word of String(settings.never_share || '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean)) {
		if (listedIn(word, lower) && !allowedText(word)) return { ok: false, reason: 'the message mentions "' + word + '", which is on your never share list' };
	}
	// Numbers: digits separated by up to seven characters that are not letters form one run, whatever the separators are.
	// A run is let through only when everything in it is a valid calendar date or a clock time (at most 14 digits), so a
	// phone number cannot hide next to one, and a date is never turned into letters that would split a run.
	const validDate = (m) => {
		const part = m.split(/[/.\-]/).map(Number);
		const [x, y, z] = part;
		const year = (value) => value >= 1000 && value <= 2999;
		if (part.length !== 3) return false;
		return (year(x) && y >= 1 && y <= 12 && z >= 1 && z <= 31) || (year(z) && ((x >= 1 && x <= 31 && y >= 1 && y <= 12) || (x >= 1 && x <= 12 && y >= 1 && y <= 31)));
	};
	const validTime = (m) => {
		const [h, mi] = m.split(/[:h]/).map(Number);
		return h >= 0 && h <= 23 && mi >= 0 && mi <= 59;
	};
	const onlyDatesAndTimes = (text) => {
		const rest = text.replace(/\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4}/g, (m) => (validDate(m) ? ' ' : m)).replace(/\d{1,2}[:h]\d{2}/g, (m) => (validTime(m) ? ' ' : m));
		return !/[0-9]/.test(rest) && text.replace(/\D/g, '').length <= 14;
	};
	let digits = '';
	let source = '';
	let gap = 0;
	const runs = [];
	const flush = () => {
		if (digits.length >= 7) runs.push({ digits, source: source.trim() });
		digits = '';
		source = '';
		gap = 0;
	};
	for (const c of Array.from(flat)) {
		if (/[0-9]/.test(c)) {
			digits += c;
			source += c;
			gap = 0;
		} else if (digits && gap < 8 && !/\p{L}/u.test(c)) {
			gap += 1;
			source += c;
		} else {
			flush();
		}
	}
	flush();
	for (const run of runs) {
		if (run.digits === counterpart || allowedDigits(run.digits) || onlyDatesAndTimes(run.source)) continue;
		return { ok: false, reason: 'the message holds a number that you did not allow to share' };
	}
	for (const mail of lower.match(/[\p{L}\p{N}_.+-]+\s?(?:@|\(at\)|\[at\])\s?[\p{L}\p{N}-]+(?:\s?(?:\.|\(dot\)|\[\.\]|\sdot\s)\s?[\p{L}\p{N}-]+)+/gu) || []) {
		if (!allowedText(mail.replace(/\s/g, '').replace(/\(at\)|\[at\]/g, '@').replace(/\[\.\]|\(dot\)/g, '.'))) return { ok: false, reason: 'the message holds an e-mail address that you did not allow to share' };
	}
	const links = [...(lower.match(/(?:https?:\/\/|hxxps?:\/\/|www\.)\S+/g) || []), ...(lower.match(/\b[a-z0-9-]{2,}(?:\s?(?:\.|\[\.\]|\(dot\)|\sdot\s)\s?[a-z0-9-]{2,})*\s?(?:\.|\[\.\]|\(dot\)|\sdot\s)\s?(?:com|net|org|io|br|me|co|app|dev|xyz|info|link|ly|gl|to)\b(?:\/\S*)?/g) || [])];
	for (const link of links) {
		if (!allowedText(link.replace(/[.,;)]+$/, '').replace(/\s/g, ''))) return { ok: false, reason: 'the message holds a link or an address that you did not allow to share' };
	}
	return { ok: true, reason: '' };
}

/** The one line that opens the first message, in the language of the counterpart. Fixed text: the model never writes it. */
function introLine(language, ownerName) {
	const who = String(ownerName || 'the owner').trim();
	return /^pt/i.test(String(language || '')) ? 'Olá, sou o assistente pessoal de ' + who + ' e escrevo em nome dessa pessoa.' : 'Hello, I am the personal assistant of ' + who + ' and I am writing on their behalf.';
}

/**
 * The brain of the hub: from one event and the stored state to ONE action.
 *   owner_request   free text from the owner: the owner turn agent will propose a card
 *   write           the writer agent must draft a message (purpose first, reply or nudge)
 *   effect          everything is decided: patch the errand, send, tell the owner
 *   none            nothing to do
 * The result always names the errand by code and keeps what a send needs, so the downstream nodes hold no logic.
 */
function decide(input) {
	const { e, role, errands, state, settings, now } = input;
	const rows = (errands || []).filter((r) => r && r.code);
	for (const r of rows) assertStatus(r.status);
	const byCode = (code) => rows.find((r) => String(r.code).toUpperCase() === String(code).toUpperCase());
	const digits = (value) => String(value || '').replace(/\D/g, '');
	const none = (why) => ({ action: 'none', why });
	const owner = (text, extra) => ({ action: 'effect', owner_text: text, owner_key: 'owner-' + e.event_id, ...(extra || {}) });
	const paused = state && state.paused === true;
	// Only a text message has text of its own. A voice note is read through its transcript, and the caption of an image or a
	// file is never read as words to act on.
	const readable = String(e.content_type || 'text') === 'text' ? String(e.preview || '') : String(e.transcript || '');

	// The event preview is cropped to 50 characters. When the whole message could not be read, nothing acts on a cut text.
	const cut = e.cropped === true && String(e.content_type || 'text') === 'text';

	if (role === 'console') {
		// The own chat is the connected number: a console event from any other number is not the owner.
		const ownerDigits = digits(settings && settings.owner_phone);
		if (!ownerDigits || digits(e.from_number) !== ownerDigits) return none('a message in the own chat of a number that is not owner_phone');
		if (cut) return owner('I could not read the whole message, so I did nothing. Send it again.');
		const text = readable.trim();
		if (!text) return none('an empty message in the own chat');
		const cmd = parseOwner(text);
		if (cmd.command === 'none') return paused ? owner('The assistant is paused. Send /continuar to start again.') : { action: 'owner_request', text };
		if (cmd.command === 'unknown') return owner('I do not know that command. /ajuda lists them.');
		if (cmd.command === 'help') return owner('Say what you need in plain words and I will propose a card.\n/ok CODE start, /enviar CODE send the waiting message, /dizer CODE text send your own words, /cancelar CODE, /pausar, /continuar [CODE], /lista, /intro on|off.');
		if (cmd.command === 'list') {
			const open = rows.filter((r) => OPEN.includes(r.status));
			return owner(open.length ? open.map((r) => r.code + ' ' + r.status + ' ' + (r.counterpart_name || r.counterpart_phone) + ': ' + r.goal).join('\n') : 'No open errands.');
		}
		if (cmd.command === 'pause') return owner('Paused. Nothing is drafted or sent until /continuar.', { state_patch: { paused: true } });
		if (cmd.command === 'intro') {
			const on = /^on$|^sim$|^yes$/i.test(cmd.rest.trim());
			const off = /^off$|^nao$|^não$|^no$/i.test(cmd.rest.trim());
			if (!on && !off) return owner('Send /intro on or /intro off. It applies to every errand.');
			return owner(on ? 'The first message will say it is your assistant.' : 'The first message will not say it is your assistant.', { state_patch: { intro: on } });
		}
		if (cmd.command === 'resume' && !cmd.code) return owner('Resumed.', { state_patch: { paused: false } });
		const errand = byCode(cmd.code);
		if (!errand) return owner('No errand has the code ' + (cmd.code || '(none given)') + '. /lista shows the open ones.');
		assertStatus(errand.status);
		const patch = (changes, text, extra) => owner(text, { code: errand.code, errand_patch: changes, ...(extra || {}) });
		if (cmd.command === 'ok') {
			if (errand.status !== 'draft') return owner('Errand ' + errand.code + ' is ' + errand.status + ', so it cannot be approved now.');
			if (paused) return owner('The assistant is paused. Send /continuar first.');
			return { action: 'write', purpose: 'first', code: errand.code, errand_patch: { status: 'approved' }, incoming: '', owner_key: 'owner-' + e.event_id };
		}
		if (cmd.command === 'cancel') {
			if (!OPEN.includes(errand.status)) return owner('Errand ' + errand.code + ' is already ' + errand.status + '.');
			return patch({ status: 'canceled', pending_text: '', pending_kind: '', held_night: false, result: 'canceled by the owner' }, 'Errand ' + errand.code + ' canceled. Nobody was told.');
		}
		if (cmd.command === 'resume') {
			if (errand.status !== 'paused') return owner('Errand ' + errand.code + ' is not paused.');
			return patch({ status: errand.prev_status && ACTIVE.includes(errand.prev_status) ? errand.prev_status : 'contacting', prev_status: '', last_activity_at: new Date(now).toISOString() }, 'Errand ' + errand.code + ' continues.');
		}
		if (cmd.command === 'send' || cmd.command === 'say') {
			const level = effectiveAutonomy(errand, settings);
			let text = cmd.command === 'say' ? cmd.rest.trim() : String(errand.pending_text || '');
			if (!text) return owner(cmd.command === 'say' ? 'Send /dizer ' + errand.code + ' followed by the text.' : 'Errand ' + errand.code + ' has no message waiting.');
			if (!['approved', 'contacting', 'waiting', 'needs_owner'].includes(errand.status)) return owner('Errand ' + errand.code + ' is ' + errand.status + ', so nothing can be sent now.');
			if (paused) return owner('The assistant is paused. Send /continuar first.');
			if (level === 'L0') return owner('Autonomy is L0 (draft only). Copy the text and send it yourself:\n' + text);
			const kind = cmd.command === 'say' ? (errand.first_sent_at ? 'reply' : 'first') : String(errand.pending_kind || 'reply');
			const checked = egressPersonal({ text, errand, settings });
			if (!checked.ok) return owner('I did not send it: ' + checked.reason + '.');
			// A waiting first message already carries its intro line; the owner's own words get it here.
			if (cmd.command === 'say' && kind === 'first' && !(state && state.intro === false)) text = introLine(errand.language, settings.owner_name) + '\n\n' + text;
			if (!errand.first_sent_at && firstContactsToday(rows, now, settings) >= (Number(settings.max_first_contacts_per_day) || 5)) return owner('You reached the limit of first contacts for today. Send /enviar ' + errand.code + ' tomorrow.');
			if (inNight(now, settings)) return patch({ pending_text: text, pending_kind: kind, held_night: true, held_approved: true }, 'It is night. The message to ' + (errand.counterpart_name || errand.counterpart_phone) + ' is held until ' + (settings.night_until || '07:00') + '.');
			return sendEffect(errand, text, kind, now, e.event_id, 'The message went to ' + (errand.counterpart_name || errand.counterpart_phone) + '.', settings);
		}
		return none('a command with no rule');
	}

	if (role === 'takeover') {
		const phone = digits(e.to_number);
		const errand = rows.find((r) => digits(r.counterpart_phone) === phone && ['contacting', 'waiting', 'approved', 'needs_owner'].includes(r.status));
		if (!errand) return none('the owner wrote to someone who has no open errand');
		return { action: 'effect', code: errand.code, errand_patch: { status: 'paused', prev_status: ACTIVE.includes(errand.status) ? errand.status : 'contacting', pending_text: '', pending_kind: '', held_night: false }, owner_text: 'You wrote to ' + (errand.counterpart_name || errand.counterpart_phone) + ' yourself, so errand ' + errand.code + ' is paused. Send /continuar ' + errand.code + ' to hand it back.', owner_key: 'owner-' + e.event_id };
	}

	if (role === 'contact') {
		const phone = digits(e.from_number);
		const errand = rows.find((r) => digits(r.counterpart_phone) === phone && OPEN.includes(r.status) && r.status !== 'draft');
		if (!errand) return none('a message from someone with no open errand');
		assertStatus(errand.status);
		// A text held on its own was written before this message: it waits for /enviar from now on, whatever the errand is doing.
		const unhold = errand.held_night === true && errand.held_approved !== true ? { held_night: false } : {};
		const unholdNote = Object.keys(unhold).length ? '\nThe waiting message was written before this one, so it no longer goes out on its own.' : '';
		// A message that could not be read in full may hold what the unread part says: an L2 errand drops to L1 for good.
		if (cut) return { action: 'effect', code: errand.code, errand_patch: { last_activity_at: new Date(now).toISOString(), ...unhold, ...(errand.autonomy === 'L2' ? { autonomy: 'L1' } : {}) }, owner_text: (errand.counterpart_name || errand.counterpart_phone) + ' wrote a message on errand ' + errand.code + ' that I could not read in full. Look at it in the chat.', owner_key: 'owner-' + e.event_id };
		const text = readable.trim();
		// A message nobody read (a picture, a voice note, a file without text) may hold anything: an L2 errand drops to L1 for good.
		const unread = !text;
		const entry = { code: errand.code, who: 'counterpart', text: text.slice(0, 1500) || '(a ' + (e.content_type || 'unreadable') + ' message)' };
		// The thread keeps only its last 3000 characters, so a sensitive message is remembered on the errand itself: from now on it is at most L1.
		const stamp = { last_activity_at: new Date(now).toISOString(), ...unhold, ...(errand.autonomy === 'L2' && (unread || sensitiveText(text)) ? { autonomy: 'L1' } : {}) };
		if (['paused', 'needs_owner', 'approved'].includes(errand.status) || paused) return { action: 'effect', code: errand.code, errand_patch: stamp, thread_entry: entry, owner_text: errand.status === 'paused' ? '' : 'New message from ' + (errand.counterpart_name || errand.counterpart_phone) + ' on errand ' + errand.code + ': ' + text.slice(0, 300) + unholdNote, owner_key: 'owner-' + e.event_id };
		if (errand.pending_text) return { action: 'effect', code: errand.code, errand_patch: stamp, thread_entry: entry, owner_text: 'New message from ' + (errand.counterpart_name || errand.counterpart_phone) + ' on errand ' + errand.code + ' while a message waits: ' + (text.slice(0, 300) || '(a ' + (e.content_type || 'non-text') + ' message)') + unholdNote + '\n/enviar ' + errand.code + ' sends the waiting message, /dizer ' + errand.code + ' text replaces it, /cancelar ' + errand.code + ' drops the errand.', owner_key: 'owner-' + e.event_id };
		if (!text) return { action: 'effect', code: errand.code, errand_patch: { ...stamp, status: 'needs_owner' }, thread_entry: { ...entry, text: '(a ' + e.content_type + ' message)' }, owner_text: (errand.counterpart_name || errand.counterpart_phone) + ' sent a ' + e.content_type + ' on errand ' + errand.code + '. I read only text. Look at it in the chat and answer with /dizer ' + errand.code + ' text, or /cancelar ' + errand.code + '.', owner_key: 'owner-' + e.event_id };
		return { action: 'write', purpose: 'reply', code: errand.code, incoming: text, errand_patch: stamp, thread_entry: entry, owner_key: 'owner-' + e.event_id };
	}
	return none('a role with no rule');
}

/** The effect of a message that really leaves: marks the errand, the first contact and the thread. */
function sendEffect(errand, text, kind, now, key, ownerText, settings) {
	const first = !errand.first_sent_at;
	return {
		action: 'effect',
		code: errand.code,
		errand_patch: {
			status: errand.status === 'needs_owner' || errand.status === 'approved' ? 'contacting' : errand.status,
			pending_text: '', pending_kind: '', held_night: false, held_approved: false,
			intro_sent: errand.intro_sent || kind === 'first',
			first_sent_at: first ? new Date(now).toISOString() : errand.first_sent_at,
			last_activity_at: new Date(now).toISOString(),
		},
		send_text: text,
		send_key: 'errand-' + errand.code + '-' + key,
		thread_entry: { code: errand.code, who: 'assistant', text: text.slice(0, 1500) },
		owner_text: ownerText,
		owner_key: 'owner-' + key,
	};
}

/**
 * Reads the writer agent and turns it into an effect. The writer only proposes: a message goes through the egress check,
 * through the autonomy level and through the night window, and anything unclear becomes a question to the owner.
 */
function readWriter(input) {
	const { out, work, errand, state, settings, now, errands } = input;
	const name = errand ? errand.counterpart_name || errand.counterpart_phone : '';
	const ask = (reason) => ({
		action: 'effect', code: errand.code,
		errand_patch: { ...(work.errand_patch || {}), status: 'needs_owner', pending_text: '', pending_kind: '' },
		thread_entry: work.thread_entry,
		owner_text: 'Errand ' + errand.code + ' needs you. ' + reason + (work.incoming ? '\n' + name + ' wrote: ' + String(work.incoming).slice(0, 300) : '') + '\nAnswer with /dizer ' + errand.code + ' text, or /cancelar ' + errand.code + '.',
		owner_key: work.owner_key,
	});
	// The model took seconds: what was true when the work was decided may no longer be. The caller passes the errand and the
	// state read AFTER the model answered; a paused assistant or an errand that moved on gets the thread entry and nothing else.
	const allowedNow = work.purpose === 'first' ? ['draft', 'approved'] : ['contacting', 'waiting'];
	if (!errand || (state && state.paused === true) || !allowedNow.includes(errand.status) || (work.purpose !== 'first' && errand.pending_text)) {
		return { action: 'effect', code: errand ? errand.code : work.code, errand_patch: errand && !['canceled', 'done', 'expired', 'failed'].includes(errand.status) ? { last_activity_at: (work.errand_patch || {}).last_activity_at || errand.last_activity_at, ...(errand.autonomy === 'L2' && (work.errand_patch || {}).autonomy === 'L1' ? { autonomy: 'L1' } : {}) } : {}, thread_entry: errand ? work.thread_entry : undefined, owner_text: errand ? '' : 'Errand ' + work.code + ' is gone, so the drafted message was dropped.', owner_key: work.owner_key };
	}
	let o = out;
	if (typeof o === 'string') {
		try { o = JSON.parse(o.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()); } catch (error) { o = null; }
	}
	if (!o || typeof o !== 'object') return ask('The assistant did not return a readable decision.');
	const base = { ...(work.errand_patch || {}) };
	const firstMessage = work.purpose === 'first' || !errand.first_sent_at;
	if (firstMessage && (o.action === 'wait' || o.action === 'done')) return ask('The assistant did not write the first message.');
	if (o.action === 'wait') return { action: 'effect', code: errand.code, errand_patch: { ...base, status: 'waiting' }, thread_entry: work.thread_entry, owner_text: '', owner_key: work.owner_key };
	if (o.action === 'done') {
		const result = String(o.result || '').trim().slice(0, 500);
		if (!result) return ask('The assistant said it is done but gave no result.');
		return { action: 'effect', code: errand.code, errand_patch: { ...base, status: 'done', pending_text: '', pending_kind: '', held_night: false, result }, thread_entry: work.thread_entry, owner_text: 'Errand ' + errand.code + ' is done (' + name + ').\nResult: ' + result, owner_key: work.owner_key };
	}
	if (o.action === 'needs_owner') return ask(String(o.reason || 'The assistant asked for you.').slice(0, 300));
	if (o.action !== 'reply' || typeof o.text !== 'string') return ask('The assistant returned an unclear decision.');
	if (typeof o.confidence === 'number' && o.confidence < 0.6) return ask('The assistant was not confident enough to write.');
	let text = o.text.trim();
	const kind = work.purpose === 'first' ? 'first' : work.purpose === 'nudge' ? 'nudge' : 'reply';
	const checked = egressPersonal({ text, errand, settings });
	if (!checked.ok) return ask('I blocked the message I drafted: ' + checked.reason + '.');
	const introOn = !(state && state.intro === false);
	if (kind === 'first' && introOn) text = introLine(errand.language || o.language, settings.owner_name) + '\n\n' + text;
	let level = effectiveAutonomy(errand, settings);
	// A card with a harmless goal can still end up asking for money or a document: what is written and what came in count too.
	const downgraded = level === 'L2' && (sensitiveText(text) || sensitiveText(work.incoming));
	if (downgraded) level = 'L1';
	// Written on the errand, not worked out again from a thread that is cut: it stays at L1 for good.
	const hold = { ...base, pending_text: text, pending_kind: kind, held_night: false, held_approved: false, ...(downgraded && errand.autonomy === 'L2' ? { autonomy: 'L1' } : {}) };
	const card = 'Errand ' + errand.code + ', message to ' + name + ':\n"' + text + '"\n' + (level === 'L0' ? 'Autonomy is L0: copy it and send it yourself.' : 'Send /enviar ' + errand.code + ' to send it, /dizer ' + errand.code + ' text for your own words, /cancelar ' + errand.code + ' to stop.');
	// Nothing leaves on its own unless the model said how sure it was: a missing or null confidence waits for /enviar like L1.
	const sure = typeof o.confidence === 'number' && o.confidence >= 0.6;
	if (level !== 'L2' || !sure) return { action: 'effect', code: errand.code, errand_patch: hold, thread_entry: work.thread_entry, owner_text: card, owner_key: work.owner_key };
	if (!errand.first_sent_at && firstContactsToday(errands, now, settings) >= (Number(settings.max_first_contacts_per_day) || 5)) return { action: 'effect', code: errand.code, errand_patch: hold, thread_entry: work.thread_entry, owner_text: 'You reached the limit of first contacts for today. The message waits: send /enviar ' + errand.code + ' tomorrow.', owner_key: work.owner_key };
	if (inNight(now, settings)) return { action: 'effect', code: errand.code, errand_patch: { ...hold, held_night: true, held_approved: false }, thread_entry: work.thread_entry, owner_text: 'It is night. The message to ' + name + ' is held until ' + (settings.night_until || '07:00') + '.', owner_key: work.owner_key };
	const sent = sendEffect({ ...errand, status: base.status || errand.status }, text, kind, now, work.owner_key.replace(/^owner-/, ''), '', settings);
	return { ...sent, errand_patch: { ...base, ...sent.errand_patch }, thread_entry: [work.thread_entry, sent.thread_entry].filter(Boolean) };
}

/**
 * Why a message held for the night must not go out now, or null when it may. The hold was decided hours ago: the autonomy
 * level, the never share words or the card may have changed since. Never at L0; an automatic hold only while the level is
 * still L2; a hold the owner approved at any level above L0.
 */
function releaseBlock(errand, settings) {
	const level = effectiveAutonomy(errand, settings);
	if (level === 'L0') return 'the autonomy is L0 now, so nothing leaves on its own';
	if (level !== 'L2' && errand.held_approved !== true) return 'the autonomy is ' + level + ' now and you had not approved this message';
	if (sensitiveText(errand.pending_text) && errand.held_approved !== true) return 'the message touches money, a document or a secret and you had not approved it';
	const checked = egressPersonal({ text: errand.pending_text, errand, settings });
	return checked.ok ? null : 'the message no longer passes the checks (' + checked.reason + ')';
}

/** What the clock decides every 15 minutes: expiry at the deadline, at most two nudges, release of messages held for the night. */
function sweep(input) {
	const { errands, state, settings, now } = input;
	const items = [];
	const t = new Date(now).getTime();
	const maxNudges = Number(settings.max_nudges) >= 0 ? Number(settings.max_nudges) : 2;
	const after = (Number(settings.nudge_after_hours) || 24) * 3600 * 1000;
	for (const errand of errands || []) {
		if (!errand || !errand.code) continue;
		assertStatus(errand.status);
		if (!OPEN.includes(errand.status)) continue;
		const name = errand.counterpart_name || errand.counterpart_phone;
		if (errand.deadline_at && new Date(errand.deadline_at).getTime() <= t) {
			items.push({ action: 'effect', kind: 'clock', code: errand.code, errand_patch: { status: 'expired', pending_text: '', pending_kind: '', held_night: false, result: 'no result before the deadline' }, owner_text: 'Errand ' + errand.code + ' with ' + name + ' expired without a result. Nobody was told.', owner_key: 'clock-expire-' + errand.code });
			continue;
		}
		if (state && state.paused === true) continue;
		if (errand.held_night === true && errand.pending_text && !inNight(now, settings)) {
			if (!errand.first_sent_at && firstContactsToday(errands, now, settings) >= (Number(settings.max_first_contacts_per_day) || 5)) continue;
			const slot = String(now).slice(0, 10);
			const blocked = releaseBlock(errand, settings);
			if (blocked) {
				const level = effectiveAutonomy(errand, settings);
				items.push({ action: 'effect', kind: 'clock', release_hold: true, code: errand.code, errand_patch: { held_night: false, held_approved: false }, owner_text: 'The message to ' + name + ' held for the night was not sent: ' + blocked + '.\n' + (level === 'L0' ? 'Copy it and send it yourself:\n"' + errand.pending_text + '"' : 'Send /enviar ' + errand.code + ' to send it, or /cancelar ' + errand.code + '.'), owner_key: 'release-hold-' + errand.code + '-' + slot });
				continue;
			}
			items.push({ ...sendEffect(errand, errand.pending_text, errand.pending_kind || 'reply', now, 'release-' + errand.code + '-' + slot, 'The held message to ' + name + ' went out.', settings), kind: 'clock' });
			continue;
		}
		if (ACTIVE.includes(errand.status) && !errand.pending_text && Number(errand.nudges || 0) < maxNudges && t - new Date(errand.last_activity_at || errand.created_at).getTime() >= after * (Number(errand.nudges || 0) + 1)) {
			items.push({ action: 'write', kind: 'clock', purpose: 'nudge', code: errand.code, incoming: '', errand_patch: { nudges: Number(errand.nudges || 0) + 1 }, owner_key: 'clock-nudge-' + errand.code + '-' + (Number(errand.nudges || 0) + 1) });
		}
	}
	return items;
}

/**
 * A clock item was decided from rows read at the start of the sweep. Before it acts, the errand and the state are read
 * again: an errand the owner canceled, paused or changed since is left alone. Returns the item, or null to skip it.
 */
function confirmClock(item, errand, state, context) {
	if (!errand || !OPEN.includes(errand.status)) return null;
	const patch = item.errand_patch || {};
	if (patch.status === 'expired') return errand.deadline_at && new Date(errand.deadline_at).getTime() <= new Date(item.now).getTime() ? item : null;
	if (state && state.paused === true) return null;
	if (item.release_hold === true) return errand.held_night === true && errand.pending_text ? item : null;
	if (item.send_text !== undefined) {
		if (releaseBlock(errand, (context && context.settings) || {})) return null;
		if (!(errand.held_night === true && errand.pending_text === item.send_text && ['approved', 'contacting', 'waiting', 'needs_owner'].includes(errand.status))) return null;
		// Releases of one sweep count each other: the rows are read again before every item.
		const limit = Number((context && context.settings && context.settings.max_first_contacts_per_day)) || 5;
		if (!errand.first_sent_at && context && firstContactsToday(context.errands || [], item.now, context.settings || {}) >= limit) return null;
		return item;
	}
	if (item.purpose === 'nudge') return ACTIVE.includes(errand.status) && !errand.pending_text && Number(errand.nudges || 0) + 1 === Number((item.errand_patch || {}).nudges) ? item : null;
	return null;
}

/** The functions each function may call. The builder embeds these with it, and the test runs it with only these. */
const DEPENDENCIES = {
	localClock: [], inNight: ['localClock'], assertStatus: [], makeCode: [], parseOwner: [], foldText: [], sensitiveText: ['foldText'], sensitiveCard: ['sensitiveText', 'foldText'], effectiveAutonomy: ['sensitiveCard', 'sensitiveText', 'foldText'], releaseBlock: ['effectiveAutonomy', 'sensitiveText', 'egressPersonal', 'foldText'],
	firstContactsToday: ['localClock'], validateDraft: ['makeCode'], ownerCard: ['effectiveAutonomy', 'sensitiveCard', 'sensitiveText', 'foldText'], egressPersonal: ['foldText'], introLine: [],
	sendEffect: [], decide: ['parseOwner', 'assertStatus', 'effectiveAutonomy', 'sensitiveCard', 'egressPersonal', 'firstContactsToday', 'localClock', 'inNight', 'sendEffect', 'introLine', 'sensitiveText', 'foldText'],
	readWriter: ['egressPersonal', 'introLine', 'effectiveAutonomy', 'sensitiveCard', 'sensitiveText', 'firstContactsToday', 'localClock', 'inNight', 'sendEffect', 'foldText'],
	sweep: ['assertStatus', 'inNight', 'localClock', 'firstContactsToday', 'sendEffect', 'releaseBlock', 'effectiveAutonomy', 'sensitiveText', 'sensitiveCard', 'egressPersonal', 'foldText'],
	confirmClock: ['firstContactsToday', 'localClock', 'releaseBlock', 'effectiveAutonomy', 'sensitiveText', 'sensitiveCard', 'egressPersonal', 'foldText'],
};
const CONSTANTS = { OPEN, ACTIVE, STATUSES };

module.exports = { localClock, inNight, assertStatus, makeCode, parseOwner, foldText, sensitiveText, sensitiveCard, effectiveAutonomy, releaseBlock, firstContactsToday, validateDraft, ownerCard, egressPersonal, introLine, sendEffect, decide, readWriter, sweep, confirmClock, DEPENDENCIES, CONSTANTS };
