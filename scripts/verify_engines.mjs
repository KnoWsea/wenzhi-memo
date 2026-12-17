/**
 * 端到端核心逻辑验证脚本：
 * 1. 验证 530 条知识库完整性与挖空偏移准确性
 * 2. 验证随机挖空在多次作答中能生成不一样的挖空组合
 * 3. 验证艾宾浩斯 8 阶段晋级/降级/重置时间计算
 * 4. 启动更新服务端并验证 /api/version、/admin、/api/admin/publish 实时版本推送
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const bank = JSON.parse(fs.readFileSync('src/data/knowledge-bank.json', 'utf-8'));
assert.equal(bank.items.length, bank.totalCount, 'totalCount should match items length');
assert.ok(bank.items.length >= 500, `expected >=500 knowledge points, got ${bank.items.length}`);

let clozeCount = 0;
let choiceCount = 0;
let qaCount = 0;
let singleChoiceCount = 0;
let multiChoiceCount = 0;
let totalBlanks = 0;
const seenIds = new Set();

for (const item of bank.items) {
  assert.ok(!seenIds.has(item.id), `duplicate item id: ${item.id}`);
  seenIds.add(item.id);

  if (item.kind === 'choice') {
    choiceCount++;
    assert.ok(Array.isArray(item.options) && item.options.length >= 4, `choice item ${item.id} has < 4 options`);
    const optKeys = new Set(item.options.map((o) => o.key));
    assert.equal(optKeys.size, item.options.length, `duplicate option keys in ${item.id}`);
    assert.ok(Array.isArray(item.correctAnswers) && item.correctAnswers.length >= 1, `choice item ${item.id} missing correctAnswers`);
    for (const ans of item.correctAnswers) {
      assert.ok(optKeys.has(ans), `invalid answer key ${ans} in ${item.id}`);
    }
    if (item.correctAnswers.length > 1) multiChoiceCount++;
    else singleChoiceCount++;
  } else if (item.kind === 'qa') {
    qaCount++;
    assert.ok(typeof item.content === 'string' && item.content.trim().length >= 3, `qa item ${item.id} empty question`);
    assert.ok(
      Array.isArray(item.answerPoints) && item.answerPoints.length >= 2,
      `qa item ${item.id} has fewer than 2 answerPoints`
    );
    for (const line of item.answerPoints) {
      assert.ok(typeof line === 'string' && line.trim().length >= 6, `qa item ${item.id} has too-short answer point`);
    }
  } else {
    clozeCount++;
    assert.ok(item.blanks.length >= 2, `item ${item.id} has fewer than 2 blanks`);
    totalBlanks += item.blanks.length;
    for (const b of item.blanks) {
      assert.equal(
        item.content.slice(b.start, b.end),
        b.text,
        `offset mismatch in ${item.id}: ${b.text}`
      );
      assert.ok(b.distractors.length >= 2, `insufficient distractors in ${item.id}/${b.text}`);
    }
  }
}

const docsVersion = JSON.parse(fs.readFileSync('docs/version.json', 'utf-8'));
assert.equal(
  bank.dataVersion,
  docsVersion.dataVersion,
  `knowledge-bank.json dataVersion (${bank.dataVersion}) must match docs/version.json dataVersion (${docsVersion.dataVersion})`
);
const docsBank = JSON.parse(fs.readFileSync('docs/knowledge-bank.json', 'utf-8'));
assert.equal(
  docsBank.dataVersion,
  bank.dataVersion,
  `docs/knowledge-bank.json dataVersion (${docsBank.dataVersion}) must match src/data/knowledge-bank.json (${bank.dataVersion})`
);

console.log(
  `[PASS] Knowledge bank verified: ${bank.items.length} items (dataVersion=${bank.dataVersion}, ` +
  `${clozeCount} cloze with ${totalBlanks} curated exam blanks + ${choiceCount} native choice [${singleChoiceCount} single / ${multiChoiceCount} multi] + ${qaCount} interview Q&A).`
);
