export function splitServiceTitle(title: string, presets: readonly string[]) {
  const pieces = title.split('、').map(item => item.trim()).filter(Boolean);
  return {
    picked: pieces.filter(item => presets.includes(item)),
    other: pieces.filter(item => !presets.includes(item)).join('、'),
  };
}
