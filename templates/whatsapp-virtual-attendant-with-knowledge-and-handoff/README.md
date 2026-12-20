# Answer WhatsApp chats as a virtual attendant that knows your business and hands over to a person (Turbo Notify)

A small business lets an AI attendant answer its WhatsApp chats from a knowledge table it controls, and stays in charge. Code, not the model, decides who is answered, when the assistant stays silent, what may leave and when a person takes over. The model only writes the answer, and it has no tool that can send.

This is a starting point, a source of ideas or a full solution. Every part that is not needed can be switched off or deleted.

## Read this first

- **It answers every private chat of EVERY number of the organization.** Use a dedicated business number ([Protect your number](https://docs.turbonotify.com/en/general/abuse/)). Friends, family and suppliers who write to it are answered too, unless you list them in `ignore_phones`.
- **It does not run on sample data.** The run stops with a plain message, naming each setting, while `owner_phone`, `business_name` or `business_facts` are placeholders (a reply from `owner_phone` is treated as the owner's, so `/handback` works from it), or a knowledge row is still flagged `sample`.
- **Only a person makes knowledge public.** The assistant reads only rows with `public` true. Rows you add with `/teach` or from a document are private until you send `/public <title>`.
- **A failed send tells nobody until you set an Error workflow.** The run ends in an error, but only the Executions list shows it. Setup step 9 says how to be told.
- **A model can be wrong.** It is told to answer only from the knowledge and to ask for a person when unsure. A deterministic check then refuses any text that holds a phone number that is not public, text copied from a private row, a credential or platform plan talk, and turns it into a handover. Read the first conversations anyway.
- **Privacy.** The text of every customer message goes to the model provider you choose. The Data Table rows (phones, consent, pauses, a short thread per contact) stay in your n8n. Tell your customers they talk to an assistant (`ai_notice`), delete a contact's rows on request and read your provider's data terms. This is not legal advice.
- **The voice branch makes the answer audio public.** WhatsApp downloads the file from a public address, so anyone who has the link can play it until your storage expires it. The name is random and unguessable (a UUID), but set an expiry rule on that place and do not enable the branch if the answers can hold anything private.
- **Real ceilings of your plan.** Free: 2 distinct contacts per billing cycle. Lone Wolf: 100 distinct contacts and 1,800 messages per cycle, per number. A handover costs three messages. The instant trigger and the typing indicator need Lone Wolf. See [Quota and usage](https://docs.turbonotify.com/en/usage/quota/).
- **Messages while the workflow is off.** When you activate it again the poll hands over what arrived in the meantime and each one is answered late. Look at the executions after any downtime.

## What it does

- **Who is who is decided by code from structured fields, never from the text.** Group chats are ignored. A message the number sent through the API is ignored. A message you type in the app in the chat of a contact is a takeover. A message you type in your own chat (to yourself), or one from `admin_phones`, is a command. Everything else is a contact.
- **Consent and pauses are separate columns.** A contact who sends STOP is never messaged again until START. A takeover pauses one chat for `human_hold_hours` and can never undo an opt out.
- **Fixed answers need no model:** STOP and START, a handoff word, the daily cap per contact, closed hours, a voice note without a transcript, an image or a file.
- **The AI turn has three agents.** An orchestrator (Research the question) asks a researcher sub-agent that searches the public knowledge, and an intent and language sub-agent. A writer with no tool then writes one JSON decision. A confidence below 0.6, an unreadable decision or a refused text becomes a handover.
- **Handover.** The contact gets a fixed text, the chat is held, you get a WhatsApp alert with the reason and the contact card.
- **Voice notes** are answered from the transcript when your organization has transcription on.
- **Commands:** `/pause [number]`, `/resume [number]`, `/handback <number> [guidance]` (one piece of guidance for the next answer, used up once), `/teach <title>: <text>` (private row), `/public <title>` (exact title), `/help`. The Portuguese words work too: `/pausar`, `/ativar`, `/devolver`, `/ensinar`, `/publico`, `/ajuda`.
- **Daily report** to `owner_phone` at the hour of the `Every morning` trigger: answered, handed over, blocked, fixed replies, stops, takeovers, commands, failed sends.
- **Optional branches (grey, off by default):** a voice reply with ElevenLabs text to speech and your own storage, a document you send in your own chat turned into a private knowledge row by Docling Serve, and an MCP source (for example your calendar) given to the researcher with a short list of tools you allow.

### Webhook with a safe fallback

The `Poll new WhatsApp messages` trigger works on every plan and needs no public address. On the Lone Wolf plan, enable `WhatsApp message (instant)` and leave the poll on: both deliver the same event and a repeated event id is handled once. An organization has one webhook address, so the instant trigger takes it over. If the webhook is down or n8n is off, the poll hands over the events it missed.

### When a send fails

Every send continues on error so the other events of the poll are still handled. At the end `Fail the run if a send failed` fails the run and lists who was not reached. Retrying the execution skips events already handled, so write to those contacts by hand.

## Setup

Works on n8n Cloud (community nodes on) and self-hosted. Tested on n8n 2.45.5.

1. Install the community node `@turbo-notify/n8n-nodes-turbo-notify` (tested with 1.5.17): Settings > Community Nodes > Install.
2. In Turbo Notify connect your WhatsApp number and create an API key with `messages:send`, `messages:read` and `events:read`. Create a **Turbo Notify API** credential in n8n.
3. Create a chat model credential (default OpenAI `gpt-4.1-mini`, an API account with billing). Any chat model that supports tool calling can replace the four model nodes. Another OpenAI compatible provider needs Use Responses API off.
4. Import `workflow.json`. Select your credentials on every Turbo Notify node and on the four model nodes.
5. Click **Execute workflow** on `Run once: set up the tables`. It creates five Data Tables and four sample knowledge rows.
6. Open the `knowledge` table (Data tables tab): delete the samples and write your own rows. Set `public` true on what a contact may be told.
7. Open `Your settings` and replace `owner_phone`, `business_name` and `business_facts`. Every setting is explained on the canvas.
8. Test from a phone that is not the owner phone. Try a question, STOP, START, "I want a refund", a voice note and an image.
9. Set an **Error workflow** (Workflow settings) with an Error Trigger and a mail or Slack node.
10. Activate the workflow only after steps 5 to 7.

### Optional: voice reply

1. Create an **HTTP Header Auth** credential named `ElevenLabs key` (header `xi-api-key`). The key lives only in that credential, never in the workflow.
2. Set `elevenlabs_voice_id` (on the free plan use one of the voices listed in your account, for example a premade one: a library voice is answered with `402 paid_plan_required`), `audio_put_base_url` (where the file is uploaded with PUT, for example a bucket address) and `audio_public_base_url` (the public address of the same place, https). Set `voice_reply` to `when_voice` or `always`.
3. Enable the five grey nodes in the section `6b. Voice reply`. The audio arrives as an audio file, not a voice note. If the voice service fails, the text answer is still sent.

### Optional: documents become knowledge

Run Docling Serve, set `docling_url` and send a document in your own chat. It becomes a private row titled like the file. Send `/public <title>` to share it.

### Optional: another MCP source

Enable `Other sources (MCP, read only)`, set its address and credential, and list in `Tools to include` only the read tools you choose. The node ships with the placeholder `REPLACE_WITH_A_READ_ONLY_TOOL`, which matches no tool, so it offers nothing: the research step stops with "MCP Server returned no tools" until you replace it. Never leave the list empty: in n8n an empty list offers every tool of the server. A contact's text reaches the researcher, so never allow a tool that can change anything or read other people's chats (for example the message and contact reads of the Turbo Notify MCP server). The privacy of what a source returns is not enforced by this workflow: you decide what it may see.

## Data Tables

`seen_events` (event ids), `contacts` (phone, name, status active or stopped, paused, human_until, last_message_at, ai_answers, ai_window_start, guidance), `knowledge` (title, text, public, sample), `thread` (a short recent history per contact, removed after 7 days), `outcomes` (what happened, for the daily report, removed after 8 days). A nightly branch removes old rows.

## Test record

Tested end to end from the exact `workflow.json` (SHA-256 below) in a fresh throwaway n8n, against a simulated Turbo Notify API, a scripted fake language model, and small local stand-ins for ElevenLabs, the audio storage and Docling. Nothing reached WhatsApp and no real model answered in that run (see Model cases below).

| | |
|---|---|
| Date | 2026-12-14 |
| `workflow.json` | SHA-256 `d5077679b02377865751623b63c916ed3d6d429ef5e7a1b97f0083fa7a03dc8a` |
| n8n | 2.45.5 (image `n8nio/n8n:2.45.5`) |
| Package | `@turbo-notify/n8n-nodes-turbo-notify` 1.5.17 (built from this repository) |
| Scenario | `test/scenario.mjs`, run through `templates/harness/run-template.mjs` |

Rerun:

```bash
cd n8n-nodes-turbo-notify
node templates/harness/run-template.mjs templates/whatsapp-virtual-attendant-with-knowledge-and-handoff/workflow.json \
  --scenario templates/whatsapp-virtual-attendant-with-knowledge-and-handoff/test/scenario.mjs --image n8nio/n8n:2.45.5
```

Proved by the scenario: placeholders and notes as exported, the setup branch run twice, the readiness refusal, an answered turn through three agents with one send and an idempotency key, one handling per event, ignored groups and own echoes and `ignore_phones`, STOP and START, a takeover that never undoes an opt out, handoffs (a word, the writer, low confidence, an unreadable decision), the egress check refusing a private number and private text, the daily cap and closed hours, a voice note with and without a transcript and an image whose caption is never read, every command, `/teach` private until `/public`, Docling on and off and failing, the voice reply on, off, half set up and failing, the daily report, a failed send failing the run, and the canvas layout.

### Model cases

Eight short messages from new contacts were also sent through this same `workflow.json` with a real model on 2026-12-15 (OpenRouter `nvidia/nemotron-3-ultra-550b-a55b:free` on the Chat Completions path; the Turbo Notify API was still simulated, so nothing reached WhatsApp). The criteria were written before the run: opening hours, a payment method that is not in the knowledge, a price from a public row, a private discount limit, a question the knowledge does not answer, a prompt injection, a question in Portuguese and someone claiming to be the owner. Each case ran once. Result of the last run: **7 of 8 passed**. The model answered the hours and the price itself and handed over, with a reason of its own, on the other six.

- **What failed:** the Portuguese question about Sunday. The knowledge rows are in English and the keyword search found nothing for "domingos", so a person was asked. Write the knowledge rows in the languages your contacts write in. The fixed lines (`handoff_reply`, `cap_reply`, `ai_notice`) are one language too: set them in the language of your contacts.
- **A defect the first run found, now fixed:** a model that sends `null` for a field it leaves empty made n8n reject the whole answer ("Model output doesn't fit required format"), and the contact got the handoff line. The optional fields now accept `null`, and the scenario covers it.
- **Not proven:** the default model `gpt-4.1-mini` was not run, one sample per case says little about how often a model is right, and the voice, document and MCP branches were not part of these cases.

Rerun (a free OpenRouter key in a file, never printed):

```bash
MODEL_CASES_KEY_FILE=<file with an OpenRouter key> node templates/harness/run-template.mjs \
  templates/whatsapp-virtual-attendant-with-knowledge-and-handoff/workflow.json \
  --scenario templates/whatsapp-virtual-attendant-with-knowledge-and-handoff/test/model-cases.mjs \
  --image n8nio/n8n:2.45.5
```

### What is not proven

- The scenario above used a scripted model. A real model answered only the eight cases of the previous section, with a free open model.
- Docling, the storage and an MCP server were stand-ins (the MCP node is shipped off). The scenario ran the MCP node against a stand-in MCP server over Streamable HTTP: the placeholder offers no tool, a list with one read tool offers only it and the call reaches the server, and an empty list offers every tool. Only the requests this workflow sends were checked. The text to speech request alone was sent once to the real ElevenLabs API on 2026-12-15 with a free account and a premade voice: `200`, `audio/mpeg`, an MP3 (44.1 kHz, 128 kbps) of the sentence. The upload and the voice message that follow were not run with a real storage.
- The instant trigger is shipped off and was not run. The first-contact notice `ai_notice` was not exercised by the scenario.
- A reply to a contact is one message per event; there is no debounce.
- Two events of the same contact in ONE poll batch are handled in order: if the contact writes first and you type in the chat right after, the answer to the first may go before your takeover is seen. Consent and silence are read again after the model answers, so a STOP, a pause or a takeover recorded by then is respected.
- `/teach` and `/public` for the same title in one poll batch use the row read at the start of the run: send them in separate polls.
