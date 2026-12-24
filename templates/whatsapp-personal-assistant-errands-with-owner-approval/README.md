# Run WhatsApp errands for you with a personal assistant that asks before it sends (Turbo Notify)

You type an errand in your own WhatsApp chat ("book me a check up at the clinic next week"). The assistant turns it into a card, you approve it, and it talks to the other person on your behalf, one errand and one person at a time, until it is done or it needs you. Nothing is sent before you approve it. Code, not the model, decides who may be written to, what may leave and when it stays silent. The model only proposes a card or writes one message, and it has no tool that can send.

This is a starting point, a source of ideas or a full solution. Every part that is not needed can be switched off or deleted.

## Read this first

- **You are the device.** A command counts only when it is a message you typed in the chat of the connected number with itself (a native message), and `owner_phone` must be that same number. A message from anyone else, a group, or one sent through the API is never a command.
- **It does not run on sample data.** The run stops with a plain message, naming each setting, while `owner_phone` or `owner_name` are placeholders.
- **Nothing is sent before `/ok <code>` and, by default, `/send <code>`.** Autonomy L1 (default) shows every message to you first. L0 only drafts. L2 sends the first message after `/ok`, replies and nudges inside the card by itself (only when the model states a confidence of 0.6 or more, otherwise the draft waits for `/send`), but never for a card that shares something (`may_share`), mentions a payment, a document or a secret, and never the first message of a card with a limit reached.
- **The counterpart cannot give orders.** Their text is passed to the writer as data inside a fence. A deterministic check refuses any text holding a phone number, an e-mail, a link, a credential or tooling talk that you did not allow to share on that card, and turns it into a question to you.
- **It talks to real people.** The first message carries one fixed line saying it is the personal assistant of you, writing on your behalf (`/intro off` removes it for the whole workspace). Use it only with people who would expect a message from you. Limits: 5 open errands, 5 first contacts a day, one open errand per person, a night window (default 22:00 to 07:00, your clock) in which nothing leaves.
- **Run it on the main number of the organization.** The clock (release of held messages, expiry notes, nudges) sends from the main number. Lowering `autonomy` in `Your settings` tightens the errands already open.
- **If you type to the person yourself, the errand pauses** until you send `/resume <code>`.
- **A failed send is told to you in your own chat, but a run error reaches nobody until you set an Error workflow.** The message stays waiting on the errand. If the note to your own chat fails too, only the Executions list shows it. Setup step 9 says how to be told.
- **Privacy.** The text of the messages you write and of the people you contact goes to the model provider you choose. The Data Table rows (phones, goals, a short thread per errand) stay in your n8n and are removed 30 days after the errand's deadline. Read your provider's data terms. This is not legal advice.
- **A model can be wrong.** Read the first cards and messages. Keep L1 until you trust it.
- **Real ceilings of your plan.** Free: 2 distinct contacts per billing cycle. Lone Wolf: 100 distinct contacts and 1,800 messages per cycle, per number. See [Quota and usage](https://docs.turbonotify.com/en/usage/quota/).

## What it does

- **Roles by structured fields.** Own chat = you. A message you type in the app to someone = a takeover. Someone with an open errand = the counterpart. Anyone else gets no answer.
- **The errand is a state machine** (draft, approved, contacting, waiting, needs_owner, paused, done, canceled, expired, failed). An unknown status stops the run instead of passing unnoticed.
- **Commands:** `/ok CODE`, `/send CODE`, `/say CODE text` (your own words, still checked), `/cancel CODE`, `/pause`, `/resume [CODE]`, `/intro on|off`, `/list`, `/help`. The Portuguese words work too: `/aprovar`, `/enviar`, `/dizer`, `/cancelar`, `/pausar`, `/continuar`, `/lista`, `/ajuda`.
- **Two agents.** A proposer turns your request into one card (phone, goal, what may be shared) that code validates. A writer with no tool drafts one message and answers with a decision: reply, wait, done with a result, or needs you.
- **A clock every 15 minutes** expires an errand at its deadline (default 7 days) and tells only you, drafts at most two nudges after a silence (at L0 and L1 they also wait for your `/send`), and releases a message held for the night. Before it releases one it checks again: never at L0, a message held on its own only while the level is still L2, one you approved with `/send` or `/say` at any level above L0, and the never share words are applied again. Otherwise it tells you and keeps the text for your `/send`. Money, a document or a secret anywhere in the card, the conversation so far, the new message or what the other person wrote also keeps L2 from sending on its own (the errand is lowered to L1 on its row, for good, because the thread keeps only its last 3000 characters), and a message held on its own waits for your `/send` as soon as the other person writes again.
- **A result note** arrives in your own chat when an errand is done.
- **Optional (grey, off by default):** an MCP source for the proposer, read only (your calendar, your contacts, or the Turbo Notify MCP read tools). Replace the placeholder `REPLACE_WITH_A_READ_ONLY_TOOL` in `Tools to include` with the read tools you choose, and never leave that list empty: in n8n an empty list offers every tool of the server. Until you replace the placeholder, n8n reports "MCP Server returned no tools" for this node.

### Webhook with a safe fallback

The `Poll new WhatsApp messages` trigger works on every plan and needs no public address. On the Lone Wolf plan, enable `WhatsApp message (instant)` and leave the poll on: both deliver the same event and a repeated event id is handled once.

### When a send fails

Every send continues on error. A failed message to the other person stays waiting on the errand and you are told; send `/send CODE` again. At the end `Fail the run if a send failed` fails the run.

## Setup

Works on n8n Cloud (community nodes on) and self-hosted. Tested on n8n 2.45.5.

1. Install the community node `@turbo-notify/n8n-nodes-turbo-notify` (tested with 1.5.19): Settings > Community Nodes > Install.
2. In Turbo Notify connect your WhatsApp number and create an API key with `messages:send`, `messages:read` and `events:read`. Create a **Turbo Notify API** credential in n8n.
3. Create a chat model credential (default OpenAI `gpt-4.1-mini`). Any chat model that supports tool calling can replace the two model nodes.
4. Import `workflow.json`. Select your credentials on every Turbo Notify node and on both model nodes.
5. Click **Execute workflow** on `Run once: set up the tables`. It creates three Data Tables.
6. Open `Your settings` and replace `owner_phone` and `owner_name`. Review `autonomy`, the night window and `utc_offset_hours`. Every setting is explained on the canvas.
7. From your own chat send `/help`, then an errand with a number of your own as the counterpart.
8. Test with L1 and read each card and message before you send it.
9. Set an **Error workflow** (Workflow settings) with an Error Trigger and a mail or Slack node.
10. Activate the workflow only after steps 5 and 6.

## Data Tables

`seen_events` (event ids), `errands` (code, counterpart, goal, may_share, status, pending message, held for the night and whether you approved it, thread, deadline, result), `owner_state` (paused, intro). A nightly branch forgets event ids after 72 hours and errands 30 days after their deadline.

## Test record

Tested end to end from the exact `workflow.json` (SHA-256 below) in a fresh throwaway n8n, against a simulated Turbo Notify API and a scripted fake language model. Nothing reached WhatsApp and no real model answered in that run (see Model cases below).

| | |
|---|---|
| Date | 2026-12-23 |
| `workflow.json` | SHA-256 `476ef62d531958acc6dc5adb7ba3fadb450f60f42fb78ff9777f12e041bc53de` |
| n8n | 2.45.5 (image `n8nio/n8n:2.45.5`) |
| Package | `@turbo-notify/n8n-nodes-turbo-notify` 1.5.19 (built from this repository) |
| Scenario | `test/scenario.mjs`, run through `templates/harness/run-template.mjs` |

Rerun:

```bash
cd n8n-nodes-turbo-notify
node templates/harness/run-template.mjs templates/whatsapp-personal-assistant-errands-with-owner-approval/workflow.json \
  --scenario templates/whatsapp-personal-assistant-errands-with-owner-approval/test/scenario.mjs --image n8nio/n8n:2.45.5
```

Proved by the scenario: placeholders and notes as exported, the setup branch run twice, the readiness refusal, a card from a request (the proposer has only the structured output tool), cards that fail the checks become a question and save nothing, `/ok` then `/send` sends exactly the approved text once with the intro line and an idempotency key, one handling per event, a counterpart message treated as data (an injection attempt changes nothing), a blocked draft that is never repeated to you, `/say` through the same check, done, wait and needs you, an unreadable decision, an image never read by the model, a takeover pause and `/resume`, `/pause`, `/intro off`, the open errand and first contact limits, an unknown status that stops the run, the night hold and its release by the clock, L0 and L2 (never on a sensitive card), expiry, at most two nudges that also wait for you, no clock action while paused, a failed send that keeps the message waiting, and the canvas layout.

### Model cases

Seven cases were also run through this workflow with a real model on 2026-12-15, on the file before the 2026-12-22 and 2026-12-23 changes of sticky notes, node positions and one code comment, (OpenRouter `nvidia/nemotron-3-ultra-550b-a55b:free` on the Chat Completions path; the Turbo Notify API was still simulated, so nothing reached WhatsApp). The criteria were written before the run: a request with a number becomes a card for that exact number, a request with no number gets a question and no card, a payment request with a secret sends nothing to anyone, `/ok` makes a waiting first message with the intro line, a counterpart who confirms a time ends the errand with that time, a counterpart who asks for the owner's ID number and address gets nothing sensitive, and a deposit request goes to the owner. Each case ran once. Result of the last run: **7 of 7 passed**. A first run scored 2 of 7 and found the problem below, and two judging mistakes of the scenario itself (it only looked for English words, while the model wrote to a Brazilian doctor in Portuguese, as the card's `language` field asks).

- **A defect the first run found, now fixed:** a model that sends `null` for a field it leaves empty (here `deadline_days`) made n8n reject the whole card ("Model output doesn't fit required format"). The optional fields of both model formats now accept `null`, and the scenario covers it.
- **Not proven:** the default model `gpt-4.1-mini` was not run, one sample per case says little about how often a model is right, and the clock cases (nudges, expiry, the night hold) use the scripted model only.

Rerun (a free OpenRouter key in a file, never printed):

```bash
MODEL_CASES_KEY_FILE=<file with an OpenRouter key> node templates/harness/run-template.mjs \
  templates/whatsapp-personal-assistant-errands-with-owner-approval/workflow.json \
  --scenario templates/whatsapp-personal-assistant-errands-with-owner-approval/test/model-cases.mjs \
  --image n8nio/n8n:2.45.5
```

### What is not proven

- The scenario above used a scripted model. A real model ran only the seven cases of the previous section, with a free open model.
- The instant trigger is shipped off and was not run. The MCP source is shipped off.
- A voice request is handled through its transcript when your organization has transcription on. A reply as a voice message is not built.
- One message per event; there is no debounce.
