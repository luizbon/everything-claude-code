/**
 * Tests for scripts/lib/convert-commands-gemini.js
 */

const assert = require('assert');
const { convertCommandToToml, parseFrontmatter } = require('../../scripts/lib/convert-commands-gemini');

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
  console.log('\n=== Testing convert-commands-gemini ===\n');

  let passed = 0;
  let failed = 0;

  if (test('parseFrontmatter extracts description and body', () => {
    const { frontmatter, body } = parseFrontmatter('---\ndescription: My command\n---\nHello world');
    assert.strictEqual(frontmatter.description, 'My command');
    assert.strictEqual(body.trim(), 'Hello world');
  })) passed++; else failed++;

  if (test('parseFrontmatter returns empty frontmatter when absent', () => {
    const { frontmatter, body } = parseFrontmatter('Just a prompt');
    assert.deepStrictEqual(frontmatter, {});
    assert.strictEqual(body, 'Just a prompt');
  })) passed++; else failed++;

  if (test('convertCommandToToml includes description field', () => {
    const md = '---\ndescription: Run tests\n---\nRun the test suite';
    const toml = convertCommandToToml(md);
    assert.ok(toml.includes('description = "Run tests"'), 'Should include description');
  })) passed++; else failed++;

  if (test('convertCommandToToml includes prompt field', () => {
    const md = '---\ndescription: Run tests\n---\nRun the test suite';
    const toml = convertCommandToToml(md);
    assert.ok(toml.includes('prompt ='), 'Should include prompt');
    assert.ok(toml.includes('Run the test suite'), 'Prompt should contain body text');
  })) passed++; else failed++;

  if (test('replaces $ARGUMENTS with {{args}}', () => {
    const md = '---\ndescription: Greet\n---\nHello $ARGUMENTS';
    const toml = convertCommandToToml(md);
    assert.ok(toml.includes('{{args}}'), 'Should replace $ARGUMENTS with {{args}}');
    assert.ok(!toml.includes('$ARGUMENTS'), 'Should not contain $ARGUMENTS');
  })) passed++; else failed++;

  if (test('handles markdown with no frontmatter', () => {
    const md = 'Just a bare prompt with no frontmatter';
    const toml = convertCommandToToml(md);
    assert.ok(toml.includes('prompt ='), 'Should have prompt field');
    assert.ok(!toml.includes('description'), 'Should not have description when absent');
  })) passed++; else failed++;

  if (test('produces valid TOML structure', () => {
    const md = '---\ndescription: Test command\n---\nDo something useful';
    const toml = convertCommandToToml(md);
    // Basic structural checks
    assert.ok(toml.includes('description = '), 'Has description assignment');
    assert.ok(toml.includes('prompt = '), 'Has prompt assignment');
    assert.ok(toml.endsWith('\n'), 'Ends with newline');
  })) passed++; else failed++;

  console.log(`\nResults: Passed: ${passed}, Failed: ${failed}\n`);
  return failed;
}

const failures = runTests();
process.exitCode = failures > 0 ? 1 : 0;
