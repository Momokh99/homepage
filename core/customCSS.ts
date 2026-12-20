/**
 * Per-instance custom CSS for widgets.
 *
 * Injects a scoped stylesheet per widget into document.head. Scoping prefixes
 * each selector with the widget's own box selector so rules only apply to that
 * instance. Declaration-only snippets are applied to the widget box itself.
 * @module customCSS
 */

/** Scopes a CSS string to a single widget instance. */
function scopeCSS(css: string, scope: string): string {
  return css.split('}').map(rule => {
    const idx = rule.indexOf('{')
    if (idx === -1) return ''
    const sel = rule.slice(0, idx).trim()
    const body = rule.slice(idx + 1).trim()
    if (!sel || !body) return ''
    if (sel.indexOf(':') !== -1 && sel.indexOf(';') !== -1 && !sel.includes(',') && sel.indexOf('{') === -1 && /[a-z-]+\s*:/i.test(sel)) {
      return `${scope} { ${sel}${sel.endsWith(';') ? '' : ';'} }`
    }
    return sel.split(',').map(s => `${scope} ${s.trim()}`).join(', ') + ` { ${body} }`
  }).filter(Boolean).join('\n')
}

/** Applies (or removes) a widget instance's custom CSS. */
export function applyWidgetCSS(instanceId: string, css: unknown): void {
  const sel = `style[data-widget-css="${instanceId}"]`
  let el = document.head.querySelector<HTMLStyleElement>(sel)
  if (typeof css !== 'string' || !css.trim()) {
    el?.remove()
    return
  }
  if (!el) {
    el = document.createElement('style')
    el.dataset.widgetCss = instanceId
    document.head.append(el)
  }
  el.textContent = scopeCSS(css, `.widget[data-instance-id="${instanceId}"]`)
}

/**
 * Extracts the currently applied style rules that target classes used inside
 * the given widget's subtree.
 */
export function currentCSSForWidget(box: HTMLElement | null): string {
  if (!box) return ''
  const classes = new Set<string>()
  for (const c of Array.from(box.classList)) classes.add(c)
  for (const el of Array.from(box.querySelectorAll('*'))) {
    for (const c of Array.from(el.classList)) classes.add(c)
  }
  if (classes.size === 0) return ''

  const rules: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList
    try {
      list = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of Array.from(list)) {
      if (rule.type !== CSSRule.STYLE_RULE) continue
      if (!('selectorText' in rule) || typeof rule.selectorText !== 'string') continue
      const sel = rule.selectorText
      for (const c of classes) {
        if (sel.includes('.' + c)) {
          rules.push(rule.cssText)
          break
        }
      }
    }
  }
  return rules.join('\n\n')
}
