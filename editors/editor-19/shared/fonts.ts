// Fonts shipped with the app. Browser and server load the very same files.
export interface FontDef {
  id: string;
  label: string;
  file: string;
  pkg: string;
}

const f = (id: string, label: string, pkg: string, variant: string, name: string): FontDef => ({
  id,
  label,
  pkg: `@expo-google-fonts/${pkg}/${variant}/${name}_${variant}.ttf`,
  file: `${id}.ttf`,
});

export const FONTS: FontDef[] = [
  f('inter', 'Inter', 'inter', '600SemiBold', 'Inter'),
  f('inter-black', 'Inter Black', 'inter', '900Black', 'Inter'),
  f('inter-regular', 'Inter Regular', 'inter', '400Regular', 'Inter'),
  f('montserrat', 'Montserrat Bold', 'montserrat', '800ExtraBold', 'Montserrat'),
  f('poppins', 'Poppins', 'poppins', '700Bold', 'Poppins'),
  f('anton', 'Anton', 'anton', '400Regular', 'Anton'),
  f('bebas', 'Bebas Neue', 'bebas-neue', '400Regular', 'BebasNeue'),
  f('playfair', 'Playfair Display', 'playfair-display', '700Bold', 'PlayfairDisplay'),
  f('mono', 'JetBrains Mono', 'jetbrains-mono', '700Bold', 'JetBrainsMono'),
  f('caveat', 'Caveat', 'caveat', '700Bold', 'Caveat'),
];

export const DEFAULT_FONT = 'inter';
export const fontFamily = (id?: string) => `cl-${FONTS.some((x) => x.id === id) ? id : DEFAULT_FONT}`;
export const fontCss = (id: string | undefined, px: number) => `${px}px "${fontFamily(id)}", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
