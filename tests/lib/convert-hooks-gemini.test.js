/**
 * Tests for scripts/lib/convert-hooks-gemini.js
 */

const assert = require('assert');
const { convertHooksToGemini } = require('../../scripts/lib/convert-hooks-gemini');

function test(name, fn) {
  try {
    fn();
    console.log(`  \u2713 ${name}`);
    return true;
  } catch (error) {
    console.log(`  \u2717 ${name}`);
    console.log(`    Error: ${error.message}`);
    return false;
  }
}

function runTests() {
  console.log('\n=== Testing convert-hooks-gemini ===\n');

  let passed = 0;
  let failed = 0;

  if (test('maps PreToolUse to BeforeTool', () => {
    const { geminiHooks } = convertHooksToGemini({
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo hi' }] }],
    });
    assert.ok('BeforeTool' in geminiHooks, 'Should have BeforeTool key');
    assert.ok(!('PreToolUse' in geminiHooks), 'Should not have PreToolUse key');
  })) passed++; else failed++;

  if (test('maps PostToolUse to AfterTool', () => {
    const { geminiHooks } = convertHooksToGemini({
      PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'echo done' }] }],
    });
    assert.ok('AfterTool' in geminiHooks);
  })) passed++; else failed++;

  if (test('maps Stop to AfterAgent', () => {
    const { geminiHooks } = convertHooksToGemini({
      Stop: [{ matcher: '*', hooks: [{ type: 'command', command: 'echo stop' }] }],
    });
    assert.ok('AfterAgent' in geminiHooks);
  })) passed++; else failed++;

  if (test('maps PreCompact to PreCompress', () => {
    const { geminiHooks } = convertHooksToGemini({
      PreCompact: [{ matcher: '*', hooks: [{ type: 'command', command: 'echo compact' }] }],
    });
    assert.ok('PreCompress' in geminiHooks);
  })) passed++; else failed++;

  if (test('passes through SessionStart and SessionEnd unchanged', () => {
    const { geminiHooks } = convertHooksToGemini({
      SessionStart: [{ matcher: '*', hooks: [{ type: 'command', command: 'echo start' }] }],
      SessionEnd: [{ matcher: '*', hooks: [{ type: 'command', command: 'echo end' }] }],
    });
    assert.ok('SessionStart' in geminiHooks);
    assert.ok('SessionEnd' in geminiHooks);
  })) passed++; else failed++;

  if (test('skips PostToolUseFailure with a warning', () => {
    const { geminiHooks, warnings } = convertHooksToGemini({
      PostToolUseFailure: [{ matcher: '*', hooks: [{ type: 'command', command: 'echo fail' }] }],
    });
    assert.ok(!('PostToolUseFailure' in geminiHooks), 'Should not include unsupported event');
    assert.ok(warnings.some(w => w.includes('PostToolUseFailure')), 'Should warn about skipped event');
  })) passed++; else failed++;

  if (test('drops async field from hook entries', () => {
    const { geminiHooks } = convertHooksToGemini({
      PreToolUse: [{
        matcher: '*',
        hooks: [{ type: 'command', command: 'echo x', async: true, timeout: 5 }],
      }],
    });
    const hook = geminiHooks.BeforeTool[0].hooks[0];
    assert.ok(!('async' in hook), 'async field should be dropped');
    assert.strictEqual(hook.timeout, 5, 'timeout should be preserved');
  })) passed++; else failed++;

  if (test('replaces CLAUDE_PLUGIN_ROOT with ECC_PLUGIN_ROOT in commands', () => {
    const { geminiHooks } = convertHooksToGemini({
      PreToolUse: [{
        matcher: 'Bash',
        hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/scripts/foo.js"' }],
      }],
    });
    const cmd = geminiHooks.BeforeTool[0].hooks[0].command;
    assert.ok(!cmd.includes('CLAUDE_PLUGIN_ROOT'), 'Should not contain CLAUDE_PLUGIN_ROOT');
    assert.ok(cmd.includes('ECC_PLUGIN_ROOT'), 'Should contain ECC_PLUGIN_ROOT');
  })) passed++; else failed++;

  if (test('preserves matcher and description on blocks', () => {
    const { geminiHooks } = convertHooksToGemini({
      PreToolUse: [{
        matcher: 'Edit|Write',
        description: 'Format files',
        hooks: [{ type: 'command', command: 'prettier' }],
      }],
    });
    const block = geminiHooks.BeforeTool[0];
    assert.strictEqual(block.matcher, 'Edit|Write');
    assert.strictEqual(block.description, 'Format files');
  })) passed++; else failed++;

  if (test('handles empty hooks object', () => {
    const { geminiHooks, warnings } = convertHooksToGemini({});
    assert.deepStrictEqual(geminiHooks, {});
    assert.deepStrictEqual(warnings, []);
  })) passed++; else failed++;

  console.log(`\nResults: Passed: ${passed}, Failed: ${failed}\n`);
  return failed;
}

const failures = runTests();
process.exitCode = failures > 0 ? 1 : 0;
