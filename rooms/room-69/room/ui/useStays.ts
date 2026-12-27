import { useSyncExternalStore } from "react";
import { NOTHING_KNOWN, stays } from "./stays";

export const useStays = () => useSyncExternalStore(stays.watch, stays.read, () => NOTHING_KNOWN);
