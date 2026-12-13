// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { keepThePageQuiet } from "./quiet";

afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); });

function videoOnThePage(): HTMLVideoElement {
  const video = document.createElement("video");
  document.body.append(video);
  return video;
}

test("opening Talk pauses a video on the page", () => {
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  videoOnThePage();
  const stop = keepThePageQuiet();
  expect(pause).toHaveBeenCalledTimes(1);
  stop();
});

test("a video that starts while Talk is open is paused again, and left alone once Talk has closed", () => {
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const video = videoOnThePage();
  const stop = keepThePageQuiet();
  pause.mockClear();
  video.dispatchEvent(new Event("play"));
  expect(pause).toHaveBeenCalledTimes(1);
  stop();
  video.dispatchEvent(new Event("play"));
  expect(pause).toHaveBeenCalledTimes(1);
});

test("a play event from something that is no player changes nothing", () => {
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const button = document.createElement("button");
  document.body.append(button);
  const stop = keepThePageQuiet();
  button.dispatchEvent(new Event("play"));
  expect(pause).not.toHaveBeenCalled();
  stop();
});
