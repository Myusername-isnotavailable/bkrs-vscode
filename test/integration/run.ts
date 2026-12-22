/**
 * Bootstrap интеграционного теста: вызывает сценарий внутри VS Code.
 * Вызывается @vscode/test-electron как extensionTestsPath (экспорт run()).
 */

import { run as runScenario } from './extension.integration.test';

export function run(): Promise<void> {
  return runScenario();
}
