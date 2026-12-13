import CopyButton from './CopyButton';

/** The code box's look, shared with the MCP page's call answers. */
export const CODE = 'overflow-x-auto rounded-lg border border-[var(--border-primary)] bg-[var(--bg-panel)] p-3 text-xs leading-5 text-[var(--text-primary)]';

/** A command or config block to paste elsewhere, with the shared copy button (CIV-2117). Long commands wrap onto more
 * lines (Ryan, 2026-11-22: "should the text wrap"), so the copy button stays in view instead of sitting past a scroll.
 * The MCP page and the MCP setup page both use it (CIV-4287). */
export default function CodeBlock({ text }: { text: string }) {
  return (
    <div className="relative mt-3">
      <pre className={`${CODE} whitespace-pre-wrap break-all pr-20`}><code>{text}</code></pre>
      <CopyButton text={text} className="absolute right-2 top-2" />
    </div>
  );
}
