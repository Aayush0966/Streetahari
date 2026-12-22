/** localStorage that shrugs when it is unavailable (private windows, blocked cookies). */
export function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // nothing to do: the choice lasts until the page closes
  }
}
