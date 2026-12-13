import { createContext, type ReactNode } from "react";
import type { Block } from "./parse";

/** How the details panel draws its blocks: the reply's own drawing (Blocks.tsx provides it); null outside a reply. */
export const DrawBlocks = createContext<((blocks: Block[]) => ReactNode) | null>(null);

/** True for blocks drawn inside details, so none of them shows an ⓘ of its own (nothing nests). */
export const InDetails = createContext(false);
