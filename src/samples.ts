import type { Clip } from "./store";
export const examples: [string, Clip["kind"], string, string][] = [
  [
    "Fetch with timeout",
    "Code",
    "Frontend",
    `// Cancel slow requests automatically
async function fetchWithTimeout(
  url: string,
  timeout = 5000
) {
  const signal = AbortSignal.timeout(timeout)
  const response = await fetch(url, { signal })

  if (!response.ok) {
    throw new Error(response.statusText)
  }

  return response.json()
}`,
  ],
  ["Undo last commit", "Command", "Toolbox", "git reset --soft HEAD~1"],
  ["Match hex colors", "Regex", "Frontend", "^#(?:[A-Fa-f0-9]{3}){1,2}$"],
  [
    "Docker cleanup",
    "Command",
    "Backend",
    'docker image prune --filter "until=72h"',
  ],
  [
    "Debounce handler",
    "Code",
    "Frontend",
    `function debounce(fn: () => void, ms = 250) {
  let timer: ReturnType<typeof setTimeout>
  return () => {
    clearTimeout(timer)
    timer = setTimeout(fn, ms)
  }
}`,
  ],
  [
    "Release checklist",
    "Text",
    "Toolbox",
    "Run tests, check migrations, update changelog.",
  ],
  ["List open ports", "Command", "Backend", "ss -tuln"],
  ["Extract issue ID", "Regex", "Toolbox", "[A-Z]{2,8}-[0-9]+"],
  [
    "Format currency",
    "Code",
    "Frontend",
    'const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })',
  ],
];
