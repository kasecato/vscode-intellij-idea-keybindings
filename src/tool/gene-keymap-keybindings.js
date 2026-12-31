/*---------------------------------------------------------------------------*\
 * node src/tool/gene-keymap-keybindings.js [input] [-o output]
 *
 * Adds the `intellij-idea-keybindings.keymap` setting
 * (auto | mac | windows-linux, default: auto) and rewrites the
 * contributes.keybindings of src/package-with-comment.json so that the
 * selected style wins on every platform:
 *
 *   - Identical `key` and `mac` (and entries without a binding) are left
 *     untouched.
 *   - A missing or empty side is never derived from the other side:
 *     entries that originally had only a `mac` binding (an empty `key`
 *     or no `key` at all) stay mac-only, and entries that originally had
 *     only a `key` binding (no `mac` at all) stay key-only, so no new
 *     binding is invented for the other platform.
 *   - Differing `key`/`mac` pairs are split into two entries, each gated
 *     with a `when` clause on the keymap setting. If the conversion is a
 *     round trip (e.g. `key: shift+ctrl+[` and `mac: shift+cmd+[`), the
 *     two split entries end up identical apart from the gate, so the
 *     duplicate is dropped and the single entry keeps the original
 *     `when` without a gate.
 *       key entry: keymap == 'windows-linux' || (keymap == 'auto' && !isMac)
 *       mac entry: keymap == 'mac' || (keymap == 'auto' && isMac)
 *     so with `auto` the native OS style is used, while an explicit
 *     selection forces the other style on every platform. Each entry
 *     carries both `key` and `mac`: the other side is derived from the
 *     entry's own binding by modifier conversion, so the entry also
 *     works on the opposite OS (e.g. the mac entry for `cmd+o` also
 *     gets `key: ctrl+o`, and the key entry for `ctrl+n` also gets
 *     `mac: cmd+n`).
 *
 * The script is idempotent: entries already gated on the keymap setting
 * are left alone, so it can be re-run safely.
 *
 * package.json is regenerated from this file by `npm run compile`
 * (webpack copy plugin).
 *
 * Note: the keybindings array may contain comments (section headers and
 * commented-out entries). They are preserved verbatim and the entries are
 * re-serialized with the same indentation (12 spaces + JSON.stringify).
 *\*---------------------------------------------------------------------------*/

const fs = require('fs');

const KEYMAP_SETTING = 'config.intellij-idea-keybindings.keymap';
const MAC_GATE = `${KEYMAP_SETTING} == 'mac' || (${KEYMAP_SETTING} == 'auto' && isMac)`;
const KEY_GATE =
    `${KEYMAP_SETTING} == 'windows-linux' || (${KEYMAP_SETTING} == 'auto' && !isMac)`;

const MODIFIERS = new Set(['ctrl', 'alt', 'shift', 'cmd', 'win', 'meta', 'option', 'super']);

/*-----------------------------------------------------------------------*\
 * Key conversion (modifier keys only; the base key is never changed).
 *\*-----------------------------------------------------------------------*/

function parseChord(chord) {
    const parts = chord.split('+');
    if (parts.length === 1) {
        return { modifiers: [], base: parts[0] };
    }
    const modifiers = parts.slice(0, -1);
    if (!modifiers.every((modifier) => MODIFIERS.has(modifier))) {
        return null;
    }
    return { modifiers, base: parts[parts.length - 1] };
}

function convertChord(chord, direction) {
    const parsed = parseChord(chord);
    if (!parsed) {
        return null;
    }
    const { modifiers, base } = parsed;
    let mapped;
    if (direction === 'toMac') {
        // Windows/Linux -> macOS: ctrl and win become cmd.
        mapped = modifiers.map((modifier) =>
            modifier === 'ctrl' || modifier === 'win' ? 'cmd' : modifier
        );
    } else {
        // macOS -> Windows/Linux: cmd becomes ctrl, but when ctrl is already
        // present, cmd becomes win instead (ctrl+cmd+g -> ctrl+win+g).
        const hasCtrl = modifiers.includes('ctrl');
        mapped = modifiers.map((modifier) =>
            modifier === 'cmd' ? (hasCtrl ? 'win' : 'ctrl') : modifier
        );
    }
    // Dedupe, preserving the first occurrence (e.g. ctrl+win+x -> cmd+x).
    const seen = new Set();
    const deduped = [];
    for (const modifier of mapped) {
        if (!seen.has(modifier)) {
            seen.add(modifier);
            deduped.push(modifier);
        }
    }
    return [...deduped, base].join('+');
}

function convertBinding(binding, direction) {
    const converted = binding.split(' ').map((chord) => convertChord(chord, direction));
    if (converted.some((chord) => chord === null)) {
        return null;
    }
    return converted.join(' ');
}

function gate(when, gateExpression) {
    // Parenthesize the gate itself: `&&` binds tighter than `||`, so a
    // bare `A || B && C` gate would be read as `A || (B && C)`.
    return when ? `(${when}) && (${gateExpression})` : `(${gateExpression})`;
}

/*-----------------------------------------------------------------------*\
 * Configuration property (inserted once, before the keybindings array).
 *\*-----------------------------------------------------------------------*/

const CONFIG_ANCHOR =
    '                "intellij-idea-keybindings.useCamelHumpsWords": {\n' +
    '                    "type": "boolean",\n' +
    '                    "default": false,\n' +
    '                    "description": "Use \\"CamelHumps\\" words"\n' +
    '                }';

const KEYMAP_PROPERTY =
    '                "intellij-idea-keybindings.keymap": {\n' +
    '                    "type": "string",\n' +
    '                    "enum": [\n' +
    '                        "auto",\n' +
    '                        "mac",\n' +
    '                        "windows-linux"\n' +
    '                    ],\n' +
    '                    "enumItemDescriptions": [\n' +
    '                        "Follow the operating system (default)",\n' +
    '                        "Use macOS keybindings (\\"mac\\") on all platforms",\n' +
    '                        "Use Windows/Linux keybindings (\\"key\\") on all platforms"\n' +
    '                    ],\n' +
    '                    "default": "auto",\n' +
    '                    "description": "Which keybinding style to use. With \\"auto\\", the keybindings for the current operating system are used. Select \\"mac\\" to use the macOS keybindings (\\"mac\\") on Windows and Linux, or \\"windows-linux\\" to use the Windows/Linux keybindings (\\"key\\") on macOS."\n' +
    '                }';

function addKeymapProperty(text) {
    if (text.includes('"intellij-idea-keybindings.keymap"')) {
        return text;
    }
    const parts = text.split(CONFIG_ANCHOR);
    if (parts.length !== 2) {
        throw new Error('configuration anchor not found exactly once');
    }
    return parts[0] + CONFIG_ANCHOR + ',\n' + KEYMAP_PROPERTY + parts[1];
}

/*-----------------------------------------------------------------------*\
 * Splitting the keybindings array into comments and JSON objects,
 * preserving the leading whitespace of every segment.
 *\*-----------------------------------------------------------------------*/

function splitKeybindingsArray(text) {
    const keyIndex = text.indexOf('"keybindings"');
    if (keyIndex < 0) {
        throw new Error('no "keybindings" key found');
    }
    const arrayStart = text.indexOf('[', keyIndex);
    if (arrayStart < 0) {
        throw new Error('no keybindings array found');
    }
    const segments = [];
    let i = arrayStart + 1;
    let cursor = i; // position just after the previous segment's text
    // Separator commas belong to the preceding object, which re-renders
    // them, so the lead of every segment is the whitespace only.
    const lead = (from, to) => text.slice(from, to).replace(/^,/, '');
    while (i < text.length) {
        const char = text[i];
        if (char === '/' && text[i + 1] === '*') {
            const end = text.indexOf('*/', i) + 2;
            segments.push({
                type: 'comment',
                lead: lead(cursor, i),
                text: text.slice(i, end),
            });
            cursor = end;
            i = end;
            continue;
        }
        if (char === '{') {
            const bracePosition = i;
            let depth = 1;
            i++;
            // Scan to the matching closing brace.
            while (i < text.length) {
                const inner = text[i];
                if (inner === '"') {
                    i++;
                    while (i < text.length) {
                        if (text[i] === '\\') {
                            i += 2;
                            continue;
                        }
                        if (text[i] === '"') {
                            i++;
                            break;
                        }
                        i++;
                    }
                    continue;
                }
                if (inner === '{') {
                    depth++;
                } else if (inner === '}') {
                    depth--;
                    if (depth === 0) {
                        segments.push({
                            type: 'object',
                            lead: lead(cursor, bracePosition),
                            text: text.slice(bracePosition, i + 1),
                        });
                        cursor = i + 1;
                        i++;
                        break;
                    }
                }
                i++;
            }
            continue;
        }
        if (char === ']') {
            return {
                prefix: text.slice(0, arrayStart + 1),
                segments,
                trailing: text.slice(cursor, i),
                suffix: text.slice(i),
            };
        }
        i++;
    }
    throw new Error('keybindings array is not closed');
}

function serializeObject(entry) {
    return JSON.stringify(entry, null, 4).replace(/\n/g, '\n' + ' '.repeat(12));
}

/*-----------------------------------------------------------------------*\
 * Entry transformation.
 *\*-----------------------------------------------------------------------*/

function transformObject(entry, stats) {
    if (typeof entry.when === 'string' && entry.when.includes(KEYMAP_SETTING)) {
        stats.alreadyGated++;
        return [entry];
    }
    const hasKey = typeof entry.key === 'string';
    const hasMac = typeof entry.mac === 'string';
    // An empty or missing side means the entry only ever had a binding
    // for one platform: leave it untouched instead of inventing one for
    // the other platform from the existing binding.
    if ((hasKey && entry.key === '') || (!hasKey && hasMac)) {
        stats.macOnly++;
        return [entry];
    }
    if (hasKey && entry.key && !hasMac) {
        stats.keyOnly++;
        return [entry];
    }
    if (typeof entry.key === 'string' && entry.key && typeof entry.mac === 'string' && entry.mac) {
        if (entry.key === entry.mac) {
            stats.identical++;
            return [entry];
        }
        stats.expanded++;
        // Keep both `key` and `mac` on each entry: VS Code only reads
        // `key` on Windows/Linux and only `mac` on macOS, so the
        // counterpart of the entry's own binding must be present too,
        // converted from that binding (falling back to the original
        // counterpart when it cannot be converted).
        const keyEntry = { ...entry };
        keyEntry.mac = convertBinding(entry.key, 'toMac') ?? entry.mac;
        const macEntry = { ...entry };
        macEntry.key = convertBinding(entry.mac, 'toNonMac') ?? entry.key;
        // When the conversion is a round trip (e.g. `key: shift+ctrl+[`
        // and `mac: shift+cmd+[`), both split entries carry the same
        // `key` and `mac`, so they differ only in the gate: drop the
        // duplicate and keep the single entry with the original `when`.
        if (keyEntry.key === macEntry.key && keyEntry.mac === macEntry.mac) {
            stats.merged++;
            return [entry];
        }
        keyEntry.when = gate(entry.when, KEY_GATE);
        macEntry.when = gate(entry.when, MAC_GATE);
        return [keyEntry, macEntry];
    }
    stats.single++;
    return [entry];
}

function generate(inputPath, outputPath) {
    // src/package-with-comment.json uses CRLF line endings; normalize to LF
    // for processing and restore CRLF on write.
    const rawText = fs.readFileSync(inputPath, 'utf8');
    const usesCRLF = rawText.includes('\r\n');
    const text = addKeymapProperty(rawText.replace(/\r\n/g, '\n'));
    const { prefix, segments, trailing, suffix } = splitKeybindingsArray(text);
    const stats = {
        entries: 0,
        expanded: 0,
        merged: 0,
        macOnly: 0,
        keyOnly: 0,
        identical: 0,
        filled: 0,
        unfilled: 0,
        alreadyGated: 0,
        single: 0,
    };
    const rendered = [];
    let lastObjectIndex = -1;
    segments.forEach((segment, index) => {
        if (segment.type === 'object') {
            lastObjectIndex = index;
        }
    });
    segments.forEach((segment, index) => {
        if (segment.type === 'comment') {
            rendered.push(segment.lead + segment.text);
            return;
        }
        const entry = JSON.parse(segment.text);
        const outputs = transformObject(entry, stats);
        outputs.forEach((output, outputIndex) => {
            stats.entries++;
            const isLastOverall = index === lastObjectIndex && outputIndex === outputs.length - 1;
            rendered.push(segment.lead + serializeObject(output) + (isLastOverall ? '' : ','));
        });
    });
    let outputText = prefix + rendered.join('') + trailing + suffix;
    if (usesCRLF) {
        outputText = outputText.replace(/\n/g, '\r\n');
    }
    fs.writeFileSync(outputPath, outputText, 'utf8');
    console.log(
        `${inputPath}: ${stats.entries} entries written ` +
            `(${stats.expanded} expanded, ${stats.merged} merged, ${stats.macOnly} mac-only, ${stats.keyOnly} key-only, ${stats.identical} identical, ${stats.filled} filled, ` +
            `${stats.single} single, ${stats.alreadyGated} already gated, ${stats.unfilled} unfilled)`
    );
}

/*-----------------------------------------------------------------------*\
 * CLI: node src/tool/gene-keymap-keybindings.js [input] [-o output]
 *\*-----------------------------------------------------------------------*/

function main(argv) {
    const args = argv.slice(2);
    let input = 'src/package-with-comment.json';
    let output = null;
    for (let index = 0; index < args.length; index++) {
        if (args[index] === '-o') {
            output = args[++index];
        } else if (!args[index].startsWith('-')) {
            input = args[index];
        }
    }
    generate(input, output || input);
}

main(process.argv);
