/**
 * Realistic, frontend-only mock response engine for NEXUS AI.
 * Uses a weighted keyword/phrase scoring system to route combined or specific
 * prompts to educational Markdown responses with properly closed code fences.
 */

function countMatches(text, patterns) {
  let score = 0
  for (const { pattern, weight } of patterns) {
    if (pattern.test(text)) {
      score += weight
    }
  }
  return score
}

function buildJavaResponse(text) {
  if (/\b(inheritance|extends|super|polymorphism|override)\b/.test(text)) {
    return `## Java Inheritance & Polymorphism

In Java, **inheritance** lets a subclass reuse and specialize behavior from a parent class using \`extends\`, while **polymorphism** allows calling overridden methods through a parent reference.

\`\`\`java
class Assistant {
    public String respond(String prompt) {
        return "Processing: " + prompt;
    }
}

class NexusAssistant extends Assistant {
    @Override
    public String respond(String prompt) {
        return "NEXUS AI -> " + prompt.trim();
    }
}

public class Main {
    public static void main(String[] args) {
        Assistant ai = new NexusAssistant();
        System.out.println(ai.respond("Hello"));
    }
}
\`\`\`

- Use \`@Override\` so the compiler verifies method signatures.
- Favor **composition over inheritance** when sharing behavior across unrelated classes.`
  }

  if (/\b(collection|collections|list|arraylist|hashmap|map|set|stream)\b/.test(text)) {
    return `## Java Collections Framework

Java's **Collections Framework** provides optimized data structures under \`java.util\`:

| Interface | Common Implementation | Key Trait |
| --- | --- | --- |
| \`List\` | \`ArrayList\` | Ordered, index-based access ($O(1)$ get) |
| \`Set\` | \`HashSet\` | Unique elements, fast lookup |
| \`Map\` | \`HashMap\` | Key-value pairs ($O(1)$ average get/put) |

\`\`\`java
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class CollectionDemo {
    public static void main(String[] args) {
        List<String> topics = List.of("Java", "React", "Shaders");
        Map<String, Integer> scores = new HashMap<>();

        for (String topic : topics) {
            scores.put(topic, topic.length());
        }

        System.out.println(scores);
    }
}
\`\`\``
  }

  if (/\b(exception|exceptions|try|catch|finally|throw|throws)\b/.test(text)) {
    return `## Java Exception Handling

Java separates **checked exceptions** (must be declared or caught) from **unchecked exceptions** (\`RuntimeException\`). Use \`try-with-resources\` for auto-closing streams and connections.

\`\`\`java
import java.io.BufferedReader;
import java.io.FileReader;
import java.io.IOException;

public class SafeReader {
    public static String readFirstLine(String path) {
        try (BufferedReader reader = new BufferedReader(new FileReader(path))) {
            return reader.readLine();
        } catch (IOException e) {
            throw new IllegalStateException("Failed to read file: " + path, e);
        }
    }
}
\`\`\`

1. Catch the **most specific** exception type first.
2. Never swallow exceptions silently without logging or rethrowing.`
  }

  return `## Object-Oriented Java Overview

Java organizes code around **classes**, **encapsulation**, and **strong static typing**.

\`\`\`java
public class TaskRunner {
    private final String name;

    public TaskRunner(String name) {
        this.name = name;
    }

    public void run() {
        System.out.println("Running task: " + name);
    }

    public static void main(String[] args) {
        new TaskRunner("NEXUS Pipeline").run();
    }
}
\`\`\`

- Keep fields \`private\` and expose behavior through clear methods.
- Prefer \`final\` for references that should not be reassigned.`
}

function buildPythonResponse(text) {
  if (/\b(decorator|decorators|wrapper|functools)\b/.test(text)) {
    return `## Python Decorators

A **decorator** wraps a function to add cross-cutting behavior (logging, timing, caching) without modifying the function's body. Always use \`@wraps(fn)\` so metadata like \`__name__\` is preserved.

\`\`\`python
from functools import wraps
import time


def log_timing(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        start = time.perf_counter()
        result = fn(*args, **kwargs)
        elapsed_ms = (time.perf_counter() - start) * 1000
        print(f"{fn.__name__} took {elapsed_ms:.2f}ms")
        return result
    return wrapper


@log_timing
def compute_squares(n: int) -> list[int]:
    return [i * i for i in range(n)]
\`\`\``
  }

  if (/\b(comprehension|comprehensions|list comprehension|dict comprehension)\b/.test(text)) {
    return `## Python Comprehensions

**Comprehensions** offer a concise, readable way to transform and filter iterables in a single expression.

\`\`\`python
numbers = [1, 2, 3, 4, 5, 6]

# List comprehension with filter
even_squares = [n * n for n in numbers if n % 2 == 0]

# Dictionary comprehension
square_lookup = {n: n * n for n in numbers}

print(even_squares)   # [4, 16, 36]
print(square_lookup)  # {1: 1, 2: 4, ...}
\`\`\`

- If a comprehension needs nested conditions or becomes hard to read on one line, switch to a standard \`for\` loop.`
  }

  return `## Python Functions & Clean Idioms

Python functions support **type hints**, **default arguments**, and **tuple/dict unpacking** for expressive, readable APIs.

\`\`\`python
def summarize_scores(scores: list[int], threshold: int = 70) -> dict[str, float]:
    passed = [s for s in scores if s >= threshold]
    average = sum(scores) / len(scores) if scores else 0.0
    return {
        "count": len(scores),
        "passed": len(passed),
        "average": round(average, 2),
    }


print(summarize_scores([88, 64, 92, 75]))
\`\`\`

- Avoid mutable default arguments like \`def fn(items=[])\`; use \`None\` and initialize inside the function.`
}

function detectDsaLanguage(text) {
  if (/\b(javascript|js)\b/.test(text)) return 'javascript'
  if (/\bpython\b/.test(text)) return 'python'
  if (/\bjava\b/.test(text)) return 'java'
  return 'java'
}

const BINARY_SEARCH_SNIPPETS = {
  java: `\`\`\`java
public class BinarySearch {
    public static int search(int[] nums, int target) {
        int left = 0;
        int right = nums.length - 1;

        while (left <= right) {
            int mid = left + (right - left) / 2;
            if (nums[mid] == target) return mid;
            if (nums[mid] < target) left = mid + 1;
            else right = mid - 1;
        }

        return -1;
    }
}
\`\`\``,
  python: `\`\`\`python
def binary_search(nums: list[int], target: int) -> int:
    left, right = 0, len(nums) - 1

    while left <= right:
        mid = left + (right - left) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            left = mid + 1
        else:
            right = mid - 1

    return -1
\`\`\``,
  javascript: `\`\`\`javascript
export function binarySearch(nums, target) {
  let left = 0
  let right = nums.length - 1

  while (left <= right) {
    const mid = left + Math.floor((right - left) / 2)
    if (nums[mid] === target) return mid
    if (nums[mid] < target) left = mid + 1
    else right = mid - 1
  }

  return -1
}
\`\`\``,
}

function buildDsaResponse(text) {
  if (/\bbinary search\b/.test(text)) {
    const lang = detectDsaLanguage(text)
    const snippet = BINARY_SEARCH_SNIPPETS[lang]

    return `## Binary Search (${lang === 'javascript' ? 'JavaScript' : lang === 'python' ? 'Python' : 'Java'})

**Binary Search** requires a **sorted** array because it relies on ordering to discard half of the remaining elements on every comparison. Because the search interval shrinks as $n \\to n/2 \\to n/4 \\to \\dots \\to 1$, it completes in at most $\\lfloor \\log_2 n \\rfloor + 1$ steps, giving **$O(\\log n)$** worst-case time complexity.

| Metric | Complexity |
| --- | --- |
| Time (Best) | $O(1)$ |
| Time (Average / Worst) | $O(\\log n)$ |
| Space (Iterative) | $O(1)$ |

${snippet}

- Computing \`mid\` as \`left + (right - left) / 2\` avoids integer overflow in fixed-width integer languages like Java.`
  }

  if (/\b(stack|stacks|queue|queues|lifo|fifo)\b/.test(text)) {
    return `## Stacks & Queues

- **Stack (LIFO)**: Last-In, First-Out — used for undo history, call stacks, and parentheses matching.
- **Queue (FIFO)**: First-In, First-Out — used for BFS traversal, job scheduling, and message buffering.

| Operation | Stack | Queue (Circular / Deque) |
| --- | --- | --- |
| Push / Enqueue | $O(1)$ | $O(1)$ |
| Pop / Dequeue | $O(1)$ | $O(1)$ |
| Peek | $O(1)$ | $O(1)$ |

\`\`\`javascript
// Valid parentheses using a stack
export function isBalanced(str) {
  const stack = []
  const pairs = { ')': '(', ']': '[', '}': '{' }

  for (const ch of str) {
    if (ch === '(' || ch === '[' || ch === '{') {
      stack.push(ch)
    } else if (pairs[ch]) {
      if (stack.pop() !== pairs[ch]) return false
    }
  }
  return stack.length === 0
}
\`\`\``
  }

  if (/\b(tree|trees|binary tree|bst|graph|graphs|bfs|dfs)\b/.test(text)) {
    return `## Trees & Graph Traversal (BFS vs. DFS)

- **BFS (Breadth-First Search)** explores level by level using a **Queue** — ideal for shortest paths in unweighted graphs.
- **DFS (Depth-First Search)** explores deep along each branch using **Recursion / Stack** — ideal for cycle detection and topological sorting.

| Traversal | Data Structure | Time | Space |
| --- | --- | --- | --- |
| BFS | Queue | $O(V + E)$ | $O(V)$ |
| DFS | Stack / Recursion | $O(V + E)$ | $O(V)$ |

\`\`\`javascript
export function bfs(graph, start) {
  const visited = new Set([start])
  const queue = [start]
  const order = []

  while (queue.length > 0) {
    const node = queue.shift()
    order.push(node)

    for (const neighbor of graph[node] ?? []) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor)
        queue.push(neighbor)
      }
    }
  }
  return order
}
\`\`\``
  }

  return `## Big-O Complexity & Problem-Solving Guide

**Big-O notation** describes how runtime or memory grows relative to input size $n$.

| Complexity | Name | Example |
| --- | --- | --- |
| $O(1)$ | Constant | Hash map lookup, array index |
| $O(\\log n)$ | Logarithmic | Binary search |
| $O(n)$ | Linear | Single array scan |
| $O(n \\log n)$ | Linearithmic | Merge sort, quicksort (avg) |
| $O(n^2)$ | Quadratic | Nested loops over pairs |

\`\`\`javascript
// Two-Sum in O(n) time using a Hash Map
export function twoSum(nums, target) {
  const seen = new Map()
  for (let i = 0; i < nums.length; i++) {
    const needed = target - nums[i]
    if (seen.has(needed)) return [seen.get(needed), i]
    seen.set(nums[i], i)
  }
  return []
}
\`\`\``
}

function buildReactJsResponse(text) {
  if (/\buseeffect\b/.test(text)) {
    return `## React \`useEffect\` Hook

\`useEffect\` synchronizes a component with an external system (timers, subscriptions, event listeners, or DOM APIs) and runs **after** render. Always return a **cleanup function** for timers or listeners.

\`\`\`jsx
import { useEffect, useState } from 'react'

export function WindowWidthTracker() {
  const [width, setWidth] = useState(() => window.innerWidth)

  useEffect(() => {
    const handleResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
    }
  }, [])

  return <span>Viewport width: {width}px</span>
}
\`\`\`

- List every reactive value read inside the effect in the dependency array.
- Avoid using \`useEffect\` for derived values that can be computed directly during render.`
  }

  if (/\busestate\b/.test(text)) {
    return `## React \`useState\` Hook

\`useState\` stores local component state across re-renders. Use a **functional updater** (\`prev => ...\`) whenever the next state depends on the previous state.

\`\`\`jsx
import { useState } from 'react'

export function Counter() {
  const [count, setCount] = useState(0)

  const increment = () => setCount((prev) => prev + 1)
  const reset = () => setCount(0)

  return (
    <div className="flex items-center gap-2">
      <button onClick={increment}>Count: {count}</button>
      <button onClick={reset}>Reset</button>
    </div>
  )
}
\`\`\`

- Always treat objects and arrays in state as **immutable** (create a new copy instead of mutating in place).`
  }

  if (/\b(component|components|prop|props)\b/.test(text)) {
    return `## React Components & Props

Components are reusable UI functions that accept **props** (read-only inputs) and return JSX. Keeping components small and focused makes state flow predictable.

\`\`\`jsx
function StatusBadge({ label, active = false }) {
  return (
    <span
      className={
        active
          ? 'px-2.5 py-0.5 rounded-full text-xs bg-cyan-500/20 text-cyan-300'
          : 'px-2.5 py-0.5 rounded-full text-xs bg-slate-800 text-slate-400'
      }
    >
      {label}
    </span>
  )
}
\`\`\``
  }

  return `## Modern JavaScript & React Patterns

Modern JavaScript combines **\`async/await\`**, **immutable array helpers**, and **clean module boundaries** to keep React UIs responsive and predictable.

\`\`\`javascript
export async function fetchJson(url, signal) {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(\`Request failed with status \${response.status}\`)
  }
  return response.json()
}
\`\`\`

- Pass an \`AbortController\` \`signal\` to cancel in-flight requests on unmount.`
}

function buildMlAiResponse(text) {
  if (/\b(rag|retrieval|embedding|embeddings|vector)\b/.test(text)) {
    return `## Retrieval-Augmented Generation (RAG)

**RAG** grounds an LLM's response in external, up-to-date documents instead of relying solely on static training weights:

1. **Chunk & Embed**: Split source documents into chunks and convert them into dense vectors.
2. **Retrieve**: Embed the user query and run similarity search (e.g., cosine similarity) to fetch the top-$k$ relevant chunks.
3. **Augment & Generate**: Inject the retrieved context into the prompt so the model synthesizes a grounded answer.

\`\`\`python
def build_rag_prompt(query: str, retrieved_chunks: list[str]) -> str:
    context = "\\n\\n".join(retrieved_chunks)
    return (
        f"Answer using only the context below.\\n\\n"
        f"Context:\\n{context}\\n\\n"
        f"Question: {query}"
    )
\`\`\``
  }

  if (/\b(transformer|transformers|attention|self-attention|llm)\b/.test(text)) {
    return `## Transformers & Self-Attention

**Transformers** process sequences in parallel using **Self-Attention**, which lets every token weigh the relevance of every other token in the context window:

$$\\text{Attention}(Q, K, V) = \\text{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V$$

| Component | Role |
| --- | --- |
| **Q (Query), K (Key), V (Value)** | Learned linear projections of input embeddings |
| **Multi-Head Attention** | Captures syntactic and semantic relationships simultaneously |
| **Feed-Forward + LayerNorm** | Refines token representations and stabilizes training |`
  }

  if (/\b(overfitting|overfit|regularization|dropout|generalization)\b/.test(text)) {
    return `## Overfitting vs. Generalization

**Overfitting** occurs when a model memorizes noise in the training set—achieving low training loss but high validation loss.

| Technique | How It Helps |
| --- | --- |
| **More / Better Data** | Exposes the model to true underlying patterns |
| **Weight Decay ($L_2$)** | Penalizes overly large weights |
| **Dropout** | Randomly zeroes activations during training to prevent co-adaptation |
| **Early Stopping** | Halts training when validation loss stops improving |`
  }

  if (/\b(gradient descent|optimizer|learning rate|sgd|adam)\b/.test(text)) {
    return `## Gradient Descent

**Gradient Descent** iteratively updates model parameters $\\theta$ in the opposite direction of the loss gradient $\\nabla L(\\theta)$:

$$\\theta_{t+1} = \\theta_t - \\eta \\nabla L(\\theta_t)$$

\`\`\`python
def gradient_descent_step(weight: float, grad: float, lr: float = 0.01) -> float:
    return weight - lr * grad
\`\`\`

- Too small a learning rate $\\eta$ converges slowly; too large a rate can overshoot or diverge.`
  }

  return `## Neural Networks & Machine Learning Core

A **neural network** stacks linear transformations ($Wx + b$) and non-linear activations (like **ReLU** or **GELU**) to learn hierarchical representations from data.

\`\`\`python
import math


def relu(x: float) -> float:
    return max(0.0, x)


def sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))
\`\`\`

1. **Forward pass**: Compute predictions from inputs.
2. **Loss**: Measure error against ground truth.
3. **Backpropagation**: Compute gradients and update weights.`
}

function buildGeneralProgrammingResponse(text) {
  if (/\b(debug|debugging|bug|error|fix|crash)\b/.test(text)) {
    return `## Systematic Debugging Approach

1. **Reproduce reliably**: Isolate the smallest input or user action that triggers the issue.
2. **Verify assumptions**: Inspect actual runtime values (state, props, network payloads) rather than guessing.
3. **Narrow the blast radius**: Binary-search the data flow from source to UI to pinpoint where reality diverges from expectation.
4. **Fix the root cause**: Address the underlying invariant rather than masking symptoms.`
  }

  if (/\b(architecture|design|plan|structure|api|backend|clean code|solid)\b/.test(text)) {
    return `## Clean Software Architecture Principles

- **Separation of concerns**: Keep UI rendering, state orchestration, and data-fetching services distinct.
- **Explicit contracts**: Define clear input/output shapes so components can evolve independently.
- **Resource cleanup**: Always clean up timers, event listeners, and GPU buffers on unmount.`
  }

  return `I can help with **Java**, **Python**, **DSA**, **React / JavaScript**, **Machine Learning & AI**, or **3D WebGL shaders**.

Tell me what you're working on—for example:
- *"Explain React useEffect with a code example"*
- *"How does binary search work?"*
- *"Show Java collections with an example"*
- *"Explain RAG or Transformers"*`
}

const TOPIC_RULES = [
  {
    id: 'greeting',
    patterns: [
      { pattern: /\b(hi|hello|hey|greetings)\b/, weight: 4 },
    ],
    respond: () =>
      'Hello! I am **NEXUS AI**. Ask me about **Java**, **Python**, **DSA**, **React & JavaScript**, **Machine Learning / AI**, or the **3D Plasma Orb**.',
  },
  {
    id: 'orb',
    patterns: [
      { pattern: /\b(orb|shader|three|webgl|3d|plasma|tendril|bloom)\b/, weight: 4 },
    ],
    respond: () =>
      'The **NEXUS AI Orb** runs on React Three Fiber with custom GLSL shaders. Its 2-layer translucent core, wrapping ribbons, and 3-tier plasma tendrils animate on the GPU using damped state values—shifting smoothly between `idle`, `thinking`, and `responding`.',
  },
  {
    id: 'react-js',
    patterns: [
      { pattern: /\b(useeffect|usestate|jsx|react)\b/, weight: 5 },
      { pattern: /\b(javascript|typescript|vite|tailwind|props?)\b/, weight: 3 },
      { pattern: /\b(component|components|hook|hooks|state|async|await|promise)\b/, weight: 2 },
    ],
    respond: buildReactJsResponse,
  },
  {
    id: 'java',
    patterns: [
      { pattern: /\b(java|jvm|spring)\b/, weight: 5 },
      { pattern: /\b(arraylist|hashmap|inheritance|polymorphism|override|exception|exceptions)\b/, weight: 3 },
      { pattern: /\b(oop|class|interface|collections?)\b/, weight: 1 },
    ],
    respond: buildJavaResponse,
  },
  {
    id: 'python',
    patterns: [
      { pattern: /\b(python|pythonic|pytest|pip|pandas|numpy)\b/, weight: 5 },
      { pattern: /\b(decorator|decorators|comprehension|comprehensions|list comprehension|lambda|def)\b/, weight: 4 },
      { pattern: /\b(function|functions)\b/, weight: 1 },
    ],
    respond: buildPythonResponse,
  },
  {
    id: 'dsa',
    patterns: [
      { pattern: /\b(binary search|big-o|big o|time complexity|space complexity|dynamic programming|linked list)\b/, weight: 7 },
      { pattern: /\b(dsa|algorithm|algorithms|data structure|bfs|dfs|bst|binary tree)\b/, weight: 5 },
      { pattern: /\b(stack|stacks|queue|queues|tree|trees|graph|graphs|sorting|recursion)\b/, weight: 3 },
    ],
    respond: buildDsaResponse,
  },
  {
    id: 'ml-ai',
    patterns: [
      { pattern: /\b(neural network|neural networks|gradient descent|self-attention|retrieval augmented)\b/, weight: 6 },
      { pattern: /\b(machine learning|deep learning|transformer|transformers|overfitting|regularization|dropout|rag|llm|embeddings?)\b/, weight: 5 },
      { pattern: /\b(ai|ml|model|training|loss|optimizer)\b/, weight: 2 },
    ],
    respond: buildMlAiResponse,
  },
  {
    id: 'general',
    patterns: [
      { pattern: /\b(debug|debugging|bug|error|fix|architecture|design|api|backend|clean code|solid)\b/, weight: 2 },
    ],
    respond: buildGeneralProgrammingResponse,
  },
]

/**
 * Selects the highest-scoring topic handler and generates a Markdown response.
 */
export function generateMockResponse(userMessage) {
  const text = userMessage.toLowerCase()

  let bestRule = null
  let bestScore = 0

  for (const rule of TOPIC_RULES) {
    const score = countMatches(text, rule.patterns)
    if (score > bestScore) {
      bestScore = score
      bestRule = rule
    }
  }

  if (bestRule && bestScore > 0) {
    return bestRule.respond(text)
  }

  return buildGeneralProgrammingResponse(text)
}
