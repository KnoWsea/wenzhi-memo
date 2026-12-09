declare module 'katex' {
  export interface KatexOptions {
    displayMode?: boolean;
    output?: 'html' | 'mathml' | 'htmlAndMathml';
    throwOnError?: boolean;
    strict?: boolean | 'ignore' | 'warn' | 'error';
    trust?: boolean;
  }

  export function renderToString(tex: string, options?: KatexOptions): string;

  const katex: {
    renderToString: typeof renderToString;
  };
  export default katex;
}
