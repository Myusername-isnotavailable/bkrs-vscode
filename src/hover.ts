/**
 * Контроллер подсказки: отслеживание выделения, debounce, prefetch в кэш
 * и программный показ hover (editor.action.showHover).
 *
 * Поведение:
 *  - запрос выполняется только при НЕПУСТОМ выделении, содержащем китайские
 *    иероглифы (обычное перемещение курсора без выделения — без запросов);
 *  - устаревшие запросы отменяются при смене выделения (AbortController);
 *  - при снятии выделения подсказка закрывается (Esc — нативно VS Code);
 *  - файлы не изменяются, фокус редактора не перехватывается.
 */

import * as vscode from 'vscode';
import { ResultCache } from './cache';
import { BkrsClient } from './client';
import { renderResult } from './render';

const HAN_RE = /\p{Script=Han}/u;

export function isHanText(text: string): boolean {
  return HAN_RE.test(text);
}

/** Непрерывный фрагмент иероглифов вокруг позиции курсора. */
export function hanFragmentAt(document: vscode.TextDocument, position: vscode.Position): { text: string; range: vscode.Range } | undefined {
  const line = document.lineAt(position.line).text;
  let start = position.character;
  let end = position.character;
  const isHan = (i: number) => i < line.length && HAN_RE.test(line[i]);
  // позиция может быть "между" символами — проверяем и слева, и справа
  if (!isHan(start) && start > 0 && isHan(start - 1)) start--;
  if (!isHan(start)) return undefined;
  while (start > 0 && isHan(start - 1)) start--;
  while (end < line.length && isHan(end)) end++;
  if (end <= start) return undefined;
  return {
    text: line.slice(start, end),
    range: new vscode.Range(position.line, start, position.line, end),
  };
}

export interface ControllerDeps {
  client: BkrsClient;
  cache: ResultCache;
}

export class BkrsHoverController implements vscode.Disposable {
  private autoShowEnabled: boolean;
  private delayMs: number;
  private maxQueryLength: number;
  private debounceTimer: NodeJS.Timeout | undefined;
  private shownBySelection = false;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly deps: ControllerDeps) {
    const cfg = vscode.workspace.getConfiguration('bkrs');
    this.autoShowEnabled = cfg.get<boolean>('autoShow', true);
    this.delayMs = cfg.get<number>('delayMs', 350);
    this.maxQueryLength = cfg.get<number>('maxQueryLength', 30);

    this.disposables.push(
      vscode.window.onDidChangeTextEditorSelection((e) => this.onSelection(e)),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('bkrs')) this.reloadConfig();
      })
    );
  }

  private reloadConfig(): void {
    const cfg = vscode.workspace.getConfiguration('bkrs');
    this.autoShowEnabled = cfg.get<boolean>('autoShow', true) && this.temporarilyEnabled();
    this.delayMs = cfg.get<number>('delayMs', 350);
    this.maxQueryLength = cfg.get<number>('maxQueryLength', 30);
  }

  /** Временное состояние статус-бара (переживает изменение настроек, не пишет в settings). */
  private tempOverride: boolean | undefined;

  private temporarilyEnabled(): boolean {
    return this.tempOverride ?? true;
  }

  setTempEnabled(v: boolean | undefined): void {
    this.tempOverride = v;
    if (!this.isEffectivelyEnabled()) {
      this.cancelPending();
      this.hideIfShownBySelection();
    }
  }

  isTempDisabled(): boolean {
    return this.tempOverride === false;
  }

  isEffectivelyEnabled(): boolean {
    const cfg = vscode.workspace.getConfiguration('bkrs').get<boolean>('autoShow', true);
    return cfg && this.temporarilyEnabled();
  }

  private cancelPending(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
    this.deps.client.cancel();
  }

  private hideIfShownBySelection(): void {
    if (this.shownBySelection) {
      this.shownBySelection = false;
      void vscode.commands.executeCommand('editor.action.hideHover').then(undefined, () => {});
    }
  }

  private onSelection(e: vscode.TextEditorSelectionChangeEvent): void {
    const selection = e.selections[0];
    if (!selection || selection.isEmpty) {
      // снятие выделения — закрываем подсказку, показанную по выделению
      this.cancelPending();
      this.hideIfShownBySelection();
      return;
    }
    if (!this.isEffectivelyEnabled()) return;

    const text = e.textEditor.document.getText(selection).trim();
    if (!text || text.length > this.maxQueryLength || !isHanText(text)) {
      this.cancelPending();
      return;
    }

    // debounce: отменяем предыдущий таймер/запрос, ставим новый
    this.cancelPending();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      void this.prefetchAndShow(text, e.textEditor);
    }, this.delayMs);
  }

  private async prefetchAndShow(text: string, editor: vscode.TextEditor): Promise<void> {
    if (!this.isEffectivelyEnabled()) return;
    let result = this.deps.cache.get(text);
    if (!result) {
      result = await this.deps.client.lookup(text);
      if (result) this.deps.cache.set(text, result);
    }
    if (!result) return; // нет ответа/отменено — hover просто не покажется
    // showHover отрисует содержимое через HoverProvider (мгновенно из кэша)
    try {
      await vscode.commands.executeCommand('editor.action.showHover');
      if (editor === vscode.window.activeTextEditor) this.shownBySelection = true;
    } catch {
      // команда недоступна (нет активного редактора) — не критично
    }
  }

  /** HoverProvider: работает и для автопоказа, и для нативного Ctrl+K Ctrl+I / наведения. */
  async provideHover(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | undefined> {
    // 1. Если курсор внутри непустого выделения с китайским текстом — используем выделение
    let query: string | undefined;
    let range: vscode.Range | undefined;
    const active = vscode.window.activeTextEditor;
    if (active && active.document === document && !active.selection.isEmpty) {
      const sel = active.selection;
      if (
        (position.isEqual(sel.start) || position.isEqual(sel.end) || sel.contains(position)) &&
        sel.start.line === sel.end.line
      ) {
        const text = document.getText(sel).trim();
        if (text && text.length <= this.maxQueryLength && isHanText(text)) {
          query = text;
          range = sel;
        }
      }
    }
    // 2. Иначе — непрерывный фрагмент иероглифов под позицией
    if (!query) {
      const frag = hanFragmentAt(document, position);
      if (frag && frag.text.length <= this.maxQueryLength) {
        query = frag.text;
        range = frag.range;
      }
    }
    if (!query || !range) return undefined;

    let result = this.deps.cache.get(query);
    if (!result) {
      result = await this.deps.client.lookup(query);
      if (result) this.deps.cache.set(query, result);
    }
    if (!result) return undefined;

    const cfg = vscode.workspace.getConfiguration('bkrs');
    const md = renderResult(result, {
      showPinyin: cfg.get<boolean>('showPinyin', true),
      showExamples: cfg.get<boolean>('showExamples', true),
    });
    return new vscode.Hover(md, range);
  }

  dispose(): void {
    this.cancelPending();
    for (const d of this.disposables) d.dispose();
  }
}
