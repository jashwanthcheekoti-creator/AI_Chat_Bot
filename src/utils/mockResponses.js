/**
 * Generates contextual, frontend-only mock responses for NEXUS AI
 * based on keywords in the user's message.
 */
export function generateMockResponse(userMessage) {
  const text = userMessage.toLowerCase()

  if (/\b(hi|hello|hey|greetings)\b/.test(text)) {
    return 'Hello! I am NEXUS AI. Ask me about architecture, React components, 3D shaders, or anything you are building today.'
  }

  if (/\b(orb|shader|three|webgl|3d|plasma|tendril|bloom)\b/.test(text)) {
    return 'The NEXUS AI orb runs on React Three Fiber with custom GLSL shaders. Its core, wrapping ribbons, and 3-tier plasma tendrils animate on the GPU using damped state values—shifting smoothly between idle, thinking, and responding.'
  }

  if (/\b(react|vite|tailwind|component|state|hook|css)\b/.test(text)) {
    return 'Keeping state localized at the parent shell (App.jsx) lets Sidebar, ChatArea, and MessageInput stay decoupled and reusable. When you are ready for a real backend, you only need to swap the mock stream in handleSendMessage.'
  }

  if (/\b(architecture|design|plan|structure|api|backend)\b/.test(text)) {
    return 'A clean approach is to separate UI presentation from data orchestration: keep ChatArea focused on rendering messages, MessageInput focused on input ergonomics, and isolate streaming/API logic in a dedicated handler or service.'
  }

  return `Here is a structured perspective on "${userMessage.trim()}":\n\n1. Break the problem into small, testable pieces.\n2. Keep state transitions predictable and clean up side effects.\n3. Verify edge cases before scaling up.`
}
