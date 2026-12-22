/**
 * HTTP-клиент БКРС.
 *
 * Эндпоинт (подтверждён исходниками Chrome-расширения 大БКРС v4 и проверен вживую):
 *   GET https://{зеркало}/addon.php?text={urlencoded}&version=3.0&browser=chrome
 *   → JSON { "data": "<HTML-фрагмент статьи или пословного поиска>" }
 *
 * Приватность: на сервер уходит ТОЛЬКО выделенный запрос (query string),
 * никакого текста документа, путей или контекста проекта.
 */

import { DictResult } from './model';
import { looksLikeDictResponse, parseResponse } from './parser';

export type MirrorSetting = 'auto' | 'dabkrs.com' | 'bkrs.info';

const MIRRORS: readonly string[] = ['dabkrs.com', 'bkrs.info'];
const TIMEOUT_MS = 8000;
const USER_AGENT_SUFFIX = 'browser=vscode';

export class BkrsClient {
  private mirror: MirrorSetting;
  /** Поколение запроса: устаревшие ответы отбрасываются */
  private generation = 0;
  private activeAbort: AbortController | undefined;

  constructor(mirror: MirrorSetting = 'auto') {
    this.mirror = mirror;
  }

  setMirror(mirror: MirrorSetting): void {
    if (mirror !== this.mirror) {
      this.mirror = mirror;
      this.cancel();
    }
  }

  /** Отмена текущего запроса (устарел/сменилось выделение). */
  cancel(): void {
    this.generation++;
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = undefined;
    }
  }

  /**
   * Ищет текст в словаре. Возвращает undefined при ошибке/отмене/пустом ответе.
   * При mirror=auto переключается на второе зеркало при недоступности.
   */
  async lookup(text: string): Promise<DictResult | undefined> {
    this.cancel();
    const gen = this.generation;

    const order = this.mirror === 'auto' ? MIRRORS : [this.mirror];
    let lastError: unknown;
    for (const mirror of order) {
      if (gen !== this.generation) return undefined; // отменено
      try {
        const html = await this.fetchOne(mirror, text, gen);
        if (gen !== this.generation) return undefined; // отменено
        if (html === undefined) continue; // зеркало недоступно/не ответило
        if (!looksLikeDictResponse(html)) return undefined;
        return parseResponse(text, html);
      } catch (e) {
        lastError = e;
        if ((e as Error)?.name === 'AbortError' && gen !== this.generation) {
          return undefined; // отменено пользователем
        }
        // сетевая ошибка зеркала — пробуем следующее
      }
    }
    if (lastError && (lastError as Error)?.name !== 'AbortError') {
      console.error('BKRS lookup failed:', lastError);
    }
    return undefined;
  }

  private async fetchOne(mirror: string, text: string, gen: number): Promise<string | undefined> {
    const url =
      `https://${mirror}/addon.php?text=${encodeURIComponent(text)}` +
      `&version=3.0&${USER_AGENT_SUFFIX}`;
    const abort = new AbortController();
    this.activeAbort = abort;
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const resp = await fetch(url, {
        signal: abort.signal,
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) return undefined;
      const body = (await resp.json()) as { data?: unknown };
      if (gen !== this.generation) return undefined;
      return typeof body.data === 'string' ? body.data : undefined;
    } finally {
      clearTimeout(timer);
      if (this.activeAbort === abort) this.activeAbort = undefined;
    }
  }
}
