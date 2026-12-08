export const light = {
  background: '#ffffff',
  surface: '#f5f5f5',
  text: '#1a1a1a',
  muted: '#666666',
  primary: '#1a73e8',
  onPrimary: '#ffffff',
  border: '#dddddd',
};

export const dark = {
  background: '#121212',
  surface: '#1e1e1e',
  text: '#e8e8e8',
  muted: '#a0a0a0',
  primary: '#8ab4f8',
  onPrimary: '#121212',
  border: '#333333',
};

export const themes = { light, dark };

export function getTheme(name) {
  return Object.hasOwn(themes, name ?? '') ? themes[name] : themes.light;
}
