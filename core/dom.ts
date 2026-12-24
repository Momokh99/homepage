/** Lookup helpers for the mounted widget boxes and group containers. */

/** Returns the mounted widget box for an instance, if it exists. */
export function widgetBox(instanceId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '.widget[data-instance-id="' + CSS.escape(instanceId) + '"]'
  )
}

/** Returns the mounted group container for a group name, if it exists. */
export function groupBox(name: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '.widget-group[data-group="' + CSS.escape(name) + '"]'
  )
}
