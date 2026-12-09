import { isValidElement, useEffect, useRef, useState } from 'react'

/**
 * Recursively extracts plain text from React children (including rehype-highlight spans).
 */
function extractCodeText(node) {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(extractCodeText).join('')
  }
  if (isValidElement(node) && node.props?.children !== undefined) {
    return extractCodeText(node.props.children)
  }
  return ''
}

/**
 * Reusable fenced code block with language header, horizontal scroll,
 * and clipboard copy feedback.
 */
export function CodeBlock({ children }) {
  const [copied, setCopied] = useState(false)
  const timeoutRef = useRef(null)

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  const codeElement = isValidElement(children) ? children : null
  const codeClassName = codeElement?.props?.className ?? ''
  const langMatch = /language-([\w-]+)/.exec(codeClassName)
  const language = langMatch ? langMatch[1] : 'code'

  const handleCopy = async () => {
    const codeTarget = codeElement ? codeElement.props.children : children
    const rawCode = extractCodeText(codeTarget).replace(/\n$/, '')
    if (!rawCode) return

    try {
      if (!navigator.clipboard?.writeText) {
        return
      }
      await navigator.clipboard.writeText(rawCode)
      setCopied(true)

      if (timeoutRef.current !== null) {
        clearTimeout(timeoutRef.current)
      }
      timeoutRef.current = setTimeout(() => {
        setCopied(false)
        timeoutRef.current = null
      }, 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="my-3 first:mt-0 last:mb-0 overflow-hidden rounded-xl border border-slate-800/80 bg-[#030816]">
      <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#050d20] px-3.5 py-2">
        <span className="text-[10px] font-medium uppercase tracking-widest text-[#8d9bb5]">
          {language}
        </span>

        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code to clipboard"
          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
            copied
              ? 'border-[#12d9f5]/50 bg-[#092136] text-[#12d9f5]'
              : 'border-slate-700/70 bg-[#071225] text-[#8d9bb5] hover:border-[#12d9f5]/45 hover:text-[#f2f6ff]'
          }`}
        >
          {copied ? (
            <>
              <svg
                className="h-3 w-3"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
              <span>Copied!</span>
            </>
          ) : (
            <>
              <svg
                className="h-3 w-3"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
              </svg>
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed text-slate-200 font-mono whitespace-pre">
        {children}
      </pre>
    </div>
  )
}

export default CodeBlock
