/** Vite inlines a file's text with `?raw`; the persona ships inside main's bundle this way. */
declare module '*.md?raw' {
  const text: string;
  export default text;
}
