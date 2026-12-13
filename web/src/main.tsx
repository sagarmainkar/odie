import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
// The fonts ship with the app (no request to Google), so they work offline too: for the Crisp style, Geist for
// everything and Geist Mono for file names and commands; for Glass, Plus Jakarta Sans for text and Instrument Serif in
// italics; for the Newspaper style, Fraunces (headings, with its optical sizes) and Newsreader (reading, with its
// italic). A browser fetches a font only when a page uses it.
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "@fontsource-variable/plus-jakarta-sans/wght.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/newsreader/wght.css";
import "@fontsource-variable/newsreader/wght-italic.css";
import "./styles.css";
import "./face.css";
import "./edge-glow.css";
import "./sky.css";
import "./marks.css";
import "./open.css";
import { initLook, startLookClock } from "./theme";
import { markHomeScreen } from "./install";
import { PRIVATE_EVENT, watchPrivate } from "./devices";

window.fetch = watchPrivate(window.fetch.bind(window), () => window.dispatchEvent(new Event(PRIVATE_EVENT)));
initLook();
markHomeScreen();
startLookClock();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
