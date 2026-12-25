// YouTube chapters that would be ignored are said to be, before they are pasted.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chapterProblem } from '../../web/src/ui/format.ts';

test('chapters YouTube would ignore come with the reason', () => {
  assert.match(chapterProblem([0, 40], 120)!, /at least three/);
  assert.match(chapterProblem([0, 9, 12, 16], 120)!, /10 seconds.*3 of them \(the first at 0:00\)/);
  assert.match(chapterProblem([0, 30, 115], 120)!, /The one at 1:55 is shorter/);
  assert.equal(chapterProblem([0, 30, 60], 120), null);
});
