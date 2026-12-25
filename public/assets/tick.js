// A clock that keeps running when the tab is in the background, which is where a screen share is watched from.
onmessage = (e) => setInterval(() => postMessage(0), e.data);
