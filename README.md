# NPC Turns (SillyTavern extension)

Zeta-style NPC turns: when an NPC speaks in the story, it gets its own chat message
under its own name, without using a group chat.

## How it works

1. The extension injects a short prompt that tells the model to wrap each NPC's lines in
   `<npc name="Name">...</npc>`.
2. When the reply finishes, the extension splits it, in order:
   - {{char}}'s text stays in the original message.
   - Each `<npc>` block becomes a new chat message with the NPC's name.
   - Character text that comes after an NPC turn becomes a new message from {{char}}.
3. The new messages are saved in the chat history, so the model sees them next turn.

## Install

Copy this whole folder (`npc-turns`) to one of:

- `SillyTavern/data/<your-user>/extensions/npc-turns` (usually `data/default-user/extensions/npc-turns`)
- `SillyTavern/public/scripts/extensions/third-party/npc-turns`

Then restart SillyTavern, or reload the page. Settings are under **Extensions → NPC Turns**.

## Important: make the model see who is speaking

NPC messages are stored under the NPC's name. Make sure the prompt includes names:

- **Chat Completion:** in the preset settings, set **Character Names Behavior** (or "Add character names") to
  **Message content**.
- **Text Completion / Instruct:** enable **Include Names** (or use a template that prefixes `Name:`).

Without this, the model may not know which NPC said what.

## Settings

- **Enable NPC turns:** master switch.
- **Inject the formatting prompt:** turn off if you prefer to paste the prompt into your own preset.
- **Keep original order:** on = character text after an NPC turn becomes a new message; off = all character
  text first, NPC turns after.
- **NPC avatars (JSON):** `{"Beto": "/user/images/beto.png"}`. Names are case-insensitive.

## Limits

- Not active in group chats.
- One generation writes all NPCs, so the model voices them. Per-NPC generations are a planned approach B.
- The split runs only on the newest message. Swiping regenerates the original text and splits it again.
- If a small model forgets `</npc>`, the block ends at the next `<npc>` or at the end of the text.
- Tested: the parser (Node). Not tested: the SillyTavern side, because it needs a running instance.
  If it fails, open the browser console (F12) and look for `[NPC Turns]`.
