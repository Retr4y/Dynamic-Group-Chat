// NPC Turns — SillyTavern extension (approach A: one generation, split into messages).
//
// The model wraps each NPC's lines in <npc name="Name">...</npc>. After the reply is
// rendered, this extension splits it into separate chat messages, in order:
// the character's text stays in the original message and every NPC block becomes
// its own message under the NPC's name.

import { parseSegments, hasNpcTag } from './parser.js';

const MODULE = 'npc_turns';
const DEFAULT_AVATAR = 'img/ai4.png';

const DEFAULT_PROMPT = `[NPC Turn Formatting]
Whenever a character other than {{char}} and {{user}} speaks or acts in the scene, write that character's lines inside an <npc> tag with their name:

<npc name="Name">Their spoken lines and brief actions go here.</npc>

Rules:
- Use one <npc> block per NPC per turn. If two NPCs speak, write two separate blocks, one after the other, in the order they speak.
- Put everything that NPC says or does inside their own block. Do not mix their lines into the narration or into {{char}}'s text.
- Never use <npc> for {{char}} or {{user}}. Their text stays untagged.
- Narration and {{char}}'s dialogue stay outside the tags, as usual.
- Only add an NPC block when that NPC actually has something to say or do right now. Do not invent NPC interruptions just to use the format.
- Do not nest <npc> tags, and always close them with </npc>.
- Spell each NPC's name exactly the same way every time.

Example:
{{char}} glances at the door and sighs.
<npc name="Beto">Boss, the delivery just arrived.</npc>
<npc name="Pedro">And it's late again, as usual.</npc>
{{char}} nods. "Fine. Bring it in."`;

const defaultSettings = {
    enabled: true,
    injectPrompt: true,
    splitCharText: true,
    prompt: DEFAULT_PROMPT,
    avatars: '{}',
};

let busy = false;

function ctx() {
    return SillyTavern.getContext();
}

function getSettings() {
    const c = ctx();
    if (!c.extensionSettings[MODULE]) {
        c.extensionSettings[MODULE] = {};
    }
    const s = c.extensionSettings[MODULE];
    for (const [k, v] of Object.entries(defaultSettings)) {
        if (s[k] === undefined) s[k] = v;
    }
    return s;
}

function save() {
    ctx().saveSettingsDebounced();
}

// Reads a function from the context, falling back to script.js if this ST version does not expose it.
async function getFn(name) {
    const c = ctx();
    if (typeof c[name] === 'function') return c[name];
    try {
        const mod = await import('../../../../script.js');
        if (typeof mod[name] === 'function') return mod[name];
    } catch (e) {
        console.warn(`[NPC Turns] could not load ${name}`, e);
    }
    return null;
}

function applyPrompt() {
    const c = ctx();
    const s = getSettings();
    if (typeof c.setExtensionPrompt !== 'function') return;
    const types = c.extension_prompt_types ?? { IN_CHAT: 1 };
    const roles = c.extension_prompt_roles ?? { SYSTEM: 0 };
    const text = s.enabled && s.injectPrompt ? s.prompt : '';
    // In-chat, depth 1, system role: the model sees it right before the latest message.
    c.setExtensionPrompt(MODULE, text, types.IN_CHAT, 1, false, roles.SYSTEM);
}

function avatarFor(name) {
    try {
        const map = JSON.parse(getSettings().avatars || '{}');
        const key = Object.keys(map).find((k) => k.toLowerCase() === name.toLowerCase());
        if (key && map[key]) return map[key];
    } catch (e) {
        console.warn('[NPC Turns] invalid avatars JSON', e);
    }
    return DEFAULT_AVATAR;
}

function makeNpcMessage(seg) {
    return {
        name: seg.npc,
        is_user: false,
        is_system: false,
        send_date: new Date().toISOString(),
        mes: seg.text,
        force_avatar: avatarFor(seg.npc),
        extra: { npc_turn: true },
    };
}

function makeCharMessage(text, base) {
    const m = {
        name: base.name,
        is_user: false,
        is_system: false,
        send_date: new Date().toISOString(),
        mes: text,
        extra: {},
    };
    if (base.original_avatar) m.original_avatar = base.original_avatar;
    if (base.force_avatar) m.force_avatar = base.force_avatar;
    return m;
}

async function onMessageRendered(mesId) {
    const s = getSettings();
    if (!s.enabled || busy) return;

    const c = ctx();
    if (c.groupId) return; // not for group chats
    const chat = c.chat;
    const idx = Number(mesId);
    const msg = chat[idx];

    if (!msg || msg.is_user || msg.is_system) return;
    if (idx !== chat.length - 1) return; // only the message that was just generated
    if (!hasNpcTag(msg.mes)) return;

    busy = true;
    try {
        const skip = new Set([c.name1, c.name2].filter(Boolean).map((n) => n.toLowerCase()));
        const segs = parseSegments(msg.mes, skip);
        if (!segs.length) return;

        let list = segs;
        if (!s.splitCharText) {
            // All character text first, NPC turns after.
            const charText = segs.filter((x) => !x.npc).map((x) => x.text).join('\n\n');
            list = [...(charText ? [{ text: charText }] : []), ...segs.filter((x) => x.npc)];
        }

        const updateMessageBlock = await getFn('updateMessageBlock');
        const addOneMessage = await getFn('addOneMessage');
        const saveChat = (await getFn('saveChat')) ?? (await getFn('saveChatConditional'));
        if (!addOneMessage) {
            console.error('[NPC Turns] addOneMessage is unavailable; aborting.');
            return;
        }

        const base = { ...msg };
        let toAdd;

        if (list[0].npc) {
            // The reply starts with an NPC: there is no character text for the original message,
            // so remove it and post every segment as a new message.
            chat.pop();
            jQuery(`#chat .mes[mesid="${idx}"]`).remove();
            toAdd = list;
        } else {
            msg.mes = list[0].text;
            if (Array.isArray(msg.swipes)) msg.swipes[msg.swipe_id ?? 0] = msg.mes;
            if (updateMessageBlock) updateMessageBlock(idx, msg);
            toAdd = list.slice(1);
        }

        for (const seg of toAdd) {
            const m = seg.npc ? makeNpcMessage(seg) : makeCharMessage(seg.text, base);
            chat.push(m);
            await addOneMessage(m, { scroll: true });
        }

        if (saveChat) await saveChat();
    } catch (e) {
        console.error('[NPC Turns] failed to split message', e);
    } finally {
        busy = false;
    }
}

function renderSettings() {
    const s = getSettings();
    const html = `
    <div class="npc-turns-settings">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>NPC Turns</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <label class="checkbox_label npc-turns-row">
                    <input type="checkbox" id="npc_turns_enabled" ${s.enabled ? 'checked' : ''}>
                    <span>Enable NPC turns</span>
                </label>
                <label class="checkbox_label npc-turns-row">
                    <input type="checkbox" id="npc_turns_inject" ${s.injectPrompt ? 'checked' : ''}>
                    <span>Inject the formatting prompt automatically</span>
                </label>
                <label class="checkbox_label npc-turns-row">
                    <input type="checkbox" id="npc_turns_split" ${s.splitCharText ? 'checked' : ''}>
                    <span>Keep original order (split character text around NPC turns)</span>
                </label>

                <div class="npc-turns-row">
                    <b>Prompt</b>
                    <textarea id="npc_turns_prompt" class="text_pole"></textarea>
                    <input type="button" id="npc_turns_reset_prompt" class="menu_button" value="Reset prompt">
                </div>

                <div class="npc-turns-row">
                    <b>NPC avatars (JSON)</b>
                    <textarea id="npc_turns_avatars" class="text_pole" placeholder='{"Beto": "/user/images/beto.png"}'></textarea>
                    <small>Map NPC name to an image URL. NPCs not listed use the default avatar.</small>
                </div>
            </div>
        </div>
    </div>`;

    jQuery('#extensions_settings').append(html);
    jQuery('#npc_turns_prompt').val(s.prompt);
    jQuery('#npc_turns_avatars').val(s.avatars);

    jQuery('#npc_turns_enabled').on('change', function () {
        s.enabled = this.checked; save(); applyPrompt();
    });
    jQuery('#npc_turns_inject').on('change', function () {
        s.injectPrompt = this.checked; save(); applyPrompt();
    });
    jQuery('#npc_turns_split').on('change', function () {
        s.splitCharText = this.checked; save();
    });
    jQuery('#npc_turns_prompt').on('input', function () {
        s.prompt = this.value; save(); applyPrompt();
    });
    jQuery('#npc_turns_reset_prompt').on('click', () => {
        s.prompt = DEFAULT_PROMPT;
        jQuery('#npc_turns_prompt').val(DEFAULT_PROMPT);
        save(); applyPrompt();
    });
    jQuery('#npc_turns_avatars').on('input', function () {
        s.avatars = this.value; save();
    });
}

jQuery(() => {
    const c = ctx();
    const types = c.eventTypes ?? c.event_types;
    renderSettings();
    applyPrompt();
    c.eventSource.on(types.CHARACTER_MESSAGE_RENDERED, onMessageRendered);
    c.eventSource.on(types.CHAT_CHANGED, applyPrompt);
    console.log('[NPC Turns] loaded');
});
