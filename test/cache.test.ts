import * as assert from 'assert';
import { ResultCache } from '../src/cache';
import { DictResult } from '../src/model';

function fakeResult(query: string): DictResult {
  return { kind: 'article', query, url: 'https://bkrs.info/slovo.php?ch=x', segments: [] };
}

describe('cache', () => {
  it('хранит и возвращает результат', () => {
    const c = new ResultCache();
    c.set('层', fakeResult('层'));
    assert.strictEqual(c.get('层')?.query, '层');
  });

  it('LRU: при переполнении удаляется самый старый', () => {
    const c = new ResultCache(true, 2);
    c.set('a', fakeResult('a'));
    c.set('b', fakeResult('b'));
    c.get('a'); // 'a' становится самым новым
    c.set('c', fakeResult('c')); // вытесняет 'b'
    assert.ok(c.get('a'), 'a должен остаться');
    assert.strictEqual(c.get('b'), undefined);
    assert.ok(c.get('c'));
    assert.strictEqual(c.size, 2);
  });

  it('выключенный кэш не хранит и не возвращает', () => {
    const c = new ResultCache(false);
    c.set('x', fakeResult('x'));
    assert.strictEqual(c.get('x'), undefined);
    assert.strictEqual(c.size, 0);
  });

  it('setEnabled(false) очищает', () => {
    const c = new ResultCache();
    c.set('x', fakeResult('x'));
    c.setEnabled(false);
    assert.strictEqual(c.size, 0);
    c.setEnabled(true);
    c.set('y', fakeResult('y'));
    assert.ok(c.get('y'));
  });
});
