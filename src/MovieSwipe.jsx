import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from 'react';

/**
 * MovieSwipe – Web + Inline Trailer (JSX)
 * - API KEY via ?tmdb=... | .env | localStorage
 * - MissingKeyOverlay (falls kein Key)
 * - Filter: trending, providers, monetization, genres, years, language, country, rating, runtime, sort
 * - Inline Trailer im Posterbereich mit „Return to Poster“ und Auto-Return am Ende
 * - Swipe + Favorites
 */

// ---- TMDB API-Key Resolver (stackblitz-proof) ----
function resolveTmdbKey() {
  try {
    // 1) URL-Parameter ?tmdb=...
    const qs = new URLSearchParams(window.location.search);
    const fromQS = qs.get('tmdb');
    if (fromQS) {
      localStorage.setItem('TMDB_KEY', fromQS);
      return fromQS;
    }
    // 2) .env (lokal)
    if (import.meta?.env?.VITE_TMDB_API_KEY)
      return import.meta.env.VITE_TMDB_API_KEY;
    // 3) localStorage (vom Overlay/URL gespeichert)
    const fromLS = localStorage.getItem('TMDB_KEY');
    if (fromLS) return fromLS;
  } catch {}
  return ''; // leer -> Overlay erscheint
}

const TMDB_API_KEY = resolveTmdbKey();
const TMDB_BASE = 'https://api.themoviedb.org/3';
const img = (p, s = 500) => (p ? `https://image.tmdb.org/t/p/w${s}${p}` : '');

// Common providers (TMDB IDs)
const PROVIDERS = {
  all: '',
  netflix: '8',
  prime: '9',
  disney: '337',
  hulu: '15',
  apple: '350', // Apple TV+
  max: '384', // Max (HBO)
  paramount: '531', // Paramount+
  peacock: '386',
};

export default function MovieSwipe() {
  const [items, setItems] = useState([]);
  const [mediaType, setMediaType] = useState('all'); // all | movie | tv
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const [liked, setLiked] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('likedItems') || '[]');
    } catch {
      return [];
    }
  });
  useEffect(
    () => localStorage.setItem('likedItems', JSON.stringify(liked)),
    [liked]
  );

  const [showFilters, setShowFilters] = useState(false);
  const [showFavorites, setShowFavorites] = useState(false);

  // ----- Filters -----
  const [trendingPeriod, setTrendingPeriod] = useState('week'); // day | week
  const [region, setRegion] = useState('US'); // watch_region
  const [provider, setProvider] = useState('all'); // key from PROVIDERS
  const [monetization, setMonetization] = useState(''); // '', flatrate, free, ads, rent, buy
  const [genresMovie, setGenresMovie] = useState([]);
  const [genresTv, setGenresTv] = useState([]);
  const [selectedGenres, setSelectedGenres] = useState([]); // string-ids
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [origLang, setOrigLang] = useState(''); // ISO 639-1
  const [originCountry, setOriginCountry] = useState(''); // ISO 3166-1
  const [minRating, setMinRating] = useState(0);
  const [rtMin, setRtMin] = useState('');
  const [rtMax, setRtMax] = useState('');
  const [sortBy, setSortBy] = useState('popularity.desc');

  // ----- Inline trailer state -----
  const [inlineTrailer, setInlineTrailer] = useState({ id: null, key: '' });
  const ytFrameRef = useRef(null);

  // Genres load
  useEffect(() => {
    (async () => {
      try {
        if (!TMDB_API_KEY) return;
        const [gm, gt] = await Promise.all([
          fetch(
            `${TMDB_BASE}/genre/movie/list?language=en-US&api_key=${TMDB_API_KEY}`
          ).then((r) => r.json()),
          fetch(
            `${TMDB_BASE}/genre/tv/list?language=en-US&api_key=${TMDB_API_KEY}`
          ).then((r) => r.json()),
        ]);
        setGenresMovie(gm.genres || []);
        setGenresTv(gt.genres || []);
      } catch {}
    })();
  }, []);

  // Trending initial & on type/period change
  useEffect(() => {
    if (!TMDB_API_KEY) return;
    fetchTrending(); /* eslint-disable-line */
  }, [mediaType, trendingPeriod, TMDB_API_KEY]);

  async function fetchTrending() {
    setLoading(true);
    setErr('');
    try {
      const type = mediaType === 'all' ? 'all' : mediaType;
      const r = await fetch(
        `${TMDB_BASE}/trending/${type}/${trendingPeriod}?language=en-US&api_key=${TMDB_API_KEY}`
      );
      if (!r.ok) throw new Error('TMDB fail');
      const j = await r.json();
      setItems(shuffle((j.results || []).filter(notPerson)).slice(0, 40));
    } catch {
      setErr('Could not load data. Check your API key.');
    } finally {
      setLoading(false);
    }
  }

  async function runSearchOrDiscover() {
    if (!TMDB_API_KEY) return;
    const hasProvider = provider !== 'all';
    const hasGenres = selectedGenres.length > 0;
    const hasOther =
      monetization ||
      yearFrom ||
      yearTo ||
      origLang ||
      originCountry ||
      Number(minRating) > 0 ||
      rtMin ||
      rtMax ||
      sortBy !== 'popularity.desc';

    if (hasProvider || hasGenres || hasOther) return discoverFiltered();
    if (!query.trim()) return fetchTrending();
    return searchAll();
  }

  async function searchAll() {
    setLoading(true);
    setErr('');
    try {
      const typePath = mediaType === 'all' ? 'multi' : mediaType;
      const r = await fetch(
        `${TMDB_BASE}/search/${typePath}?include_adult=false&language=en-US&query=${encodeURIComponent(
          query
        )}&api_key=${TMDB_API_KEY}`
      );
      if (!r.ok) throw new Error('TMDB fail');
      const j = await r.json();
      setItems(shuffle((j.results || []).filter(notPerson)).slice(0, 40));
    } catch {
      setErr('Search failed.');
    } finally {
      setLoading(false);
    }
  }

  function buildDiscoverParams(type) {
    const p = new URLSearchParams();
    p.set('include_adult', 'false');
    p.set('language', 'en-US');
    p.set('sort_by', sortBy || 'popularity.desc');

    const providerId = PROVIDERS[provider];
    if (providerId) {
      p.set('with_watch_providers', providerId);
      p.set('watch_region', (region || 'US').toUpperCase());
    }

    if (monetization) p.set('with_watch_monetization_types', monetization);
    if (selectedGenres.length) p.set('with_genres', selectedGenres.join(','));
    if (origLang)
      p.set('with_original_language', origLang.trim().toLowerCase());
    if (originCountry)
      p.set('with_origin_country', originCountry.trim().toUpperCase());

    const yFrom = Number(yearFrom) || null;
    const yTo = Number(yearTo) || null;
    if (type === 'movie') {
      if (yFrom) p.set('primary_release_date.gte', `${yFrom}-01-01`);
      if (yTo) p.set('primary_release_date.lte', `${yTo}-12-31`);
    } else {
      if (yFrom) p.set('first_air_date.gte', `${yFrom}-01-01`);
      if (yTo) p.set('first_air_date.lte', `${yTo}-12-31`);
    }

    if (Number(minRating) > 0) p.set('vote_average.gte', String(minRating));
    if (rtMin) p.set('with_runtime.gte', String(rtMin));
    if (rtMax) p.set('with_runtime.lte', String(rtMax));

    return p.toString();
  }

  async function discoverFiltered() {
    setLoading(true);
    setErr('');
    try {
      const wantMovie = mediaType !== 'tv';
      const wantTv = mediaType !== 'movie';
      const urls = [];
      if (wantMovie)
        urls.push(
          `${TMDB_BASE}/discover/movie?${buildDiscoverParams(
            'movie'
          )}&api_key=${TMDB_API_KEY}`
        );
      if (wantTv)
        urls.push(
          `${TMDB_BASE}/discover/tv?${buildDiscoverParams(
            'tv'
          )}&api_key=${TMDB_API_KEY}`
        );

      const results = (
        await Promise.all(urls.map((u) => fetch(u).then((r) => r.json())))
      )
        .flatMap((j) => j.results || [])
        .filter(notPerson);
      setItems(shuffle(results).slice(0, 40));
    } catch {
      setErr('Filter request failed.');
    } finally {
      setLoading(false);
    }
  }

  const stack = useMemo(() => items.slice(0, 30), [items]);

  /* ---------- Swipe + Tap detection ---------- */
  const drag = useRef({ x: 0, y: 0, vx: 0, vy: 0, down: false, last: 0 });
  const startPos = useRef(null);
  const cardRef = useRef(null);
  const [swipeX, setSwipeX] = useState(0);
  const TAP_TOL = 6; // px

  function onDown() {
    // Block swipe if a trailer is playing (keeps return-to-poster semantics clear)
    if (inlineTrailer.id) return;
    drag.current = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      down: true,
      last: performance.now(),
    };
    setSwipeX(0);
    if (cardRef.current) cardRef.current.style.transition = 'none';
  }

  function handlePointerDown(e) {
    // Do not capture pointer while a trailer is playing, so the button can be clicked
    if (inlineTrailer.id) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    startPos.current = { x: e.clientX, y: e.clientY };
    onDown();
  }

  function onMoveLike(dx, dy) {
    const now = performance.now();
    const dt = Math.max(1, now - drag.current.last);
    drag.current.vx = (dx - drag.current.x) / dt;
    drag.current.vy = (dy - drag.current.y) / dt;
    drag.current.x = dx;
    drag.current.y = dy;
    drag.current.last = now;
    setSwipeX(dx);
    apply(dx, dy);
  }
  function handlePointerMove(e) {
    if (!drag.current.down) return;
    const dx = e.clientX - (startPos.current?.x || e.clientX);
    const dy = e.clientY - (startPos.current?.y || e.clientY);
    onMoveLike(dx, dy);
  }
  function handlePointerUp(e, tappedItem) {
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    // Ignore taps while a trailer is playing
    if (inlineTrailer.id) return;
    const wasTap = Math.hypot(drag.current.x, drag.current.y) < TAP_TOL;
    onEnd();
    if (wasTap && tappedItem) {
      // Play inline trailer for tapped item
      playInlineTrailer(tappedItem);
    }
  }
  function apply(x, y) {
    const rot = x * 0.05;
    const el = cardRef.current;
    if (!el) return;
    el.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${rot}deg)`;
  }
  function spring() {
    const el = cardRef.current;
    if (!el) return;
    el.style.transition = 'transform 260ms cubic-bezier(.2,.8,.2,1)';
    el.style.transform = 'translate3d(0,0,0) rotate(0)';
    setSwipeX(0);
  }
  function onEnd() {
    if (!drag.current.down) return;
    drag.current.down = false;
    const { x, vx } = drag.current;
    const TH = 160;
    if (x > TH || (x > 40 && vx > 0.2)) fling(1);
    else if (x < -TH || (x < -40 && vx < -0.2)) fling(-1);
    else spring();
  }

  /* ---------- Inline trailer helpers ---------- */

  // Fetch YouTube trailer key for an item
  const fetchVideoKey = useCallback(async (it) => {
    try {
      const type = inferType(it);
      const r = await fetch(
        `${TMDB_BASE}/${type}/${it.id}?language=en-US&append_to_response=videos&api_key=${TMDB_API_KEY}`
      );
      if (!r.ok) throw new Error('TMDB fail');
      const data = await r.json();
      const v = data?.videos?.results || [];
      const found =
        v.find((x) => x.type === 'Trailer' && x.site === 'YouTube') ||
        v.find((x) => x.site === 'YouTube');
      return found?.key || '';
    } catch {
      return '';
    }
  }, []);

  // Start inline trailer (autoplay/muted/playsinline)
  const playInlineTrailer = useCallback(
    async (it) => {
      const key = await fetchVideoKey(it);
      if (!key) return;
      setInlineTrailer({ id: it.id, key });
    },
    [fetchVideoKey]
  );

  // PostMessage control helper
  const postCmd = useCallback((func, args = []) => {
    ytFrameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      '*'
    );
  }, []);

  // Stop trailer and return to poster
  const returnToPoster = useCallback(() => {
    // try the YouTube API first
    postCmd('pauseVideo');
    postCmd('stopVideo');
    // hard-stop as a fallback (kills any lingering audio immediately)
    const f = ytFrameRef.current;
    if (f) {
      try {
        f.src = 'about:blank';
      } catch {}
    }
    // clear inline trailer state (reveals poster again)
    setInlineTrailer({ id: null, key: '' });
  }, [postCmd]);

  // Build embed URL for current inline trailer
  const ytSrc = useMemo(() => {
    if (!inlineTrailer.key) return '';
    const params = new URLSearchParams({
      autoplay: '1',
      mute: '1',
      playsinline: '1',
      rel: '0',
      modestbranding: '1',
      iv_load_policy: '3',
      enablejsapi: '1',
    });
    return `https://www.youtube.com/embed/${
      inlineTrailer.key
    }?${params.toString()}`;
  }, [inlineTrailer.key]);

  // Autoplay once the iframe loads (extra safety)
  const onYtLoad = useCallback(() => {
    postCmd('mute');
    postCmd('playVideo');
  }, [postCmd]);

  // Listen for YT player state; when ended => return to poster
  useEffect(() => {
    function onMessage(ev) {
      try {
        if (typeof ev.data !== 'string') return;
        const data = JSON.parse(ev.data);
        // Ended is state 0
        if (data?.event === 'onStateChange' && data?.info === 0) {
          setInlineTrailer({ id: null, key: '' });
        }
      } catch {}
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  function fling(dir) {
    const el = cardRef.current;
    if (!el) return;
    el.style.transition = 'transform 360ms cubic-bezier(.2,.8,.2,1)';
    el.style.transform = `translate3d(${dir * 900}px, 0, 0) rotate(${
      dir * 25
    }deg)`;
    const top = stack[0];
    setTimeout(() => {
      // If the top card was playing, stop the video first and clear state
      setInlineTrailer((t) => {
        if (t.id === top?.id) {
          postCmd('stopVideo');
          const f = ytFrameRef.current;
          if (f) {
            try {
              f.src = 'about:blank';
            } catch {}
          }
          return { id: null, key: '' };
        }
        return t;
      });

      if (dir === 1 && top) {
        const mt = inferType(top);
        setLiked((prev) =>
          prev.some(
            (p) => p.id === top.id && (p.media_type || inferType(p)) === mt
          )
            ? prev
            : [{ ...top, media_type: mt }, ...prev]
        );
      }

      setItems((prev) => prev.slice(1));
      if (cardRef.current) {
        cardRef.current.style.transition = 'none';
        cardRef.current.style.transform = 'translate3d(0,0,0)';
      }
      setSwipeX(0);
    }, 360);
  }

  const feedbackStrength = Math.min(1, Math.abs(swipeX) / 160);
  const feedbackVisible = Math.abs(swipeX) > 8; // erst ab ~8px zeigen

  return (
    <div style={st.app}>
      <style>{baseCss}</style>
      {!TMDB_API_KEY && <MissingKeyOverlay />}

      <header style={st.header}>
        <div style={st.leftHeader}>
          <div style={st.brand}>
            <div style={st.logo}>🍿</div>
            <h1 style={st.h1}>MovieSwipe</h1>
          </div>
          <div style={st.leftButtons}>
            <button style={st.btnGhost} onClick={() => setShowFilters(true)}>
              🔎 Filter
            </button>
            <button style={st.btnFav} onClick={() => setShowFavorites(true)}>
              ⭐ My Favorites <span style={st.pill}>{liked.length}</span>
            </button>
          </div>
        </div>

        <div style={st.controls}>
          <select
            value={mediaType}
            onChange={(e) => setMediaType(e.target.value)}
            style={st.select}
            aria-label="Type"
          >
            <option value="all">All</option>
            <option value="movie">Movies</option>
            <option value="tv">Series</option>
          </select>
          <input
            style={st.search}
            placeholder="Search title…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runSearchOrDiscover()}
          />
          <button onClick={runSearchOrDiscover} style={st.btnSolid}>
            Search
          </button>
        </div>
      </header>

      <main style={st.mainSingle}>
        <section style={st.left}>
          {loading && <div style={st.info}>Loading…</div>}
          {!!err && <div style={st.err}>{err}</div>}
          {!loading && stack.length === 0 && !err && (
            <div style={st.emptyDeck}>
              <div style={st.spark}>✨</div>
              <p style={{ margin: 8, color: '#334155' }}>
                No results. Try search or adjust filters.
              </p>
              <button onClick={fetchTrending} style={st.btnGhost}>
                Show trending
              </button>
            </div>
          )}

          <div style={st.deck}>
            {stack.map((it, i) => {
              const isTop = i === 0;
              const isRight = swipeX > 0;
              const showInline =
                inlineTrailer.id === it.id && !!inlineTrailer.key;
              return (
                <div
                  key={it.id + '-' + i}
                  ref={isTop ? cardRef : null}
                  onPointerDown={isTop ? handlePointerDown : undefined}
                  onPointerMove={isTop ? handlePointerMove : undefined}
                  onPointerUp={
                    isTop ? (e) => handlePointerUp(e, it) : undefined
                  }
                  onPointerCancel={
                    isTop ? (e) => handlePointerUp(e, null) : undefined
                  }
                  style={{
                    ...st.card,
                    zIndex: stack.length - i,
                    transform: isTop
                      ? 'translate3d(0,0,0)'
                      : `translate3d(0, ${i * 3}px, 0) scale(${1 - i * 0.01})`,
                    opacity: isTop ? 1 : 0.97,
                  }}
                >
                  {/* Swipe feedback */}
                  {isTop && feedbackVisible && (
                    <div style={st.feedbackCenter} aria-hidden>
                      <div
                        style={{
                          ...(isRight ? st.centerGood : st.centerBad),
                          background: isRight
                            ? 'rgba(16,185,129,.22)'
                            : 'rgba(239,68,68,.22)',
                          borderColor: isRight
                            ? 'rgba(16,185,129,.55)'
                            : 'rgba(239,68,68,.55)',
                          opacity: 0.12 + feedbackStrength * 0.88,
                          transform: `translate(-50%,-50%) scale(${
                            0.8 + feedbackStrength * 0.5
                          })`,
                          boxShadow: isRight
                            ? '0 20px 80px rgba(16,185,129,.45), 0 0 0 12px rgba(16,185,129,.1)'
                            : '0 20px 80px rgba(239,68,68,.45), 0 0 0 12px rgba(239,68,68,.1)',
                          animation: 'popIn 220ms cubic-bezier(.2,.9,.1,1) 1',
                        }}
                      >
                        <span style={st.centerEmoji}>
                          {isRight ? '👍' : '👎'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Poster / Inline trailer area */}
                  <div style={st.posterBtn} aria-label="Poster / Trailer area">
                    {showInline ? (
                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          background: '#000',
                        }}
                      >
                        <iframe
                          id="yt-inline-player"
                          key={inlineTrailer.key}
                          ref={ytFrameRef}
                          title="Trailer"
                          style={st.iframe}
                          src={ytSrc}
                          onLoad={onYtLoad}
                          allow="autoplay; encrypted-media; clipboard-write; accelerometer; gyroscope; picture-in-picture"
                          allowFullScreen
                          referrerPolicy="strict-origin-when-cross-origin"
                        />
                        {/* Return-to-Poster */}
                        <button onClick={returnToPoster} style={rtpBtnStyle}>
                          Return to Poster
                        </button>
                      </div>
                    ) : it.poster_path ? (
                      <>
                        <img
                          src={img(it.poster_path, 500)}
                          alt={titleOf(it)}
                          style={st.poster}
                          loading="eager"
                          draggable={false}
                          onClick={() => playInlineTrailer(it)}
                        />
                        <div style={st.posterGrad}>
                          <div style={st.title}>{titleOf(it)}</div>
                        </div>
                      </>
                    ) : (
                      <div style={st.noImg}>No image</div>
                    )}
                  </div>

                  <div style={st.cardFooter}>
                    <span style={st.hint}>← Skip</span>
                    <button
                      onClick={() => playInlineTrailer(it)}
                      style={st.btnGhost}
                    >
                      ▶ Play Trailer
                    </button>
                    <span style={st.hint}>Save →</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Filter Drawer */}
      {showFilters && (
        <div style={st.modalBackdrop}>
          <div style={st.drawer}>
            <div style={st.modalHead}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
                Filters
              </h3>
              <button onClick={() => setShowFilters(false)} style={st.btnGhost}>
                Close
              </button>
            </div>

            <div style={{ padding: 16, display: 'grid', gap: 16 }}>
              {/* Trending */}
              <div>
                <div style={st.sectionTitle}>Trending</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <label style={st.toggle}>
                    <input
                      type="radio"
                      name="trend"
                      checked={trendingPeriod === 'day'}
                      onChange={() => setTrendingPeriod('day')}
                    />{' '}
                    <span>Today</span>
                  </label>
                  <label style={st.toggle}>
                    <input
                      type="radio"
                      name="trend"
                      checked={trendingPeriod === 'week'}
                      onChange={() => setTrendingPeriod('week')}
                    />{' '}
                    <span>This week</span>
                  </label>
                </div>
              </div>

              {/* Availability */}
              <div>
                <div style={st.sectionTitle}>Availability</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <label style={st.toggle}>
                    <span>Region</span>
                    <input
                      style={{ marginLeft: 8, width: 70 }}
                      value={region}
                      onChange={(e) => setRegion(e.target.value.toUpperCase())}
                      placeholder="US"
                    />
                  </label>
                  <label style={st.toggle}>
                    <span>Monetization</span>
                    <select
                      style={{ marginLeft: 8 }}
                      value={monetization}
                      onChange={(e) => setMonetization(e.target.value)}
                    >
                      <option value="">Any</option>
                      <option value="flatrate">Subscription</option>
                      <option value="free">Free</option>
                      <option value="ads">Ads</option>
                      <option value="rent">Rent</option>
                      <option value="buy">Buy</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Providers */}
              <div>
                <div style={st.sectionTitle}>Provider</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {Object.keys(PROVIDERS).map((key) => (
                    <label key={key} style={st.toggle}>
                      <input
                        type="radio"
                        name="prov"
                        checked={provider === key}
                        onChange={() => setProvider(key)}
                      />{' '}
                      <span>
                        {key === 'all'
                          ? 'All'
                          : key === 'disney'
                          ? 'Disney+'
                          : key === 'apple'
                          ? 'Apple TV+'
                          : key === 'max'
                          ? 'Max'
                          : key === 'paramount'
                          ? 'Paramount+'
                          : key.charAt(0).toUpperCase() + key.slice(1)}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Genres */}
              <div>
                <div style={st.sectionTitle}>Genres</div>
                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                    maxHeight: 180,
                    overflow: 'auto',
                    paddingRight: 4,
                  }}
                >
                  {getGenrePool(mediaType, genresMovie, genresTv).map((g) => (
                    <label key={g.id} style={st.chipToggle}>
                      <input
                        type="checkbox"
                        checked={selectedGenres.includes(String(g.id))}
                        onChange={(e) => {
                          const id = String(g.id);
                          setSelectedGenres((prev) =>
                            e.target.checked
                              ? [...prev, id]
                              : prev.filter((x) => x !== id)
                          );
                        }}
                      />
                      <span>{g.name}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Year / Language / Country */}
              <div>
                <div style={st.sectionTitle}>Production details</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <label style={st.toggle}>
                    <span>Year from</span>
                    <input
                      style={{ marginLeft: 8, width: 90 }}
                      type="number"
                      value={yearFrom}
                      onChange={(e) => setYearFrom(e.target.value)}
                      placeholder="e.g. 2015"
                    />
                  </label>
                  <label style={st.toggle}>
                    <span>Year to</span>
                    <input
                      style={{ marginLeft: 8, width: 90 }}
                      type="number"
                      value={yearTo}
                      onChange={(e) => setYearTo(e.target.value)}
                      placeholder="e.g. 2024"
                    />
                  </label>
                  <label style={st.toggle}>
                    <span>Orig. lang</span>
                    <input
                      style={{ marginLeft: 8, width: 70 }}
                      value={origLang}
                      onChange={(e) =>
                        setOrigLang(e.target.value.toLowerCase())
                      }
                      placeholder="en"
                      title="ISO 639-1 (e.g., en, de, fr)"
                    />
                  </label>
                  <label style={st.toggle}>
                    <span>Origin country</span>
                    <input
                      style={{ marginLeft: 8, width: 70 }}
                      value={originCountry}
                      onChange={(e) =>
                        setOriginCountry(e.target.value.toUpperCase())
                      }
                      placeholder="US"
                      title="ISO 3166-1 (e.g., US, GB, JP)"
                    />
                  </label>
                </div>
              </div>

              {/* Rating / Runtime / Sort */}
              <div>
                <div style={st.sectionTitle}>Quality & Sort</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <label style={st.toggle}>
                    <span>Min rating</span>
                    <input
                      style={{ marginLeft: 8, width: 70 }}
                      type="number"
                      min={0}
                      max={10}
                      step={0.1}
                      value={minRating}
                      onChange={(e) => setMinRating(e.target.value)}
                    />
                  </label>
                  <label style={st.toggle}>
                    <span>Runtime ≥</span>
                    <input
                      style={{ marginLeft: 8, width: 70 }}
                      type="number"
                      min={0}
                      value={rtMin}
                      onChange={(e) => setRtMin(e.target.value)}
                      placeholder="min"
                    />
                  </label>
                  <label style={st.toggle}>
                    <span>Runtime ≤</span>
                    <input
                      style={{ marginLeft: 8, width: 70 }}
                      type="number"
                      min={0}
                      value={rtMax}
                      onChange={(e) => setRtMax(e.target.value)}
                      placeholder="min"
                    />
                  </label>
                  <label style={st.toggle}>
                    <span>Sort by</span>
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      style={{ marginLeft: 8 }}
                    >
                      <option value="popularity.desc">Popularity ↓</option>
                      <option value="popularity.asc">Popularity ↑</option>
                      <option value="vote_average.desc">Rating ↓</option>
                      <option value="vote_average.asc">Rating ↑</option>
                      <option value="primary_release_date.desc">
                        Movie release ↓
                      </option>
                      <option value="primary_release_date.asc">
                        Movie release ↑
                      </option>
                      <option value="first_air_date.desc">
                        TV first air ↓
                      </option>
                      <option value="first_air_date.asc">TV first air ↑</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Actions */}
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div style={{ fontSize: 12, color: '#475569' }}>
                  Tip: Media type is in the header (All / Movies / Series).
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    style={st.btnGhost}
                    onClick={() => {
                      setProvider('all');
                      setMonetization('');
                      setSelectedGenres([]);
                      setYearFrom('');
                      setYearTo('');
                      setOrigLang('');
                      setOriginCountry('');
                      setMinRating(0);
                      setRtMin('');
                      setRtMax('');
                      setSortBy('popularity.desc');
                    }}
                  >
                    Reset
                  </button>
                  <button
                    style={st.btnSolid}
                    onClick={() => {
                      setShowFilters(false);
                      runSearchOrDiscover();
                    }}
                  >
                    Apply
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Favorites Modal */}
      {showFavorites && (
        <div style={st.modalBackdrop}>
          <div style={st.modal}>
            <div style={st.modalHead}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
                ⭐ My Favorites
              </h3>
              <button
                onClick={() => setShowFavorites(false)}
                style={st.btnGhost}
              >
                Close
              </button>
            </div>
            <div style={{ padding: 16, maxHeight: '60vh', overflowY: 'auto' }}>
              {liked.length === 0 ? (
                <div style={st.info}>
                  Your favorites are empty. Swipe right to add titles.
                </div>
              ) : (
                <ul
                  style={{
                    listStyle: 'none',
                    padding: 0,
                    margin: 0,
                    display: 'grid',
                    gap: 12,
                  }}
                >
                  {liked.map((m) => (
                    <li
                      key={m.id + '-' + (m.media_type || inferType(m))}
                      style={st.liRow}
                    >
                      <img
                        src={img(m.poster_path, 154)}
                        alt=""
                        style={st.thumb}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={st.liTitle}>{titleOf(m)}</div>
                        <span style={st.badge}>
                          {m.media_type || inferType(m)}
                        </span>
                      </div>
                      <button
                        style={st.btnGhost}
                        onClick={() => playInlineTrailer(m)}
                      >
                        ▶ Play Trailer
                      </button>
                      <button
                        style={st.btnGhost}
                        onClick={() =>
                          setLiked((prev) =>
                            prev.filter(
                              (p) =>
                                !(
                                  p.id === m.id &&
                                  (p.media_type || inferType(p)) ===
                                    (m.media_type || inferType(m))
                                )
                            )
                          )
                        }
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- MissingKeyOverlay ---------- */
function MissingKeyOverlay() {
  const [val, setVal] = React.useState('');
  const save = () => {
    try {
      localStorage.setItem('TMDB_KEY', val.trim());
      window.location.reload();
    } catch {}
  };
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2,6,23,.7)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 9999,
        padding: 16,
      }}
    >
      <div
        style={{
          width: 'min(520px, 96vw)',
          background: '#fff',
          borderRadius: 16,
          padding: 16,
          boxShadow: '0 20px 60px rgba(0,0,0,.4)',
        }}
      >
        <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 800 }}>
          TMDB API key benötigt
        </h3>
        <p style={{ margin: '0 0 12px', fontSize: 14, color: '#334155' }}>
          Trage deinen <b>TMDB</b> API-Key ein. Oder hänge ihn an die URL an:
          <code
            style={{
              marginLeft: 6,
              background: '#f1f5f9',
              padding: '2px 6px',
              borderRadius: 6,
            }}
          >
            ?tmdb=DEIN_KEY
          </code>
        </p>
        <input
          value={val}
          onChange={(e) => setVal(e.target.value)}
          placeholder="TMDB key"
          style={{
            width: '100%',
            padding: '10px 12px',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            marginBottom: 10,
          }}
        />
        <button
          onClick={save}
          style={{
            padding: '10px 14px',
            borderRadius: 10,
            background: '#0f172a',
            color: '#fff',
            border: '1px solid #0f172a',
          }}
        >
          Speichern & Neu laden
        </button>
      </div>
    </div>
  );
}

/* ---------- helpers ---------- */
const titleOf = (m) =>
  m.title || m.name || m.original_title || m.original_name || 'Untitled';
const inferType = (m) => m.media_type || (m.first_air_date ? 'tv' : 'movie');
const notPerson = (r) => (r.media_type || '') !== 'person';
const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);
function getGenrePool(type, gm, gt) {
  if (type === 'movie') return gm;
  if (type === 'tv') return gt;
  const map = new Map();
  [...gm, ...gt].forEach((g) => map.set(g.id, g));
  return [...map.values()];
}

/* ---------- styles ---------- */
const st = {
  app: {
    minHeight: '100vh',
    background: 'linear-gradient(180deg,#eef2ff 0%,#f8fafc 30%,#ffffff 100%)',
    color: '#0f172a',
    fontFamily: 'ui-sans-serif,system-ui',
  },
  header: {
    position: 'sticky',
    top: 0,
    zIndex: 10,
    maxWidth: 1200,
    margin: '0 auto',
    padding: '12px 16px',
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    alignItems: 'center',
    gap: 12,
    background: 'linear-gradient(90deg,#6366f1,#06b6d4,#22c55e)',
    borderRadius: 18,
    color: '#fff',
    boxShadow: '0 12px 30px rgba(2,6,23,.18)',
    marginTop: 10,
  },
  leftHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  brand: { display: 'flex', alignItems: 'center', gap: 10 },
  logo: {
    width: 30,
    height: 30,
    background: 'rgba(255,255,255,.2)',
    borderRadius: 8,
    display: 'grid',
    placeItems: 'center',
    fontSize: 16,
  },
  h1: { margin: 0, fontWeight: 900, fontSize: 20, letterSpacing: 0.2 },
  leftButtons: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  controls: {
    display: 'flex',
    gap: 8,
    alignItems: 'center',
    justifySelf: 'end',
    width: 'min(640px, 90%)',
  },
  select: {
    padding: '10px 12px',
    borderRadius: 12,
    border: 'none',
    background: '#fff',
    color: '#0f172a',
  },
  search: {
    flex: 1,
    padding: '10px 12px',
    borderRadius: 12,
    border: 'none',
    background: '#ffffff',
    color: '#0f172a',
  },
  btnSolid: {
    padding: '10px 14px',
    borderRadius: 12,
    background: '#0f172a',
    color: '#fff',
    border: '1px solid #0f172a',
  },
  btnGhost: {
    padding: '8px 12px',
    borderRadius: 999,
    border: '1px solid #E2E8F0',
    background: '#fff',
    fontSize: 12,
    color: '#0f172a',
  },
  btnFav: {
    position: 'relative',
    padding: '8px 12px',
    borderRadius: 999,
    border: '1px solid #E2E8F0',
    background: '#fff',
    fontSize: 12,
    color: '#0f172a',
    fontWeight: 700,
  },
  pill: {
    marginLeft: 8,
    background: '#fde68a',
    color: '#78350f',
    fontSize: 11,
    padding: '2px 8px',
    borderRadius: 999,
    border: '1px solid #fcd34d',
  },

  mainSingle: { maxWidth: 900, margin: '16px auto 40px', padding: '0 16px' },
  left: { position: 'relative', height: '72vh' },
  deck: { position: 'absolute', inset: 0 },
  info: { color: '#64748b', fontSize: 14, padding: 10, textAlign: 'center' },
  err: { color: '#dc2626', fontSize: 13, padding: 10, textAlign: 'center' },
  emptyDeck: {
    height: '100%',
    display: 'grid',
    placeItems: 'center',
    background: 'linear-gradient(180deg,#ffffffaa,#f1f5f9aa)',
    border: '1px dashed #E2E8F0',
    borderRadius: 22,
  },
  spark: {
    fontSize: 28,
    filter: 'drop-shadow(0 6px 16px rgba(99,102,241,.4))',
  },

  card: {
    position: 'absolute',
    inset: 0,
    background: 'rgba(255,255,255,.75)',
    border: '1px solid #e5e7eb',
    backdropFilter: 'blur(6px)',
    borderRadius: 24,
    overflow: 'hidden',
    boxShadow: '0 25px 70px rgba(2,8,23,.15)',
    display: 'grid',
    gridTemplateRows: '1fr auto',
    touchAction: 'none',
    cursor: 'grab',
    userSelect: 'none',
  },
  posterBtn: {
    position: 'relative',
    width: '100%',
    height: '100%',
    border: 'none',
    background: 'transparent',
    padding: 0,
  },
  poster: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
  },
  noImg: {
    position: 'absolute',
    inset: 0,
    display: 'grid',
    placeItems: 'center',
    color: '#94a3b8',
  },
  posterGrad: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    background: 'linear-gradient(to top, rgba(0,0,0,.65), rgba(0,0,0,0))',
    color: '#fff',
  },
  title: {
    fontSize: 18,
    fontWeight: 800,
    textShadow: '0 2px 8px rgba(0,0,0,.6)',
  },
  cardFooter: {
    padding: 12,
    display: 'grid',
    gridTemplateColumns: '1fr auto 1fr',
    gap: 8,
    background: 'rgba(241,245,249,.9)',
    borderTop: '1px solid #e2e8f0',
  },
  hint: { textAlign: 'center', fontSize: 12, color: '#64748b' },

  feedbackCenter: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 0,
    height: 0,
    pointerEvents: 'none',
    zIndex: 4,
  },
  centerGood: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%,-50%)',
    width: 'min(60vw, 340px)',
    height: 'min(60vw, 340px)',
    borderRadius: '9999px',
    border: '10px solid transparent',
    display: 'grid',
    placeItems: 'center',
    backdropFilter: 'blur(2px)',
  },
  centerBad: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%,-50%)',
    width: 'min(60vw, 340px)',
    height: 'min(60vw, 340px)',
    borderRadius: '9999px',
    border: '10px solid transparent',
    display: 'grid',
    placeItems: 'center',
    backdropFilter: 'blur(2px)',
  },
  centerEmoji: {
    fontSize: 'min(28vw, 220px)',
    lineHeight: 1,
    filter: 'drop-shadow(0 10px 30px rgba(0,0,0,.25))',
  },

  modalBackdrop: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(2,6,23,.65)',
    display: 'grid',
    placeItems: 'center',
    padding: 16,
    zIndex: 50,
  },
  modal: {
    width: 'min(940px,96vw)',
    background: '#fff',
    borderRadius: 24,
    overflow: 'hidden',
    boxShadow: '0 30px 80px rgba(2,6,23,.45)',
  },
  drawer: {
    width: 'min(720px,96vw)',
    background: '#fff',
    borderRadius: 24,
    overflow: 'hidden',
    boxShadow: '0 30px 80px rgba(2,6,23,.45)',
  },
  modalHead: {
    padding: '12px 16px',
    borderBottom: '1px solid #e2e8f0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chip: {
    fontSize: 11,
    background: '#ecfeff',
    color: '#0e7490',
    padding: '4px 8px',
    borderRadius: 999,
  },
  chipToggle: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '4px 10px',
    border: '1px solid #E2E8F0',
    borderRadius: 999,
    background: '#fff',
    fontSize: 12,
  },
  toggle: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '6px 10px',
    border: '1px solid #E2E8F0',
    borderRadius: 12,
    background: '#fff',
    fontSize: 12,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 800,
    marginBottom: 8,
    color: '#0f172a',
  },
  link: {
    display: 'inline-block',
    marginTop: 6,
    fontSize: 13,
    textDecoration: 'underline',
    color: '#334155',
  },
  iframe: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    border: 0,
  },

  liRow: {
    display: 'flex',
    gap: 10,
    alignItems: 'center',
    padding: 10,
    background: '#fff',
    borderRadius: 16,
    boxShadow: '0 10px 30px rgba(2,8,23,.08)',
  },
  thumb: { width: 52, height: 70, objectFit: 'cover', borderRadius: 10 },
  liTitle: {
    fontSize: 14,
    fontWeight: 800,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    maxWidth: 220,
  },
  badge: {
    fontSize: 11,
    color: '#0f172a',
    background: '#dbeafe',
    padding: '4px 8px',
    borderRadius: 999,
    textTransform: 'capitalize',
  },
};

const rtpBtnStyle = {
  position: 'absolute',
  bottom: 52, // moved ~1cm higher (≈12px)
  left: '50%',
  transform: 'translateX(-50%)',
  background: 'rgba(0,0,0,.6)',
  color: '#fff',
  border: '1px solid rgba(255,255,255,.4)',
  borderRadius: 999,
  padding: '10px 18px',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
  zIndex: 5,
  backdropFilter: 'blur(2px)',
};

const baseCss = `
*{box-sizing:border-box} button{cursor:pointer}
@keyframes popIn{
  0%{ transform: translate(-50%,-50%) scale(.75); opacity:.0 }
  60%{ transform: translate(-50%,-50%) scale(1.05); opacity:.85 }
  100%{ transform: translate(-50%,-50%) scale(1); opacity:1 }
}
@media (max-width: 900px){
  header{ grid-template-columns: 1fr !important; }
  main{ grid-template-columns: 1fr !important; gap: 14px !important; }
}
`;
