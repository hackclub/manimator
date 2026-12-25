import { test } from "node:test"
import assert from "node:assert/strict"
import { stringValue, stringCode, oneLine, manyLines } from "editor/python_string"

const read = code => stringValue(code).text
const again = code => stringCode(read(code), stringValue(code))

test("a string's escapes are read in one pass", () => {
  assert.equal(read(String.raw`"\\neq"`), String.raw`\neq`)
  assert.equal(read(String.raw`"a\nb"`), "a\nb")
  assert.equal(read(String.raw`r"\neq"`), String.raw`\neq`)
})

test("read and written back, a string is what it was", () => {
  for (const code of [String.raw`"\\neq"`, String.raw`"Hello\nWorld"`, String.raw`'it\'s'`, String.raw`r"\frac{1}{2}"`, '"""two\nlines"""', String.raw`"""a\\b"""`]) {
    assert.equal(again(code), code)
  }
})

test("what a raw string can't hold is written as an ordinary one", () => {
  const like = stringValue(String.raw`r"x"`)
  assert.equal(stringCode('say "x"', like), String.raw`"say \"x\""`)
  assert.equal(stringCode("a\nb", like), String.raw`"a\nb"`)
  assert.equal(stringCode("a\\", like), String.raw`"a\\"`)
})

test("a line break survives a one-line field", () => {
  assert.equal(oneLine("a\nb"), "a↵b")
  assert.equal(manyLines(oneLine("a\nb")), "a\nb")
})

test("concatenated string expressions are not misparsed as a single literal", () => {
  assert.equal(stringValue('"a" + "b"'), null)
  assert.equal(stringValue("'x' + 'y'"), null)
  assert.equal(stringValue('"""a""" + """b"""'), null)
  assert.equal(stringValue(String.raw`"say \"hi\""`).text, 'say "hi"')
})
