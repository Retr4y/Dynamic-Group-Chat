// Pure parsing logic (no SillyTavern dependencies), so it can be tested in Node.

// Matches <npc name="X">...</npc>. Also tolerates a missing closing tag
// (ends at the next <npc ...> or at the end of the text).
const NPC_RE = /<npc\s+name\s*=\s*["“]([^"”]+)["”]\s*>([\s\S]*?)(?:<\/npc\s*>|(?=<npc[\s>])|$)/gi;

/**
 * Splits a message into ordered segments.
 * Each segment is { text } (normal character text) or { npc, text } (an NPC turn).
 * Tags whose name is in `skipNames` (lowercase) are unwrapped into normal text.
 */
export function parseSegments(text, skipNames = new Set()) {
    const segs = [];
    const pushChar = (t) => {
        const clean = (t ?? '').trim();
        if (!clean) return;
        const prev = segs[segs.length - 1];
        if (prev && !prev.npc) {
            prev.text += '\n\n' + clean;
        } else {
            segs.push({ text: clean });
        }
    };

    let last = 0;
    let m;
    NPC_RE.lastIndex = 0;
    while ((m = NPC_RE.exec(text)) !== null) {
        pushChar(text.slice(last, m.index));
        const name = m[1].trim();
        const body = m[2].trim();
        if (skipNames.has(name.toLowerCase())) {
            pushChar(body);
        } else if (body) {
            segs.push({ npc: name, text: body });
        }
        last = m.index + m[0].length;
        if (m[0].length === 0) NPC_RE.lastIndex++;
    }
    pushChar(text.slice(last));
    return segs;
}

export function hasNpcTag(text) {
    return /<npc[\s>]/i.test(text ?? '');
}
