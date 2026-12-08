/// <reference types="vite/client" />
import type { DesktopBridge } from '../shared/bridge.ts';

declare module '*.webp' {
  const src: string;
  export default src;
}

declare global {
  interface Window {
    interview?: DesktopBridge;
  }
}

export {};
