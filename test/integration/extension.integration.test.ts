/**
 * Интеграционный тест внутри VS Code (Extension Development Host).
 *
 * Проверяет ключевые риски концепции:
 *  - автопоказ подсказки по выделению не сбивает выделение;
 *  - не перехватывает фокус редактора;
 *  - не изменяет содержимое документа;
 *  - ручная команда показа работает;
 *  - снятие выделения не вызывает ошибок.
 *
 * Запуск: npm run test:int (скачивает VS Code через @vscode/test-electron).
 */

import * as assert from 'assert';
import * as vscode from 'vscode';

const TEXT = '辅助模型的隐藏层数、神经元数';
const WORD = '隐藏层';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function run(): Promise<void> {
  const ext = vscode.extensions.getExtension('bkrs-dictionary.bkrs-dictionary');
  assert.ok(ext, 'расширение bkrs-dictionary не найдено');
  await ext.activate();
  assert.ok(ext.isActive, 'расширение не активировалось');

  // --- 1. Открываем документ с китайским текстом ---
  const doc = await vscode.workspace.openTextDocument({ content: TEXT, language: 'plaintext' });
  const editor = await vscode.window.showTextDocument(doc);
  const originalContent = doc.getText();

  // --- 2. Выделяем китайское слово ---
  const start = TEXT.indexOf(WORD);
  assert.ok(start >= 0, 'тестовое слово не найдено в тексте');
  editor.selection = new vscode.Selection(0, start, 0, start + WORD.length);
  assert.strictEqual(editor.document.getText(editor.selection), WORD);

  // --- 3. Ждём debounce (350 мс) + сетевой запрос ---
  await sleep(4000);

  // --- 4. Выделение не сброшено, документ не изменён, фокус на месте ---
  assert.strictEqual(
    editor.document.getText(editor.selection),
    WORD,
    'выделение изменилось после автопоказа'
  );
  assert.strictEqual(doc.getText(), originalContent, 'содержимое документа изменено!');
  assert.strictEqual(
    vscode.window.activeTextEditor?.document.uri.toString(),
    doc.uri.toString(),
    'фокус ушёл из редактора'
  );

  // --- 5. Ручная команда показа не бросает исключений ---
  await vscode.commands.executeCommand('bkrs.showTranslation');
  await sleep(500);
  assert.strictEqual(doc.getText(), originalContent, 'команда изменила документ!');

  // --- 6. Команда toggle статус-бара работает ---
  await vscode.commands.executeCommand('bkrs.toggleAutoShow');
  await vscode.commands.executeCommand('bkrs.toggleAutoShow');

  // --- 7. Снятие выделения не вызывает ошибок ---
  editor.selection = new vscode.Selection(0, 0, 0, 0);
  await sleep(1000);
  assert.strictEqual(doc.getText(), originalContent);

  // --- 8. HoverProvider отдаёт содержимое по выделению (через showHover без исключений) ---
  editor.selection = new vscode.Selection(0, start, 0, start + WORD.length);
  await sleep(4000);
  await vscode.commands.executeCommand('editor.action.showHover');
  await sleep(300);
  assert.strictEqual(doc.getText(), originalContent, 'showHover изменил документ!');

  // --- 9. Настройки читаются и не роняют расширение ---
  const cfg = vscode.workspace.getConfiguration('bkrs');
  assert.strictEqual(cfg.get('mirror'), 'auto');
  assert.strictEqual(cfg.get('delayMs'), 350);
  assert.strictEqual(cfg.get('maxQueryLength'), 30);

  await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
}
