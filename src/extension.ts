/**
 * 大БКРС Dictionary — точка входа расширения.
 *
 * Сценарий: выделил китайский текст → возле выделения появляется словарная
 * подсказка БКРС (пиньинь, значения, примеры, кликабельные ссылки на статьи).
 * Данные — только bkrs.info / dabkrs.com; LLM и сторонние переводчики не используются.
 */

import * as vscode from 'vscode';
import { ResultCache } from './cache';
import { BkrsClient, MirrorSetting } from './client';
import { HOVER_SELECTOR } from './constants';
import { BkrsHoverController } from './hover';
import { renderResult } from './render';
import { BkrsStatusBar } from './statusbar';

function currentMirror(): MirrorSetting {
  const v = vscode.workspace.getConfiguration('bkrs').get<string>('mirror', 'auto');
  return v === 'dabkrs.com' || v === 'bkrs.info' ? v : 'auto';
}

export function activate(context: vscode.ExtensionContext): void {
  const cache = new ResultCache(vscode.workspace.getConfiguration('bkrs').get<boolean>('cache', true));
  const client = new BkrsClient(currentMirror());
  const controller = new BkrsHoverController({ client, cache });

  const statusBar = new BkrsStatusBar();
  statusBar.refresh(controller.isTempDisabled());

  context.subscriptions.push(
    controller,
    statusBar,

    // HoverProvider: автопоказ по выделению + нативные Ctrl+K Ctrl+I и наведение.
    // HOVER_SELECTOR включает схему git (красная сторона diff-редактора) — см. src/constants.ts
    vscode.languages.registerHoverProvider(HOVER_SELECTOR, {
      provideHover: (doc, pos) => controller.provideHover(doc, pos),
    }),

    // Ручной показ перевода выделенного текста
    vscode.commands.registerCommand('bkrs.showTranslation', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const text = editor.document.getText(editor.selection).trim();
      if (!text) {
        void vscode.window.showInformationMessage('大БКРС: выделите китайский текст');
        return;
      }
      let result = cache.get(text);
      if (!result) {
        result = await client.lookup(text);
        if (result) cache.set(text, result);
      }
      if (!result) {
        void vscode.window.showInformationMessage(`大БКРС: перевод для "${text}" не найден`);
        return;
      }
      const cfg = vscode.workspace.getConfiguration('bkrs');
      const md = renderResult(result, {
        showPinyin: cfg.get<boolean>('showPinyin', true),
        showExamples: cfg.get<boolean>('showExamples', true),
      });
      const hover = new vscode.Hover(md, editor.selection);
      await vscode.commands.executeCommand('editor.action.showHover').then(undefined, () => {});
      void hover;
    }),

    // Временное вкл/выкл автопоказа из строки состояния
    vscode.commands.registerCommand('bkrs.toggleAutoShow', () => {
      controller.setTempEnabled(controller.isTempDisabled() ? true : false);
      statusBar.refresh(controller.isTempDisabled());
    }),

    // Смена зеркала/кэша на лету
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('bkrs.mirror')) client.setMirror(currentMirror());
      if (e.affectsConfiguration('bkrs.cache')) {
        cache.setEnabled(vscode.workspace.getConfiguration('bkrs').get<boolean>('cache', true));
      }
    })
  );
}

export function deactivate(): void {
  // всё сбрасывается через subscriptions
}
