/**
 * Antigravity prompt sections that DSH places separately from the persona.
 *
 * All portable behavioral sections (including DSH-native direct file link rules
 * without `file://` and `<conversation_transcript>` recall guidance backed by
 * `@deepseek-ai/dsh-tool-session-query` + `search_transcript`) are assembled in
 * `prompt-text.js`.
 *
 * Why `<artifacts>`' brain-directory rules are not re-hosted: those rules are
 * bound to Antigravity's `<appDataDir>/brain/<conversation-id>` directory, a
 * mechanism DSH does not have.
 */

/**
 * Retained as `false` for backward export compatibility now that DSH-native
 * `<conversation_transcript>` recall guidance is ported in `prompt-text.js`.
 */
export const NOT_PORTED_CONVERSATION_TRANSCRIPT = false;
