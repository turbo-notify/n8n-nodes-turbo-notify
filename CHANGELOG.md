# Changelog

## 1.5.19

- **New icon for the three WhatsApp nodes and the credential:** a white speech bubble on a green tile, easier to see in n8n.

## 1.5.18

- **Link Preview option on Send Text and Reply.** WhatsApp shows the first link of a text as a card with its title and picture. That stays on. Turn **Link Preview** off under Options to send the link as plain text, for example a one time sign in link.
- **The "number is not connected" error asks you to check the number's status first.** Turbo Notify reconnects a number on its own, so connect it only when it is not reconnecting.

## 1.5.17

The texts people read before they install the node now say what it does on WhatsApp.

- **The description of every operation says WhatsApp and what it does.** For example "Send a WhatsApp text message from your own number, to a phone number, a contact or a group" instead of "Send a text message", and "Check whether a WhatsApp message you sent is pending, sent, delivered, read or failed". This is the text the n8n.io page and the operation list show. The operation names and values are the same, so no workflow changes.
- **The node descriptions and the package description say what you can do with WhatsApp:** reminders, notices, replies, delivery checks, groups, and the trigger for incoming messages.
- **The credential is listed as "WhatsApp by Turbo Notify API"**, so a search for WhatsApp in the credential list finds it. Existing credentials keep working.
- **The Docs links point to the current pages** (the n8n guide), and the package homepage is the n8n guide.
- Nothing else changes: the node types, the parameters and the behaviour are the same.

## 1.5.16

The labels now start with WhatsApp and the search finds more of what people type.

- **WhatsApp by Turbo Notify**, **WhatsApp by Turbo Notify Trigger** and **WhatsApp by Turbo Notify Polling Trigger** are the names shown in the node panel and on the canvas. They start with WhatsApp, so the panel ranks them higher when you search for WhatsApp.
- **The search knows more words.** Each node answers to phrases such as "whatsapp send", "whatsapp message", "whatsapp calendar", "whatsapp incoming message" and "whatsapp webhook", and to the previous label ("turbo notify whatsapp").
- Nothing else changes: the node types, the parameters and the credential are the same, so a workflow that already uses the nodes keeps working, and a node you already placed keeps the name it had.
- The README, the six example workflows and the Docs links follow the new names.

## 1.5.15

- **The README says the package is verified by n8n.** The Install section no longer says the node appears on n8n Cloud "once n8n has verified the package".

## 1.5.14

Follows the new node names in the places 1.5.13 left behind.

- **The Docs link of the two triggers opens their section of the README.** The README headings carry the new names, and the two links still pointed at the old anchors, so they opened the top of the page.
- **The Webhook Signing Secret field says "Turbo Notify WhatsApp Trigger".**
- A test keeps every README link and every Docs link of a node on a real heading.

## 1.5.13

The nodes now carry the word WhatsApp in their name, so a search for WhatsApp in n8n and on n8n.io finds them.

- **Turbo Notify WhatsApp**, **Turbo Notify WhatsApp Trigger** and **Turbo Notify WhatsApp Polling Trigger** are the new names shown in the node panel and on the canvas. Nothing else changes: the node types, the parameters and the credential are the same, so a workflow that already uses them keeps working, and a node you already placed keeps the name it had.
- The six example workflows use the new node names and say WhatsApp in their title.
- The version is 1.5.13 from this release on.

## 0.3.5

Two more places where the form carried text that belongs in the README, found before the review reached them.

- **The credential notice is one sentence.** It says what you need (an account, a connected number, an API key) and points at the docs link. The first-week volume of a new number and the plan allowances are in the README, and in the error that names them when a send is refused.
- **The Typing field no longer states a plan.** The Lone Wolf requirement is in the README, next to Send Typing Indicator.
- The Polling Trigger error for too many events now says to choose Any Event, which is how to listen to every event.

## 0.3.4

Changes the n8n review asked for. Optional fields move inside a collection, and the trigger form no longer carries setup text.

- **Send Media: Caption and File Name are under Additional Fields**, next to Quoted Message ID. Audio and stickers have no caption, so it is ignored for them as before.
- **Turbo Notify Trigger: Number and Verify Signature are under Options**, beside Ignore Duplicates. Verify Signature is still on by default.
- **Turbo Notify Polling Trigger: Number is under a new Options collection.**
- **The notice on the Turbo Notify Trigger is gone.** The steps (where to paste the Production URL, how to try it with the Test URL), the hint to open **Webhook URLs** and the plan requirement are in the README.
- If a workflow already used one of these fields, set it again under the collection that now holds it.

## 0.3.3

- **A larger icon.** The mark is drawn in a square box and without the three thin accent arcs, so the bubble fills the slot n8n gives every node icon and reads about 15% larger next to the icons around it. The artwork is the same bubble and bolt.
- **The credential notice no longer quotes one plan's allowance as if it were everyone's.** It keeps the day-by-day volume of a new number (every plan) and sends the reader to Billing for the allowance of their own plan. The README table follows.
- **The Turbo Notify Trigger notice says where the address is.** n8n keeps **Webhook URLs** closed at the top of the step; the notice tells you to open it.

## 0.3.2

- The credential notice no longer ends with a link that n8n draws like plain text ("Open the setup guide"). It now points at the underlined **docs** link n8n shows above the form, which opens the same page. README: the button is **Execute step**, as n8n names it.

## 0.3.1

What a person meets on the first day, found by using the node against the production API.

- **The credential says what you need.** A notice at the top lists the account, the connected number and the API key, with the page that goes through it step by step, the volume a new number can send in its first week and the Free plan allowance. The credential and all three nodes now open the same documentation page.
- **Errors that stop a new user say what to do next.** `warmup_limit_exceeded` gives the day-by-day volume (50, 200, 500, 1,000 and 2,000) and how long until the count starts again at midnight UTC. `messages_quota_exceeded` and `contact_quota_exceeded` link to the plan page and give the reset date when the answer has one. `number_not_connected` and `not_authenticated` link to Numbers and API keys.
- **The node panel reads as the node.** n8n shows the description of the instant trigger above the list of actions of the grouped Turbo Notify node, so that description now describes the whole node.
- **`User-Agent: turbo-notify-n8n/<version>`** on every request, including the credential test, so Turbo Notify can tell n8n traffic apart.
- **A first workflow to import** (`send-first-message.json`) and notes about the Free plan in the other examples.
- README opens with what to do before the first message and the limits of the first day.

## 0.3.0

A breaking release: nobody had built on 0.2.x, so the nodes were redesigned instead of kept compatible. Re-add the nodes in workflows that used 0.2.x.

**Two triggers.** *Turbo Notify Trigger* is now a webhook (instant, signature checked, duplicates skipped). The polling trigger is now *Turbo Notify Polling Trigger* and listens to every event type the server emits (43, up from 13), or to all of them when none is chosen. Its Number option is a picker.

**Every value from an earlier node.**
- **Auto-Detect** recipient: one value that can be a phone number, a contact ID or a group ID.
- Contact and Group are pickers (list or ID) everywhere, including the Get Many filters. The plain ID fields are gone.
- Contact card phones as a list from an earlier node (**Phones Input**: JSON), emails as JSON.
- Numbers, dates (ISO text, epoch milliseconds, Luxon), booleans such as "false" and the text of an expression are understood. Dates in another format are refused with a hint instead of read as another date.

**Outputs for the next node.** Message steps return `id` (the message ID, replacing `message_id`), `number_alias` or `number_id` (the number used) and, for sends and the typing indicator, `to`. **Simplify** is on by default for Get too, and a simplified message keeps its `text`.

**New.** The API credential has a **Webhook Signing Secret** for the instant trigger, which refuses to start without it. Triggers have an **Any Event** option, and a test run shows the first delivery whatever the filters say. Operations: Send Typing Indicator, Message > Get Quota, Number > Get, Event > Get Many. A **Quoted Message ID** on the content sends. **Remind Before (Minutes)** replaces the two reminder fields. The `operation` value of the typing indicator is `sendTypingIndicator`.

**Removed.** The MIME Type option (it did nothing). The idempotency key moved from Additional Fields to its own **Options**.

**Safer bulk sends.** A send that came too early waits for the time the API asks and tries again (up to 3 times). Real runs set an Idempotency Key so Retry On Fail inside the same run never sends twice. Every item is checked before the first request. A repeated typed key for a different message is refused. Failures tell n8n why (rate limit, quota, credential, configuration, service unavailable), and the text a person reads survives n8n's own wrapping.

**Polling trigger.** Reads a two-minute look-back window and skips what it already handed on, so same-second and late-visible events are no longer lost.

**Smaller.** Requests time out after 30 seconds (reads) or 60 seconds (writes). A Base URL ending in `/v1` works. An empty Get Many filter and an unknown media type are refused. Clear messages for an empty value, an event ID where a message ID belongs, a server answer, a timeout and an unreachable server. Continue On Fail adds a `hint`.

## 0.2.1

- The package now publishes through the npm Trusted Publisher under the `@turbo-notify` scope (no token). No change to the nodes.

## 0.2.0

- The package moves to the Turbo Notify npm organization: it is now `@turbo-notify/n8n-nodes-turbo-notify`. Install it under the new name; the old name `n8n-nodes-turbo-notify` is deprecated and points here. Workflows that use the nodes need the new package installed (the node type is now `@turbo-notify/n8n-nodes-turbo-notify.turboNotify`).
- Clearer package description, more search keywords, and search aliases on both nodes (whatsapp, wa, notify).

## 0.1.1

- Message Delete now reports `deleted: true` next to what the API returned, so the next step of a workflow can check it. The package publishes through the npm Trusted Publisher (no token) from this release on.

## 0.1.0

First release.

- Credential Turbo Notify API (API key, tested with GET /v1/usage).
- Node Turbo Notify: Message (send text, media, location, contact card, calendar event and link button; reply, react, edit text, edit caption, delete, get status, get, get many), Contact, Group and Number.
- Node Turbo Notify Trigger: polling over GET /v1/events.
