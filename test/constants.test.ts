import * as assert from 'assert';
import { HOVER_SELECTOR } from '../src/constants';

describe('hover selector', () => {
  const schemes = HOVER_SELECTOR.map((f) => f.scheme);

  it('покрывает обычные файлы и untitled', () => {
    assert.ok(schemes.includes('file'), 'нет схемы file');
    assert.ok(schemes.includes('untitled'), 'нет схемы untitled');
  });

  it('покрывает схему git — красная (удалённая) сторона diff-редактора', () => {
    assert.ok(
      schemes.includes('git'),
      'схема git обязательна: оригинальная сторона diff — виртуальный документ git:'
    );
  });

  it('дубликатов схем нет', () => {
    assert.strictEqual(new Set(schemes).size, schemes.length);
  });
});
