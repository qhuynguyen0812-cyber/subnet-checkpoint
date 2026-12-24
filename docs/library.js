(() => {
  const film = document.getElementById('film');
  const error = document.getElementById('video-error');
  const status = document.getElementById('seek-status');
  const links = Array.from(document.querySelectorAll('[data-start]'));
  const refresh = () => {
    const t = film.currentTime;
    links.forEach((link, i) => {
      const current = t >= Number(link.dataset.start) &&
        (i === links.length - 1 || t < Number(links[i + 1].dataset.start));
      if (current) link.setAttribute('aria-current', 'time');
      else link.removeAttribute('aria-current');
    });
  };
  // A simple local HTTP server may ignore Range requests. Chromium then
  // reports a seekable range of 0..0 even when part of the file is buffered.
  let localCopy, lastAction = 0;
  function seekableCopy(url) {
    if (!localCopy) {
      const source = new URL(url);
      source.searchParams.set('replay', '1');
      localCopy = fetch(source, {mode:'same-origin', cache:'no-store', credentials:'omit'}).then(async r => {
        if (!r.ok || Number(r.headers.get('Content-Length')) > 16000000) throw Error('Unavailable');
        const blob = await r.blob();
        if (blob.size === 0 || blob.size > 16000000) throw Error('Unexpected video size');
        return URL.createObjectURL(blob);
      }).catch(e => { localCopy = null; throw e; });
    }
    return localCopy;
  }
  links.forEach(link => link.addEventListener('click', async e => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey ||
        e.shiftKey || e.altKey || film.error || !film.play) return;
    e.preventDefault();
    const action = ++lastAction;
    const t = Number(link.dataset.start);
    error.hidden = true;
    status.hidden = true;
    if (film.getBoundingClientRect().top < 0) film.scrollIntoView({block:'start'});
    try {
      const url = film.currentSrc;
      if (t > 0 && /^https?:/.test(url) && film.readyState >= 1 &&
          (!film.seekable.length || film.seekable.end(film.seekable.length - 1) < t)) {
        film.pause();
        status.hidden = false;
        const copy = await seekableCopy(url);
        if (action !== lastAction) return;
        await new Promise((resolve, reject) => {
          const clear = () => {
            film.removeEventListener('loadedmetadata', loaded);
            film.removeEventListener('error', failed);
          };
          const loaded = () => { clear(); resolve(); };
          const failed = () => { clear(); reject(Error('Video metadata unavailable')); };
          film.addEventListener('loadedmetadata', loaded);
          film.addEventListener('error', failed);
          film.src = copy;
        });
        if (action !== lastAction) return;
      }
      film.currentTime = t;
      refresh();
      await film.play();
      if (action === lastAction) error.hidden = true;
    } catch (err) {
      if (action === lastAction && err.name !== 'AbortError') error.hidden = false;
    } finally {
      if (action === lastAction) status.hidden = true;
    }
  }));
  film.addEventListener('error', () => error.hidden = false);
  film.addEventListener('playing', () => error.hidden = true);
  film.addEventListener('timeupdate', refresh);
  film.addEventListener('seeked', refresh);
  if (film.error || film.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) error.hidden = false;
  refresh();
})();