declare const __APP_VERSION__: string;

const full = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';
const [major, minor, patch] = full.split('.');

/** 顯示用版本號：patch 為 0 時只顯示 v主.次（v1.0），否則 v1.0.1。 */
export const appVersion = 'v' + major + '.' + minor + (patch && patch !== '0' ? '.' + patch : '');
