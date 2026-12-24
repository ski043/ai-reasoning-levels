// Developer tool: downloads the open-licensed fonts that ship in assets/fonts.
// The app itself never needs this; the font files are part of the repository.
import { mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');
const base = 'https://raw.githubusercontent.com/google/fonts/main/';
const files = {
  'Inter.ttf': 'ofl/inter/Inter[opsz,wght].ttf',
  'Montserrat.ttf': 'ofl/montserrat/Montserrat[wght].ttf',
  'Poppins-400.ttf': 'ofl/poppins/Poppins-Regular.ttf',
  'Poppins-600.ttf': 'ofl/poppins/Poppins-SemiBold.ttf',
  'Poppins-800.ttf': 'ofl/poppins/Poppins-ExtraBold.ttf',
  'Outfit.ttf': 'ofl/outfit/Outfit[wght].ttf',
  'Manrope.ttf': 'ofl/manrope/Manrope[wght].ttf',
  'DMSans.ttf': 'ofl/dmsans/DMSans[opsz,wght].ttf',
  'Rubik.ttf': 'ofl/rubik/Rubik[wght].ttf',
  'Nunito.ttf': 'ofl/nunito/Nunito[wght].ttf',
  'Archivo.ttf': 'ofl/archivo/Archivo[wdth,wght].ttf',
  'ArchivoBlack.ttf': 'ofl/archivoblack/ArchivoBlack-Regular.ttf',
  'Oswald.ttf': 'ofl/oswald/Oswald[wght].ttf',
  'BarlowCondensed-500.ttf': 'ofl/barlowcondensed/BarlowCondensed-Medium.ttf',
  'BarlowCondensed-700.ttf': 'ofl/barlowcondensed/BarlowCondensed-Bold.ttf',
  'BebasNeue.ttf': 'ofl/bebasneue/BebasNeue-Regular.ttf',
  'Anton.ttf': 'ofl/anton/Anton-Regular.ttf',
  'LeagueSpartan.ttf': 'ofl/leaguespartan/LeagueSpartan[wght].ttf',
  'SpaceGrotesk.ttf': 'ofl/spacegrotesk/SpaceGrotesk[wght].ttf',
  'Sora.ttf': 'ofl/sora/Sora[wght].ttf',
  'Lexend.ttf': 'ofl/lexend/Lexend[wght].ttf',
  'Bangers.ttf': 'ofl/bangers/Bangers-Regular.ttf',
  'LuckiestGuy.ttf': 'apache/luckiestguy/LuckiestGuy-Regular.ttf',
  'Fredoka.ttf': 'ofl/fredoka/Fredoka[wdth,wght].ttf',
  'LilitaOne.ttf': 'ofl/lilitaone/LilitaOne-Regular.ttf',
  'TitanOne.ttf': 'ofl/titanone/TitanOne-Regular.ttf',
  'RussoOne.ttf': 'ofl/russoone/RussoOne-Regular.ttf',
  'BlackOpsOne.ttf': 'ofl/blackopsone/BlackOpsOne-Regular.ttf',
  'Bungee.ttf': 'ofl/bungee/Bungee-Regular.ttf',
  'Righteous.ttf': 'ofl/righteous/Righteous-Regular.ttf',
  'AlfaSlabOne.ttf': 'ofl/alfaslabone/AlfaSlabOne-Regular.ttf',
  'AbrilFatface.ttf': 'ofl/abrilfatface/AbrilFatface-Regular.ttf',
  'Monoton.ttf': 'ofl/monoton/Monoton-Regular.ttf',
  'PressStart2P.ttf': 'ofl/pressstart2p/PressStart2P-Regular.ttf',
  'Orbitron.ttf': 'ofl/orbitron/Orbitron[wght].ttf',
  'Audiowide.ttf': 'ofl/audiowide/Audiowide-Regular.ttf',
  'PermanentMarker.ttf': 'apache/permanentmarker/PermanentMarker-Regular.ttf',
  'Shrikhand.ttf': 'ofl/shrikhand/Shrikhand-Regular.ttf',
  'Pacifico.ttf': 'ofl/pacifico/Pacifico-Regular.ttf',
  'Caveat.ttf': 'ofl/caveat/Caveat[wght].ttf',
  'Lobster.ttf': 'ofl/lobster/Lobster-Regular.ttf',
  'DancingScript.ttf': 'ofl/dancingscript/DancingScript[wght].ttf',
  'PlayfairDisplay.ttf': 'ofl/playfairdisplay/PlayfairDisplay[wght].ttf',
  'PlayfairDisplay-Italic.ttf': 'ofl/playfairdisplay/PlayfairDisplay-Italic[wght].ttf',
  'Lora.ttf': 'ofl/lora/Lora[wght].ttf',
  'DMSerifDisplay.ttf': 'ofl/dmserifdisplay/DMSerifDisplay-Regular.ttf',
  'InstrumentSerif.ttf': 'ofl/instrumentserif/InstrumentSerif-Regular.ttf',
  'InstrumentSerif-Italic.ttf': 'ofl/instrumentserif/InstrumentSerif-Italic.ttf',
  'JetBrainsMono.ttf': 'ofl/jetbrainsmono/JetBrainsMono[wght].ttf',
  'SpaceMono.ttf': 'ofl/spacemono/SpaceMono-Bold.ttf',
  'VT323.ttf': 'ofl/vt323/VT323-Regular.ttf',
  'CourierPrime.ttf': 'ofl/courierprime/CourierPrime-Bold.ttf',
  'SpecialElite.ttf': 'apache/specialelite/SpecialElite-Regular.ttf',
  'InstrumentSans.ttf': 'ofl/instrumentsans/InstrumentSans[wdth,wght].ttf',
  'NotoSans.ttf': 'ofl/notosans/NotoSans[wdth,wght].ttf',
  'NotoSansArabic.ttf': 'ofl/notosansarabic/NotoSansArabic[wdth,wght].ttf',
  'NotoSansHebrew.ttf': 'ofl/notosanshebrew/NotoSansHebrew[wdth,wght].ttf',
  'NotoSansDevanagari.ttf': 'ofl/notosansdevanagari/NotoSansDevanagari[wdth,wght].ttf',
  'NotoSansThai.ttf': 'ofl/notosansthai/NotoSansThai[wdth,wght].ttf',
  'NotoSansJP.ttf': 'ofl/notosansjp/NotoSansJP[wght].ttf',
  'NotoSansKR.ttf': 'ofl/notosanskr/NotoSansKR[wght].ttf',
  'NotoSansSC.ttf': 'ofl/notosanssc/NotoSansSC[wght].ttf',
  'NotoColorEmoji.ttf': 'ofl/notocoloremoji/NotoColorEmoji-Regular.ttf',
};

// Every font comes with the licence it was published under.
for (const src of Object.values(files)) {
  const [kind, family] = src.split('/');
  files[`licences/${family}.txt`] = `${kind}/${family}/${kind === 'apache' ? 'LICENSE' : 'OFL'}.txt`;
}

await mkdir(path.join(out, 'licences'), { recursive: true });
const queue = Object.entries(files);
const failed = [];
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let next; (next = queue.shift()); ) {
    const [name, src] = next;
    const target = path.join(out, name);
    if (await stat(target).then((s) => s.size > 0, () => false)) continue;
    const url = base + src.split('/').map(encodeURIComponent).join('/');
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(50_000) });
      if (!res.ok) throw new Error(String(res.status));
      await writeFile(target, Buffer.from(await res.arrayBuffer()));
    } catch (error) {
      failed.push(`${name} (${src}): ${error.message}`);
    }
  }
}));
if (failed.length) console.log('Failed:\n' + failed.join('\n'));
console.log(`Done. ${Object.keys(files).length - failed.length} files present.`);
