import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { CodeBlock } from './CodeBlock'

const MARKDOWN_COMPONENTS = {
  h1: ({ children }) => (
    <h1 className="text-lg font-semibold text-[#f2f6ff] mt-4 mb-2 first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-base font-semibold text-[#f2f6ff] mt-3.5 mb-1.5 first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-sm font-semibold text-[#f2f6ff] mt-3 mb-1.5 first:mt-0">
      {children}
    </h3>
  ),
  p: ({ children }) => (
    <p className="my-2.5 first:mt-0 last:mb-0 leading-relaxed text-[#f2f6ff]">
      {children}
    </p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-white">{children}</strong>
  ),
  em: ({ children }) => <em className="italic text-slate-200">{children}</em>,
  ul: ({ children }) => (
    <ul className="list-disc list-outside pl-6 my-3 first:mt-0 last:mb-0 space-y-1.5 text-[#f2f6ff] marker:text-[#8d9bb5]">
      {children}
    </ul>
  ),
  ol: ({ start, children }) => (
    <ol
      start={start}
      className="list-decimal list-outside pl-6 my-3 first:mt-0 last:mb-0 space-y-1.5 text-[#f2f6ff] marker:text-[#8d9bb5]"
    >
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li className="pl-1 leading-relaxed [&>ul]:mt-1.5 [&>ol]:mt-1.5 [&>p]:my-1">
      {children}
    </li>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-[#12d9f5] underline underline-offset-2 hover:text-cyan-300 transition-colors"
    >
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-[#12d9f5]/50 pl-3 my-3 first:mt-0 last:mb-0 text-[#8d9bb5] italic">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="max-w-full my-3 first:mt-0 last:mb-0 overflow-x-auto rounded-lg border border-slate-800/80">
      <table className="min-w-full border-collapse text-left text-xs">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-[#050d20] text-[#d8f7ff] border-b border-slate-800/80">
      {children}
    </thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-slate-800/60">{children}</tbody>
  ),
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children }) => (
    <th className="px-3 py-2 font-medium">{children}</th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-2 text-slate-300">{children}</td>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ className, children }) => (
    <code
      className={`font-mono text-[12.5px] rounded bg-[#030816] px-1.5 py-0.5 border border-slate-800/80 text-[#7ff6ff] [pre_&]:bg-transparent [pre_&]:p-0 [pre_&]:border-0 [pre_&]:text-slate-200 [pre_&]:text-xs ${className ?? ''}`}
    >
      {children}
    </code>
  ),
}

export function MarkdownMessage({ content }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeHighlight]}
      components={MARKDOWN_COMPONENTS}
    >
      {content}
    </ReactMarkdown>
  )
}

export default MarkdownMessage
