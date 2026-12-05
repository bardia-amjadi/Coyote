/// <reference types="vite/client" />
declare module '*.js';
declare module 'monaco-editor/esm/vs/editor/editor.worker?worker' { const W: new () => Worker; export default W; }
declare module 'monaco-editor/esm/vs/language/json/json.worker?worker' { const W: new () => Worker; export default W; }
