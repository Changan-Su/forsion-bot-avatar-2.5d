/// <reference types="vite/client" />

declare const __IS_DEV_SERVER__: boolean;

interface ImportMetaEnv {
  readonly VITE_PLAYGROUND_ORIGIN?: string;
  readonly VITE_PLAYGROUND_ORIGINS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
