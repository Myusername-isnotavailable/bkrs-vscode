/**
 * Форматирование DictResult → MarkdownString для hover-подсказки.
 *
 * - Ссылки — обычные https-ссылки на slovo.php текущего зеркала
 *   (открываются во внешнем браузере по клику, без command-ссылок и trusted).
 * - Текст экранируется от markdown-спецсимволов; сырой HTML не вставляется.
 * - Оформление следует цветовой теме VS Code (классы не используются —
 *   в hover доступен только markdown).
 */

import * as vscode from 'vscode';
import { DictResult, DictSegment } from './model';

export interface RenderOptions {
  showPinyin: boolean;
  showExamples: boolean;
  /** Ограничение длины подсказки (защита от гигантских статей) */
  maxSegments: number;
}

const DEFAULTS: RenderOptions = { showPinyin: true, showExamples: true, maxSegments: 12 };

/** Экранирование текста внутри markdown-документа. */
function esc(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/([`*_{}\[\]()#+\-.!|>])/g, '\\$1')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Валидация ссылки: только https и известные зеркала словаря. */
export function isSafeDictUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return ['bkrs.info', 'dabkrs.com'].includes(u.hostname);
  } catch {
    return false;
  }
}

function segmentToMd(seg: DictSegment, opts: RenderOptions): string[] {
  const lines: string[] = [];
  const title = seg.text || '';
  const head = isSafeDictUrl(seg.url)
    ? `[${esc(title)}](${seg.url})`
    : esc(title);
  const pinyin = opts.showPinyin && seg.pinyin ? ` \`${esc(seg.pinyin)}\`` : '';
  lines.push(`**${head}**${pinyin}`);

  let shown = 0;
  for (const block of seg.blocks) {
    if (block.type === 'example') {
      if (!opts.showExamples) continue;
      lines.push(`  - _${esc(block.text)}_`);
    } else {
      lines.push(`  ${esc(block.text)}`);
    }
    shown++;
    if (shown >= 40) break; // защита от экстремально длинных статей
  }
  return lines;
}

export function renderResult(result: DictResult, options?: Partial<RenderOptions>): vscode.MarkdownString {
  const opts: RenderOptions = { ...DEFAULTS, ...options };
  const md = new vscode.MarkdownString();
  md.supportThemeIcons = true;
  md.isTrusted = false; // только обычные https-ссылки, никаких command

  const parts: string[] = [];

  if (result.kind === 'byword') {
    const title = result.query;
    const head = isSafeDictUrl(result.url)
      ? `[${esc(title)}](${result.url})`
      : esc(title);
    parts.push(`**${head}** · пословный поиск`);
  }

  const segments = result.segments.slice(0, opts.maxSegments);
  for (const seg of segments) {
    parts.push(segmentToMd(seg, opts).join('\n'));
  }
  if (result.segments.length > segments.length) {
    parts.push(`_… ещё ${result.segments.length - segments.length} сегм._`);
  }

  md.appendMarkdown(parts.join('\n\n'));
  return md;
}
