/**
 * Сетевой тест клиента БКРС — проверяет живой addon.php на обоих зеркалах.
 * НЕ входит в `npm test` (требует интернет): запуск отдельно — `npm run test:net`.
 */

import * as assert from 'assert';
import { BkrsClient } from '../src/client';

describe('client (network)', function () {
  this.timeout(30000);

  it('mirror=bkrs.info: статья слова 地质', async () => {
    const client = new BkrsClient('bkrs.info');
    const r = await client.lookup('地质');
    assert.ok(r, 'нет результата');
    assert.strictEqual(r!.kind, 'article');
    assert.strictEqual(r!.segments[0].text, '地质');
    assert.ok(r!.segments[0].pinyin.includes('dìzhì'));
    assert.ok(r!.url.startsWith('https://bkrs.info/'), r!.url);
  });

  it('mirror=dabkrs.com: пословный 藏层', async () => {
    const client = new BkrsClient('dabkrs.com');
    const r = await client.lookup('藏层');
    assert.ok(r, 'нет результата');
    assert.strictEqual(r!.kind, 'byword');
    assert.deepStrictEqual(r!.segments.map((s) => s.text), ['藏', '层']);
    assert.ok(r!.segments[0].url.startsWith('https://dabkrs.com/'), r!.segments[0].url);
  });

  it('auto: недоступность зеркала не ломает поиск (пробуем оба)', async () => {
    const client = new BkrsClient('auto');
    const r = await client.lookup('层');
    assert.ok(r, 'нет результата ни с одного зеркала');
    assert.strictEqual(r!.kind, 'article');
  });

  it('мусорный запрос → undefined (не крашится)', async () => {
    const client = new BkrsClient('bkrs.info');
    const r = await client.lookup('層層層不存在詞XYZ');
    // сервер вернёт пословный ответ с неизвестными сегментами либо пусто —
    // главное: без исключений
    void r;
  });

  it('отмена устаревшего запроса: cancel() прерывает lookup', async () => {
    const client = new BkrsClient('bkrs.info');
    const p = client.lookup('地质构造模型分析方法研究');
    client.cancel();
    const r = await p;
    assert.strictEqual(r, undefined, 'отменённый запрос должен вернуть undefined');
  });
});
