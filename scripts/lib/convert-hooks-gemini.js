'use strict';

/**
 * Translates Claude Code hooks format to Gemini CLI hooks format.
 *
 * Event mapping:
 *   PreToolUse         → BeforeTool
 *   PostToolUse        → AfterTool
 *   SessionStart       → SessionStart
 *   Stop               → AfterAgent
 *   PreCompact         → PreCompress
 *   SessionEnd         → SessionEnd
 *   PostToolUseFailure → (no equivalent, skipped)
 */

const EVENT_MAP = {
  PreToolUse: 'BeforeTool',
  PostToolUse: 'AfterTool',
  SessionStart: 'SessionStart',
  Stop: 'AfterAgent',
  PreCompact: 'PreCompress',
  SessionEnd: 'SessionEnd',
};

const UNSUPPORTED_EVENTS = new Set(['PostToolUseFailure']);

/**
 * Translates a single hook command string.
 * Replaces Claude-specific env vars with Gemini-compatible equivalents.
 */
function translateCommand(command) {
  return command.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, '${ECC_PLUGIN_ROOT}');
}

/**
 * Translates a single Claude hook entry to Gemini format.
 * Drops `async` field (Gemini hooks are synchronous).
 */
function translateHookEntry(hook) {
  const result = { type: hook.type };
  if (hook.command) result.command = translateCommand(hook.command);
  if (hook.timeout != null) result.timeout = hook.timeout;
  // `async` is intentionally dropped — Gemini CLI does not support async hooks
  return result;
}

/**
 * Translates a Claude matcher block to a Gemini matcher block.
 * Matcher strings are already valid regex (pipe-separated tool names or "*").
 */
function translateMatcherBlock(block) {
  const geminiBlock = {};
  if (block.matcher != null) geminiBlock.matcher = block.matcher;
  if (block.description) geminiBlock.description = block.description;
  if (Array.isArray(block.hooks)) {
    geminiBlock.hooks = block.hooks.map(translateHookEntry);
  }
  return geminiBlock;
}

/**
 * Converts a Claude Code hooks object to Gemini CLI hooks format.
 *
 * @param {Record<string, Array>} claudeHooks - The hooks object from hooks.json
 * @returns {{ geminiHooks: Record<string, Array>, warnings: string[] }}
 */
function convertHooksToGemini(claudeHooks) {
  const geminiHooks = {};
  const warnings = [];

  for (const [event, matchers] of Object.entries(claudeHooks)) {
    if (UNSUPPORTED_EVENTS.has(event)) {
      warnings.push(`Skipped "${event}" — no Gemini CLI equivalent`);
      continue;
    }

    const geminiEvent = EVENT_MAP[event];
    if (!geminiEvent) {
      warnings.push(`Unknown event "${event}" — skipped`);
      continue;
    }

    if (!Array.isArray(matchers)) {
      warnings.push(`Event "${event}" has non-array matchers — skipped`);
      continue;
    }

    geminiHooks[geminiEvent] = matchers.map(translateMatcherBlock);
  }

  return { geminiHooks, warnings };
}

module.exports = { convertHooksToGemini };
