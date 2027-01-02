declare module "sql.js/dist/sql-wasm-browser.wasm" {
  const wasm: WebAssembly.Module;
  export default wasm;
}
declare module "sql.js/dist/sql-wasm-browser.js" {
  export { default } from "sql.js";
}
