import type { DamanBridge } from '../../shared/types/ipc.js';

declare global {
  interface Window {
    daman: DamanBridge;
  }
}

export {};
