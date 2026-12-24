# Cutroom example project

The example uses trimmed, graded, and resized excerpts of the following footage, available under the [Pexels License](https://www.pexels.com/license/). The eight edited clips are packaged locally. The server never needs to download them.

| Library name | Filmmaker and original |
| --- | --- |
| Summit | [Florian Delée, French Alps at sunrise](https://www.pexels.com/video/stunning-sunrise-over-snow-capped-french-alps-35655933/) |
| Pine Road | [Julien Goettelmann, forest road](https://www.pexels.com/video/aerial-view-of-car-driving-through-forest-in-fall-32391063/) |
| The Trail | [Imdad Ulhaq, mountain trek](https://www.pexels.com/video/mountain-trekking-adventure-in-scenic-landscape-28883998/) |
| Glacier Lake | [Oskar Gross, Swiss alpine lake](https://www.pexels.com/video/stunning-aerial-view-of-alpine-lake-in-switzerland-33593528/) |
| Ridgeline | [Zlatin Georgiev, Dolomites](https://www.pexels.com/video/breathtaking-view-of-the-dolomite-mountains-italy-15708456/) |
| Golden Hour | [K, mountain sunset](https://www.pexels.com/video/drone-shot-of-the-mountain-peak-during-sunset-4288052/) |
| Cloud Cover | [Wojciech Koszyk, Tre Cime di Lavaredo](https://www.pexels.com/video/the-tre-cime-di-lavaredo-in-the-sexten-dolomites-italy-15448878/) |
| Ascent | [Florian Delée, hiker in the mist](https://www.pexels.com/video/hiker-in-morning-mist-on-french-mountain-32562963/) |

The music, sound effects, and ambient sounds are original synthesized recordings. Their source is in `scripts/music.mjs`.

The interface uses Lucide icons. Cutroom uses Inter, DM Sans, Space Grotesk, Playfair Display, Caveat, IBM Plex Mono, Bebas Neue, Anton, Archivo Black, and Noto Sans Arabic, Hebrew, Devanagari and Thai from Fontsource. The build distributes the font licenses beside the local fonts.

The local caption engine uses [whisper.cpp 1.6.2](https://github.com/ggml-org/whisper.cpp/tree/v1.6.2) and the multilingual [Whisper](https://github.com/openai/whisper) base model, [quantized as Q5_1](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base-q5_1.bin). The CPU source archive, model weights and both MIT licenses are included in `vendor`.
