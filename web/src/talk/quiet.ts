// While Talk is open, nothing else on the page may make sound. A video in the chat that plays (a phone can start one
// again by itself when the microphone opens) takes the phone's sound for itself: Talk then hears the video, not you.

type Player = HTMLMediaElement;

/** Whether this is a video or sound player on the page.
 *  a <video> in a reply → yes;  a button → no;  the page itself → no */
function isPlayer(target: EventTarget | null): target is Player {
  return target instanceof HTMLMediaElement;
}

/**
 * Stops every video and sound on the page now, and stops any that starts while Talk is open. Returns the function
 * that ends the watch (Talk closing); a stopped video stays stopped, for the user to start again.
 * Talk's own voice is not touched: it plays through Talk's AudioContext, not through a player on the page.
 *   a video playing in the chat, Talk opens → the video pauses;  it starts again by itself → paused again
 */
export function keepThePageQuiet(page: Document = document): () => void {
  for (const player of Array.from(page.querySelectorAll<Player>("video, audio"))) {
    player.pause();
  }
  const pauseIt = (event: Event) => {
    if (isPlayer(event.target)) event.target.pause();
  };
  // "play" doesn't bubble, so it is caught on its way down
  page.addEventListener("play", pauseIt, true);
  return () => page.removeEventListener("play", pauseIt, true);
}
