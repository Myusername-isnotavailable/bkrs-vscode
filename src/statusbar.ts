/**
 * Строка состояния VS Code: временное включение/выключение автопоказа
 * подсказок (не изменяет пользовательскую настройку bkrs.autoShow).
 */

import * as vscode from 'vscode';

export class BkrsStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;

  constructor(onToggle: () => void) {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.item.command = 'bkrs.toggleAutoShow';
    this.item.tooltip = '大БКРС: автопоказ словарной подсказки (клик — вкл/выкл)';
    this.item.text = '';
    this.item.show();
    this.refresh(false);
    void onToggle;
  }

  /** disabled — показывает "выкл"; иначе "вкл". */
  refresh(disabled: boolean): void {
    this.item.text = disabled ? '$(circle-slash) 大БКРС' : '$(book) 大БКРС';
  }

  dispose(): void {
    this.item.dispose();
  }
}
