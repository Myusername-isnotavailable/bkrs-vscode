/**
 * Точка входа интеграционного теста: скачивает/запускает VS Code
 * с расширением из текущего каталога.
 */

import * as path from 'path';
import { runTests } from '@vscode/test-electron';

async function main(): Promise<void> {
  try {
    const extensionDevelopmentPath = path.resolve(__dirname, '../../..');
    const extensionTestsPath = path.resolve(__dirname, './run');
    await runTests({ extensionDevelopmentPath, extensionTestsPath });
  } catch (err) {
    console.error('Ошибка запуска интеграционного теста:', err);
    process.exit(1);
  }
}

void main();
