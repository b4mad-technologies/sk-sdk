import assert from "node:assert/strict";
import { test } from "node:test";
import { EXAMPLE_RESULT_MAX_CHARS, exampleResultLines } from "../tool-reference-render.ts";

const max = EXAMPLE_RESULT_MAX_CHARS;
// A JSON string of exactly `length` characters, quotes included.
const stringOf = (length) => "a".repeat(length - 2);

test("keeps a result of exactly the limit whole", () => {
	const answer = exampleResultLines(stringOf(max));
	assert.equal(answer.shortened, undefined);
	assert.equal(answer.lines.join("\n").length, max);
});

test("cuts a single line one over the limit inside the line, with a marker", () => {
	const answer = exampleResultLines(stringOf(max + 1));
	assert.equal(answer.lines.length, 1);
	assert.equal(answer.lines[0].length, max);
	assert.ok(answer.lines[0].endsWith("…"));
	assert.equal(answer.shortened, `Result shortened: the first ${(max - 1).toLocaleString("en-US")} of ${(max + 1).toLocaleString("en-US")} characters are shown.`);
});

test("never splits an astral character at the cut", () => {
	const value = "a".repeat(max - 3) + "😀😀";
	const [line] = exampleResultLines(value).lines;
	assert.ok(line.endsWith("a…"));
	assert.equal(Array.from(line.slice(0, -1)).every((character) => character === "a" || character === '"'), true);
});

test("cuts a many-line result at a line boundary and counts what it shows", () => {
	const result = Array.from({ length: 400 }, (_, index) => `entry-${index}`);
	const json = JSON.stringify(result, null, 2);
	const answer = exampleResultLines(result);
	const shown = answer.lines.join("\n");
	assert.ok(shown.length <= max);
	assert.ok(json.startsWith(`${shown}\n`));
	assert.equal(answer.shortened, `Result shortened: the first ${shown.length.toLocaleString("en-US")} of ${json.length.toLocaleString("en-US")} characters are shown.`);
});
