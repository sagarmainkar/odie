// How a tile is drawn (Rich.tsx Tiles): a photo cover or a compact card.
import type { TileItem } from "./parse";

/** Whether a tile is drawn as a photo cover: it has an image, and the chat isn't holding its web photos.
 *  {image: "https://…/kyoto.jpg"} → true;  the same in a private chat → false (a compact card);  {icon: "leaf"} → false */
export function showsPhoto(tile: TileItem, held: boolean): boolean {
  return !!tile.image && !held;
}
