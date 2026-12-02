/**
 * Antigravity prompt sections that DSH places separately from the persona.
 *
 * Only one rule needs its own slot. The rest of Antigravity's prompt is
 * assembled in `prompt-text.js`; nothing here is rewritten.
 *
 * Why `<artifacts>`' file-link rules are not re-hosted: Antigravity's
 * communication_style section already carries the file:// link requirement,
 * which the persona includes. The link guidance inside `<artifacts>` is bound
 * to its artifact directory (`<appDataDir>/brain/<conversation-id>`), a
 * mechanism DSH does not have, so carrying it over would describe paths that do
 * not exist here.
 */

/**
 * Antigravity's `<conversation_transcript>` section has no DSH equivalent: it
 * documents `transcript.jsonl` paths under Antigravity's brain directory and a
 * `conversation://` link scheme. Exported only so the omission is explicit.
 */
export const NOT_PORTED_CONVERSATION_TRANSCRIPT = true;
