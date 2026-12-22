/**
 * Тесты парсера на реальных фикстурах ответа addon.php (test/fixtures).
 * Фикстуры скачаны с обоих зеркал 2026-12-22.
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { parseResponse } from '../src/parser';

const FIX = path.resolve(__dirname, '../../test/fixtures');

function load(name: string): string {
  const raw = fs.readFileSync(path.join(FIX, name), 'utf8');
  const json = JSON.parse(raw) as { data: string };
  assert.ok(typeof json.data === 'string', `${name}: нет поля data`);
  return json.data;
}

describe('parser', () => {
  it('статья одиночного иероглифа (层)', () => {
    const r = parseResponse('层', load('single_char_ceng.json'));
    assert.ok(r, 'результат не распознан');
    assert.strictEqual(r!.kind, 'article');
    assert.strictEqual(r!.segments.length, 1);
    const seg = r!.segments[0];
    assert.strictEqual(seg.text, '层');
    assert.ok(seg.url.includes('slovo.php?ch='), seg.url);
    assert.ok(seg.pinyin.length > 0, 'нет пиньиня');
    assert.ok(seg.blocks.some((b) => b.type === 'meaning'), 'нет значений');
  });

  it('статья слова (地质)', () => {
    const r = parseResponse('地质', load('word_dizhi.json'));
    assert.ok(r);
    assert.strictEqual(r!.kind, 'article');
    const seg = r!.segments[0];
    assert.strictEqual(seg.text, '地质');
    assert.strictEqual(seg.pinyin, 'dìzhì');
    const meanings = seg.blocks.filter((b) => b.type === 'meaning');
    const examples = seg.blocks.filter((b) => b.type === 'example');
    assert.ok(meanings.length >= 1, 'нет значений');
    assert.ok(examples.length >= 1, 'нет примеров');
    assert.ok(
      meanings.some((b) => b.type === 'meaning' && b.text.includes('геолог')),
      'значение "геология" не найдено'
    );
    assert.ok(
      examples.some((b) => b.type === 'example' && b.text.includes('геологический компас')),
      'пример "地质罗盘" не найден'
    );
  });

  it('пословный:藏层 (藏 + 层)', () => {
    const r = parseResponse('藏层', load('byword_cangceng.json'));
    assert.ok(r);
    assert.strictEqual(r!.kind, 'byword');
    assert.strictEqual(r!.segments.length, 2);
    const [cang, ceng] = r!.segments;
    assert.strictEqual(cang.text, '藏');
    assert.strictEqual(ceng.text, '层');
    assert.ok(cang.pinyin.includes('cáng'), cang.pinyin);
    assert.ok(ceng.pinyin.includes('céng'), ceng.pinyin);
    assert.ok(cang.blocks.some((b) => b.text.includes('прятаться')), 'перевод 藏 не найден');
    assert.ok(ceng.blocks.some((b) => b.text.includes('этаж')), 'перевод 层 не найден');
    // ссылка "полная статья" на весь запрос
    assert.ok(r!.url.includes('slovo.php?ch='), r!.url);
    assert.ok(decodeURIComponent(r!.url).includes('藏层'), 'url не на весь запрос: ' + r!.url);
    // ссылки сегментов ведут на их статьи
    assert.ok(decodeURIComponent(cang.url).includes('藏'), cang.url);
    assert.ok(decodeURIComponent(ceng.url).includes('层'), ceng.url);
  });

  it('пословный: 隐藏层 (隐藏 + 层)', () => {
    const r = parseResponse('隐藏层', load('term_yincangceng.json'));
    assert.ok(r);
    assert.strictEqual(r!.kind, 'byword');
    assert.deepStrictEqual(
      r!.segments.map((s) => s.text),
      ['隐藏', '层']
    );
    assert.ok(r!.segments[0].blocks.some((b) => b.text.includes('скрыть')));
  });

  it('пословный: 地质力学模型 разбивается сервером на 最长-совпадения', () => {
    const r = parseResponse('地质力学模型', load('long_dizhilixue.json'));
    assert.ok(r);
    assert.strictEqual(r!.kind, 'byword');
    // Сервер сам применяет приоритет наиболее длинного совпадения
    assert.deepStrictEqual(
      r!.segments.map((s) => s.text),
      ['地质力学', '力学模型']
    );
    assert.ok(r!.segments[0].pinyin.includes('dìzhì'), r!.segments[0].pinyin);
  });

  it('несуществующее: 层地质层 → пословный (层 + 地质层)', () => {
    const r = parseResponse('层地质层', load('notfound_zzz.json'));
    assert.ok(r);
    assert.strictEqual(r!.kind, 'byword');
    assert.deepStrictEqual(
      r!.segments.map((s) => s.text),
      ['层', '地质层']
    );
  });

  it('зеркало dabkrs.com: статья и пословный работают', () => {
    const w = parseResponse('地质', load('mirror_dabkrs_word.json'));
    assert.ok(w);
    assert.strictEqual(w!.kind, 'article');
    assert.ok(w!.url.startsWith('https://dabkrs.com/'), w!.url);

    const b = parseResponse('藏层', load('mirror_dabkrs_byword.json'));
    assert.ok(b);
    assert.strictEqual(b!.kind, 'byword');
    assert.strictEqual(b!.segments.length, 2);
    assert.ok(b!.segments[0].url.startsWith('https://dabkrs.com/'), b!.segments[0].url);
  });

  it('мусорный хвост "全词 >>" не попадает в блоки', () => {
    const r = parseResponse('藏层', load('byword_cangceng.json'));
    assert.ok(r);
    for (const seg of r!.segments) {
      for (const b of seg.blocks) {
        assert.ok(!b.text.includes('全词'), `мусор в блоке: ${b.text}`);
      }
    }
  });

  it('не-словарный ответ → undefined', () => {
    const r = parseResponse('x', '<html><body>просто страница</body></html>');
    assert.strictEqual(r, undefined);
  });
});
