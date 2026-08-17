import { app, dialog } from 'electron/main';

void import('./main.js').catch((error) => {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
  console.error('[electron] failed to bootstrap main process', message);
  try {
    dialog.showErrorBox('DAMAN POS startup failed', message);
  } catch {
    // Console logging above is the fallback when the dialog cannot be shown.
  }
  app.exit(1);
});
