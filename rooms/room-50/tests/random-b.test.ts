import { checkRandomUse } from "./random.ts";

// One file per pair of seeds, so that Node runs them side by side.
checkRandomUse([3, 4]);
