import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { LightmapSet } from "./light";
import type { LobbyInfo, LobbyMaps } from "./lobby";

const BASE = "/assets/";
export const ATLASES = ["shell", "west", "east", "outside"] as const;

export interface RoomInfoFile {
  bulbs: { position: number[]; color: string }[];
  chandelier: number[];
  flame: number[];
  window: number[];
}

export interface Assets {
  room: THREE.Group;
  cat: THREE.Group;
  lobbyProxy: THREE.Group;
  lobby: LobbyInfo;
  lobbyMaps: LobbyMaps;
  info: RoomInfoFile;
  light: Record<(typeof ATLASES)[number], LightmapSet>;
}

/** Loads everything the room is made of. `onProgress` gets 0 to 1. */
export async function loadAssets(onProgress: (share: number) => void): Promise<Assets> {
  let done = 0;
  let total = 0;
  const track = async <T>(work: Promise<T>, weight = 1): Promise<T> => {
    total += weight;
    const result = await work;
    done += weight;
    onProgress(done / total);
    return result;
  };
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const model = (name: string, weight: number) => track(gltf.loadAsync(BASE + name).then((g) => g.scene), weight);
  const json = async <T>(name: string): Promise<T> => {
    const response = await fetch(BASE + name);
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    return response.json() as Promise<T>;
  };
  const loader = new THREE.TextureLoader();
  const texture = async (name: string, options: { flipY: boolean; mipmaps: boolean }) => {
    const t = await loader.loadAsync(BASE + name);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = options.flipY;
    t.generateMipmaps = options.mipmaps;
    t.minFilter = options.mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };

  const scales = json<Record<string, number>>("lightmaps.json");
  const lightmaps = Promise.all(
    ATLASES.map(async (atlas) => {
      const layers = atlas === "outside" ? ["window"] : ["lamps", "fire", "window"];
      const textures = await Promise.all(layers.map((layer) => track(texture(`light_${atlas}_${layer}.webp`, { flipY: false, mipmaps: false }))));
      const scale = await scales;
      if (atlas === "outside") {
        const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
        black.needsUpdate = true;
        return [atlas, { textures: [black, black, textures[0]], scale: new THREE.Vector3(0, 0, scale.outside_window) }] as const;
      }
      return [atlas, { textures, scale: new THREE.Vector3(...layers.map((layer) => scale[`${atlas}_${layer}`])) }] as const;
    }),
  );
  const view = (name: string) => track(texture(name, { flipY: true, mipmaps: true }));

  const views = async () => {
    const lobby = await json<LobbyInfo>("lobby.json");
    const layers = (files: Record<"tree" | "fire" | "night", string>) => Promise.all([view(files.tree), view(files.fire), view(files.night)]);
    const [far, clean, near, asleep, awake] = await Promise.all([
      layers({ tree: "lobby_tree.webp", fire: "lobby_fire.webp", night: "lobby_night.webp" }),
      layers(lobby.near.clean),
      layers(lobby.near.layer),
      view(lobby.cat.clean.asleep),
      view(lobby.cat.clean.awake),
    ]);
    return { lobby, lobbyMaps: { far, clean, near, asleep, awake } };
  };

  const [room, cat, lobbyProxy, info, light, { lobby, lobbyMaps }] = await Promise.all([
    model("room.glb", 6),
    model("cat.glb", 1),
    model("lobby_proxy.glb", 1),
    json<RoomInfoFile>("room.json"),
    lightmaps,
    views(),
  ]);
  return { room, cat, lobbyProxy, lobby, info, light: Object.fromEntries(light) as Assets["light"], lobbyMaps };
}
