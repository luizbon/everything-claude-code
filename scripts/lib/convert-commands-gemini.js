'use strict';

/**
 * Converts Claude Code markdown command files to Gemini CLI TOML format.
 *
 * Claude format: markdown with optional YAML frontmatter
 * Gemini format: TOML with `prompt` and optional `description` fields
 */

/**
 * Parses YAML frontmatter from a markdown string.
 * Returns { frontmatter, body } where frontmatter is a key-value object.
 */
function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: content };
  }

  const frontmatter = {};
  for (const line of match[1].split('\n')) {
    const kv = line.match(/^(\w[\w-]*):\s*(.*)$/);
    if (kv) frontmatter[kv[1]] = kv[2].trim();
  }

  return { frontmatter, body: match[2] };
}

/**
 * Escapes a string for use as a TOML multi-line basic string.
 * Uses triple-quoted strings to handle most content safely.
 */
function toTomlMultilineString(value) {
  // Escape backslashes and triple-double-quotes within the value
  const escaped = value.replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
  return `"""\n${escaped}\n"""`;
}

/**
 * Converts a Claude Code markdown command to Gemini CLI TOML format.
 *
 * @param {string} markdownContent - Full content of the .md command file
 * @param {string} [filename] - Optional filename for error context
 * @returns {string} TOML string
 */
function convertCommandToToml(markdownContent, filename = 'unknown') {
  const { frontmatter, body } = parseFrontmatter(markdownContent);

  // Replace Claude-specific argument placeholder with Gemini's
  const prompt = body.replace(/\$ARGUMENTS/g, '{{args}}').trimEnd();

  const lines = [];

  if (frontmatter.description) {
    lines.push(`description = ${JSON.stringify(frontmatter.description)}`);
  }

  lines.push(`prompt = ${toTomlMultilineString(prompt)}`);

  return lines.join('\n') + '\n';
}

module.exports = { convertCommandToToml, parseFrontmatter };
