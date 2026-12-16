/** Vite inlines a file's text with `?raw`. */
declare module '*.md?raw' {
  const text: string;
  export default text;
}
declare module '*.js?raw' {
  const text: string;
  export default text;
}
