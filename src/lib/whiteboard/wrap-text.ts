export function charWidth(char: string, mono: boolean) {
  if (mono) return 0.62
  if (/[\u2E80-\uFFFF]/.test(char) || char.length > 1) return 1.05
  if (/[ijl.,:;'|!]/.test(char)) return 0.28
  if (/[ftrI()[\]{}\-/\\ "*]/.test(char)) return 0.37
  if (/[MW@%]/.test(char)) return 0.96
  if (/[mw]/.test(char)) return 0.84
  if (/[A-Z0-9#&?]/.test(char)) return 0.7
  return 0.58
}

export function textWidth(text: string, fontSize: number, mono = false) {
  let ems = 0
  for (const char of text) ems += charWidth(char, mono)
  return ems * fontSize
}

// Wraps at spaces, keeps the author's line breaks, and breaks a word only
// when it is wider than a whole line (a URL, say), as `break-words` does.
export function wrap(text: string, maxWidth: number, fontSize: number) {
  const lines: string[] = []
  for (const paragraph of text.split("\n")) {
    let line = ""
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (textWidth(candidate, fontSize) <= maxWidth) {
        line = candidate
        continue
      }
      if (line) lines.push(line)
      line = ""
      for (const char of word) {
        if (line && textWidth(line + char, fontSize) > maxWidth) {
          lines.push(line)
          line = ""
        }
        line += char
      }
    }
    lines.push(line)
  }
  return lines
}
