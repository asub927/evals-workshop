import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { GET as rawSkillGET } from "../app/skills/eval-tutor/SKILL.md/route";

const CONTENT_SKILL = path.join("content", "skills", "eval-tutor", "SKILL.md");
const AGENT_SKILL = path.join(".agents", "skills", "eval-tutor", "SKILL.md");

test("the installable eval-tutor skill is identical in content/ and .agents/skills/", async () => {
  const [content, agent] = await Promise.all([readFile(CONTENT_SKILL, "utf8"), readFile(AGENT_SKILL, "utf8")]);
  assert.equal(content, agent);
  assert.match(content, /^---\nname: eval-tutor\ndescription: /);
  assert.ok(content.includes("## Rules that do not bend"));
  assert.ok(content.includes("One question at a time."));
  assert.ok(content.includes("Grade the grader."));
  assert.ok(content.includes("SHARE | level: 3.0 | calibration: 0.18 | lesson: <20 words>"));
  assert.ok(content.includes("SHARE | essay: 01 | oracle: 2/3 | verifier: 9/11 | lesson: <20 words>"));
  assert.ok(content.includes("/attempts/oracle-problem"));
  assert.ok(content.includes("11 recorded attempts, 5 passing, 6 failing"));
});

test("GET /skills/eval-tutor/SKILL.md returns the raw skill markdown", async () => {
  const expected = await readFile(CONTENT_SKILL, "utf8");
  const response = await rawSkillGET();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/markdown/);
  assert.match(response.headers.get("content-disposition") ?? "", /SKILL\.md/);
  assert.equal(await response.text(), expected);
});
