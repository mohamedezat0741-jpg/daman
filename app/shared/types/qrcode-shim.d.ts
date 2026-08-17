declare module 'qrcode' {
  export interface QRCodeRenderOptions {
    margin?: number;
    width?: number;
    type?: 'png' | 'svg' | 'utf8';
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
    color?: { dark?: string; light?: string };
  }
  export function toDataURL(text: string, options?: QRCodeRenderOptions): Promise<string>;
  export function toFile(path: string, text: string, options?: QRCodeRenderOptions): Promise<void>;
}
