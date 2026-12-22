/**
 * Кэш результатов поиска в памяти (LRU).
 * Ключ — поисковый запрос. Повторных сетевых запросов нет.
 */

import { DictResult } from './model';

export class ResultCache {
  private map = new Map<string, DictResult>();
  private enabled: boolean;
  private maxSize: number;

  constructor(enabled = true, maxSize = 300) {
    this.enabled = enabled;
    this.maxSize = maxSize;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.map.clear();
  }

  get(text: string): DictResult | undefined {
    if (!this.enabled) return undefined;
    const v = this.map.get(text);
    if (v !== undefined) {
      // LRU: переносим в конец
      this.map.delete(text);
      this.map.set(text, v);
    }
    return v;
  }

  set(text: string, value: DictResult): void {
    if (!this.enabled) return;
    if (this.map.has(text)) this.map.delete(text);
    this.map.set(text, value);
    while (this.map.size > this.maxSize) {
      const first = this.map.keys().next().value as string;
      this.map.delete(first);
    }
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}
