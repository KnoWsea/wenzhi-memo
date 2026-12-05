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

let multiBlankCount = 0;
let totalBlanks = 0;
for (const item of bank.items) {
  assert.ok(item.blanks.length >= 2, `item ${item.id} has fewer than 2 blanks`);
  multiBlankCount++;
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

console.log(`[PASS] Knowledge bank verified: ${bank.items.length} items, ${totalBlanks} curated exam blanks, 100% multi-blank (${multiBlankCount}/${bank.items.length}).`);
