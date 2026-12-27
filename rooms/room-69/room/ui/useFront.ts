import { useSyncExternalStore } from "react";
import { BEFORE, type Front } from "../front";

export const useFront = (front: Front) => useSyncExternalStore(front.watch, front.read, () => BEFORE);
