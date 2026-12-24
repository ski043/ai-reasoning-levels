import * as T from "three";
import { canvas, matte, PI, rng, stroke, TAU } from "./craft";

export function textiles() {
  const random = rng(168);
  function grain(c: CanvasRenderingContext2D, w: number, h: number, strength: number) {
    const image = c.getImageData(0, 0, w, h);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      const a = (random() - 0.5) * strength;
      for (let j = 0; j < 3; j++) data[i + j] += a;
    }
    c.putImageData(image, 0, 0);
  }
  function woodGrain(floor = false) {
    return canvas(
      1024,
      1024,
      (c) => {
        c.fillStyle = "#2c1511";
        c.fillRect(0, 0, 1024, 1024);
        const h = floor ? 64 : 1024;
        for (let y = 0; y < 1024; y += h) {
          let offset = floor ? ~~(random() * 350) : 0;
          for (let x = offset - 512; x < 1024; x += floor ? 512 : 1024) {
            if (!floor) x = 0;
            const w = floor ? 512 : 1024;
            c.fillStyle = ["#a35f37", "#9d5e36", "#975833", "#a66438"][~~(random() * 4)];
            c.fillRect(x + 1, y + 1, w - 2, h - 2);
            for (let i = 0; i < h * 3.4; i++) {
              const line = y + random() * h;
              const start = x + random() * w,
                wind = random() * 0.1;
              c.beginPath();
              for (let j = -10; j <= 10; j++) {
                const X = start + j * 15;
                if (X < x || X > x + w) continue;
                c.lineTo(X, line + Math.sin(X * 0.024 + line * 0.065) * 1.5 + wind * j);
              }
              c.lineWidth = random() * 2;
              c.strokeStyle = random() > 0.5 ? "#38110627" : "#fdcd8524";
              c.stroke();
            }
            if (floor) {
              stroke(
                c,
                [
                  [x, y + 2],
                  [x + w, y + 2],
                ],
                "#dd9764",
                1,
              );
              for (const dy of [10, h - 10])
                for (const dx of [9, w - 9]) {
                  c.fillStyle = "#552c1d";
                  c.beginPath();
                  c.arc(x + dx, y + dy, 1.25, 0, TAU);
                  c.fill();
                }
            }
          }
        }
        grain(c, 1024, 1024, 13);
      },
      floor ? 2 : 1,
      floor ? 2 : 1,
    );
  }
  const wood = woodGrain(),
    planks = woodGrain(true);
  const tartan = canvas(
    512,
    512,
    (c) => {
      c.fillStyle = "#be2430";
      c.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 2; i++) {
        c.save();
        if (i) {
          c.translate(512, 0);
          c.rotate(PI / 2);
        }
        for (let j = 0; j < 512; j += 256) {
          for (const [pos, width, col] of [
            [19, 84, "#360f23a2"],
            [32, 60, "#13212bbb"],
            [43, 37, "#174337bd"],
            [115, 6, "#340910c4"],
            [4, 6, "#3b0d17cc"],
            [60, 3, "#eda748d9"],
            [164, 3, "#fff4c7"],
            [176, 9, "#ffd9b3bd"],
            [193, 3, "#fff4c7"],
          ] as const) {
            c.fillStyle = col;
            c.fillRect(j + pos, 0, width, 512);
          }
        }
        c.restore();
      }
      for (let i = -512; i < 512; i += 4)
        stroke(
          c,
          [
            [i, 0],
            [i + 512, 512],
          ],
          "#ffffff26",
          1.5,
        );
      grain(c, 512, 512, 24);
    },
    3,
    3,
  );
  const damask = canvas(
    256,
    256,
    (c) => {
      c.fillStyle = "#15433a";
      c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 256; i += 16)
        stroke(
          c,
          [
            [i, 0],
            [i, 256],
          ],
          "#421f191d",
          4,
        );
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++) {
          c.save();
          c.translate(i * 128, j * 128);
          for (let n = 0; n < 4; n++) {
            for (const v of [-1, 1]) {
              c.beginPath();
              c.moveTo(0, 4);
              c.bezierCurveTo(v * 7, 42, v * 42, 27, v * 12, 6);
              c.bezierCurveTo(v * 27, 26, v * 18, 28, 0, 4);
              c.fillStyle = "#bb97494c";
              c.fill();
            }
            c.beginPath();
            c.moveTo(0, 26);
            c.bezierCurveTo(-6, 39, -4, 44, 0, 49);
            c.bezierCurveTo(4, 44, 6, 39, 0, 26);
            c.fillStyle = "#bb974969";
            c.fill();
            stroke(
              c,
              [
                [0, 62],
                [62, 0],
              ],
              "#ba9b5d40",
              1.4,
            );
            c.rotate(PI / 2);
          }
          c.restore();
        }
      grain(c, 256, 256, 12);
    },
    11,
    5,
  );
  const cable = canvas(
    256,
    256,
    (c) => {
      c.fillStyle = "#f3dfbd";
      c.fillRect(0, 0, 256, 256);
      for (let x = -8; x < 260; x += 16)
        for (let y = -8; y < 260; y += 16) {
          for (const a of [-1, 1]) {
            c.beginPath();
            c.ellipse(x + a * 3.6, y, 3.9, 9, -a * 0.41, 0, TAU);
            c.fillStyle = "#ffeccc";
            c.fill();
            c.strokeStyle = "#b48a654a";
            c.lineWidth = 2;
            c.stroke();
          }
        }
      grain(c, 256, 256, 20);
    },
    10,
    10,
  );

  const rug = canvas(1536, 1536, (c) => {
    c.fillStyle = "#801d2a";
    c.fillRect(0, 0, 1536, 1536);
    c.translate(768, 768);
    const sage = "#315149",
      red = "#8f2331",
      ivory = "#edd2a2",
      gold = "#ca8746",
      navy = "#162f33",
      pink = "#bd654c";
    function circ(r: number, w: number, col: string) {
      c.strokeStyle = col;
      c.lineWidth = w;
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.stroke();
    }
    function around(n: number, r: number, fn: (i: number) => void) {
      c.save();
      for (let i = 0; i < n; i++) {
        c.rotate(TAU / n);
        c.save();
        c.translate(0, -r);
        fn(i);
        c.restore();
      }
      c.restore();
    }
    function diamond(w: number, h: number, col: string) {
      stroke(
        c,
        [
          [0, -h],
          [w, 0],
          [0, h],
          [-w, 0],
        ],
        col,
        1,
        true,
      );
    }
    function flower(radius: number, col: string) {
      around(8, radius * 0.62, () => diamond(radius * 0.19, radius * 0.46, col));
      diamond(radius * 0.25, radius * 0.25, gold);
    }
    function snowflake(size: number, col: string) {
      c.save();
      c.scale(size, size);
      around(6, 0, () => {
        stroke(
          c,
          [
            [0, 0],
            [0, -1],
          ],
          col,
          0.072,
        );
        for (const y of [0.4, 0.66])
          stroke(
            c,
            [
              [-0.21, -y - 0.22],
              [0, -y],
              [0.21, -y - 0.22],
            ],
            col,
            0.066,
          );
      });
      c.restore();
    }
    for (const [r, w, col] of [
      [747, 32, navy],
      [727, 10, gold],
      [717, 6, ivory],
      [698, 26, sage],
      [679, 9, gold],
      [636, 76, navy],
      [593, 7, ivory],
      [580, 10, gold],
      [547, 38, sage],
      [522, 6, gold],
      [426, 6, pink],
      [341, 8, navy],
      [296, 34, sage],
      [144, 172, navy],
      [65, 126, red],
    ] as const)
      circ(r, w, col);
    around(124, 697, () => {
      diamond(16, 16, ivory);
      diamond(10, 10, red);
    });
    around(48, 635, (i) => {
      if (i % 2 === 0) flower(34, ivory);
      else {
        diamond(35, 35, gold);
        diamond(30, 29, red);
        flower(19, ivory);
      }
    });
    around(108, 548, () => diamond(10, 13, gold));
    around(24, 453, (i) => {
      diamond(57, 66, gold);
      diamond(51, 59, i % 2 ? navy : red);
      if (i % 2) snowflake(36, ivory);
      else flower(40, ivory);
    });
    around(48, 367, () => {
      diamond(17, 36, pink);
      diamond(11, 28, navy);
      diamond(6, 20, gold);
    });
    around(16, 199, () => {
      diamond(71, 116, ivory);
      diamond(62, 102, red);
      diamond(39, 67, navy);
      flower(31, gold);
    });
    circ(116, 6, gold);
    circ(85, 28, sage);
    circ(66, 5, ivory);
    snowflake(51, ivory);
    c.resetTransform();
    grain(c, 1536, 1536, 43);
    for (let i = 0; i < 1536; i += 3)
      stroke(
        c,
        [
          [0, i],
          [1536, i],
        ],
        "#25121225",
        1.3,
      );
  });
  return {
    oak: matte("#f2c896", wood),
    walnut: matte("#995f4f", wood),
    trim: matte("#533832", wood),
    floor: new T.MeshPhongMaterial({ map: planks, color: "#dfb694", specular: 0x38251d, shininess: 18 }),
    tartan: matte("#ffffff", tartan),
    wall: matte("#ffffff", damask),
    knit: matte("#fffaf2", cable),
    rug: matte("#ffe8d0", rug),
    velvet: new T.MeshPhongMaterial({ color: 0x99172a, specular: 0x6a413a, shininess: 8 }),
    emerald: new T.MeshPhongMaterial({ color: 0x155045, specular: 0x55402a, shininess: 12 }),
    linen: matte("#f4e1bd"),
    leather: new T.MeshPhongMaterial({ color: 0x652a1c, specular: 0x6a4633, shininess: 28 }),
  };
}
export type Textiles = ReturnType<typeof textiles>;
