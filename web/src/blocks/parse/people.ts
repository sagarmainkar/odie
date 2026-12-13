// Small blocks from hermes-genui that sit well inside details and on their own: weather (the weather now at a place),
// person (a named person with a role, a photo and a page) and quote (a short line someone else wrote, with its
// source). Drawn by blocks/People.tsx.
import { clean, firstText, https, num, type Trail } from "./fields";

export type WeatherBlock = { type: "weather"; temp: number; place: string; condition?: string; high?: number; low?: number };
export type PersonBlock = { type: "person"; name: string; role?: string; image?: string; url?: string };
export type QuoteBlock = { type: "quote"; text: string; source: string; author?: string; rating?: number; url?: string };

/**
 * weather: temp (a number, in °), place (also `city`), condition (also `sky`), high, low (numbers).
 *   {type: "weather", temp: 17.4, city: "Mussoorie", sky: "Clear"} → {type: "weather", temp: 17.4, place: "Mussoorie", condition: "Clear"}
 * Dropped: no numeric temp, or no place.
 */
export function readWeather(raw: any, here: Trail): WeatherBlock | null {
  const temp = num(raw.temp);
  const place = firstText([raw.place, raw.city], 80);
  if (temp === null || !place) return here.drop("weather needs a temp and a place");
  return clean({
    type: "weather" as const, temp, place, condition: firstText([raw.condition, raw.sky], 40),
    high: num(raw.high) ?? undefined, low: num(raw.low) ?? undefined,
  });
}

/**
 * person: name (up to 60), role (also `subtitle`; up to 80), image (also `photo`) and url, both https (any other link
 * is left out, with a note).
 *   {type: "person", name: "Ada Lovelace", subtitle: "Speaker", photo: "http://x.example/a.jpg"}
 *   → {type: "person", name: "Ada Lovelace", role: "Speaker"}, noted "image must be https; left out"
 * Dropped: no name.
 */
export function readPerson(raw: any, here: Trail): PersonBlock | null {
  const name = firstText([raw.name], 60);
  if (!name) return here.drop("person needs a name");
  return clean({
    type: "person" as const, name, role: firstText([raw.role, raw.subtitle], 80),
    image: httpsNoted(raw.image ?? raw.photo, here, "image"), url: httpsNoted(raw.url, here, "url"),
  });
}

/**
 * quote: text (also `quote`; up to 300), source (the site or person it came from; up to 60), author, rating (0 to 5;
 * anything else is left out, noted) and url (https).
 *   {type: "quote", quote: "Lovely view", author: "Asha", source: "Google Maps", rating: 9}
 *   → {type: "quote", text: "Lovely view", author: "Asha", source: "Google Maps"}, noted "rating is 0 to 5; left out"
 * Dropped: no text, or no source.
 */
export function readQuote(raw: any, here: Trail): QuoteBlock | null {
  const text = firstText([raw.text, raw.quote], 300);
  if (!text) return here.drop("quote needs text");
  const source = firstText([raw.source], 60);
  if (!source) return here.drop("quote needs a source: the site or person it came from");
  let rating = num(raw.rating) ?? undefined;
  const ratingOutOfRange = rating !== undefined && (rating < 0 || rating > 5);
  if (raw.rating != null && (rating === undefined || ratingOutOfRange)) {
    here.at("rating").drop("rating is 0 to 5; left out");
    rating = undefined;
  }
  return clean({
    type: "quote" as const, text, source, author: firstText([raw.author], 60), rating, url: httpsNoted(raw.url, here, "url"),
  });
}

/** An https link, or undefined; a link that was given but isn't https is noted at `field`.
 *  "https://a.example" → it;  "http://a.example" → undefined, noted;  undefined → undefined, no note */
function httpsNoted(v: unknown, here: Trail, field: string): string | undefined {
  if (v === undefined || v === null) return undefined;
  const link = https(v);
  if (!link) here.at(field).drop(`${field} must be https; left out`);
  return link;
}
