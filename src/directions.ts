// The button directions at the bottom of a text page.
//
// A page ends with a rule line, then one direction on each line. The rule
// alone separates the body from the directions. There is no blank line
// before it:
//
//   the message
//   --------------------------------
//   Press: mark read
//   Double-press: back and clear
//
// Every text page that shows directions builds its ending here. The page
// builders cut only the body. They never cut the rule or the directions.

// The rule line comes in two styles. The ascii style uses plain hyphens.
// The box style uses a box-drawing character. The glasses font may not
// have that character, so the box style is untested on the glasses. To
// change the rule on every page, change HR_STYLE and nothing else.
export const HR_STYLES = {
  ascii: '-'.repeat(32),
  box: '─'.repeat(32),
} as const

export type HrStyle = keyof typeof HR_STYLES

export const HR_STYLE: HrStyle = 'ascii'

export const HR_LINE: string = HR_STYLES[HR_STYLE]

// The rule line, then each direction on its own line. There is no blank
// line between the rule and the first direction.
export function directionsBlock(directions: string[]): string {
  return [HR_LINE, ...directions].join('\n')
}

// The lines that follow the body: the lines in `above` (for example the
// update time), the rule, and the directions.
export function directionsLines(directions: string[], above: string[] = []): string[] {
  return [...above, HR_LINE, ...directions]
}

// The same lines as one text. It starts with a line break, so that it
// joins the end of the body.
export function directionsFooter(directions: string[], above: string[] = []): string {
  return `\n${directionsLines(directions, above).join('\n')}`
}

// Cuts text to at most max characters. A cut text ends with "…".
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text
  if (max <= 0) return ''
  return text.slice(0, max - 1) + '…'
}

// The body, then the footer. The page never passes maxChars. Only the
// body is cut. A body that is empty leaves just the footer.
export function pageWithDirections(
  body: string,
  directions: string[],
  maxChars: number,
  above: string[] = [],
): string {
  const footer = directionsFooter(directions, above)
  const cut = cutText(body, maxChars - footer.length)
  return cut === '' ? footer.slice(1) : cut + footer
}
