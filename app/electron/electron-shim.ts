import * as electronCommon from 'electron/common';
import * as electronMain from 'electron/main';

export const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session
} = electronMain;
export const { shell } = electronCommon;

export default { ...electronCommon, ...electronMain };
