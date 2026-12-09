import React, { useMemo } from 'react';
import katex from 'katex';

const MATH_TOKEN_RE = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g;

export function containsMathSyntax(text?: string | null): boolean {
  if (!text || !text.includes('$')) return false;
  return /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/.test(text);
}

function renderLatexHtml(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      output: 'html',
      trust: false,
    });
  } catch {
    return expr;
  }
}

interface MathTextProps {
  text: string;
  /** 紧凑模式：用于按钮、选项胶囊、错词标签与单行摘要，避免显示块级大框 */
  compact?: boolean;
  className?: string;
}

/**
 * 高可读性数学公式与中文混排渲染组件（基于 KaTeX）：
 * - 不含 `$` 的普通考点文本直接零开销返回
 * - `$...$` 渲染为清晰行内公式（分数、积分、上下标、希腊字母、矩阵）
 * - `$$...$$` 渲染为带浅暖底色的独立居中公式卡（窄屏自动横向平滑滚动不破版）
 */
export const MathText: React.FC<MathTextProps> = ({ text, compact = false, className }) => {
  const nodes = useMemo(() => {
    if (!text) return null;
    if (!text.includes('$') && !text.includes('\n')) {
      return text;
    }

    const parts = text.split(MATH_TOKEN_RE);
    const out: React.ReactNode[] = [];

    parts.forEach((part, idx) => {
      if (!part) return;

      if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
        const expr = part.slice(2, -2);
        const html = renderLatexHtml(expr, !compact);
        if (compact) {
          out.push(
            <span
              key={`dm-${idx}`}
              className="math-inline"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } else {
          out.push(
            <span
              key={`dm-${idx}`}
              className="math-block"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        return;
      }

      if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
        const expr = part.slice(1, -1);
        const html = renderLatexHtml(expr, false);
        out.push(
          <span
            key={`im-${idx}`}
            className="math-inline"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
        return;
      }

      if (part.includes('\n') && !compact) {
        const lines = part.split('\n');
        lines.forEach((line, lIdx) => {
          if (lIdx > 0) out.push(<br key={`br-${idx}-${lIdx}`} />);
          if (line) out.push(<React.Fragment key={`tx-${idx}-${lIdx}`}>{line}</React.Fragment>);
        });
      } else {
        out.push(<React.Fragment key={`tx-${idx}`}>{part}</React.Fragment>);
      }
    });

    return out;
  }, [text, compact]);

  if (className) {
    return <span className={className}>{nodes}</span>;
  }
  return <>{nodes}</>;
};
