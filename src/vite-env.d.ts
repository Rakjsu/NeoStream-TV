/// <reference types="vite/client" />

// Injetados pelo define do Vite (ver vite.config.ts)
declare const __APP_VERSION__: string;
declare const __BUILD_TARGET__: string;
// Só o build do Tizen define (SHA do git + data); nos demais fica indefinido.
declare const __BUILD_ID__: string | undefined;
